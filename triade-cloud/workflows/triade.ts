// Workflow durable Triade : orchestre les trois cerveaux.
// Ce fichier ne contient que de la logique pure ; tout accès au réseau, à la base
// ou à la sandbox passe par une étape (workflows/steps.ts).
//
//   1. Architecte → plan     2. Designer → design     3. Codeur → implémentation
//   4. Vérification          5. Revue croisée (Architecte + Designer en parallèle) → corrections
//   6. Livraison (branche / pull request)   7. Rapport
import { sleep } from 'workflow';
import * as P from '@/lib/engine/prompts';
import { FILE_TOOLS, READ_TOOLS, needsApproval, isDangerous, summarize, validateInput } from '@/lib/engine/tools';
import { ROLES, ROLE_LABELS, type Role, type ToolCallBlock, type ToolDef, type ToolResultBlock } from '@/lib/engine/types';
import { permissionHook, permissionToken } from './hooks';
import {
  setupRun, emitEvent, brainTurn, runTool, createPermission, expirePermission,
  verifyStep, diffStep, deliverStep, finalizeRun, type RunContext,
} from './steps';

type Usage = Record<Role, { input: number; output: number }>;

class Session {
  usage: Usage = { architect: { input: 0, output: 0 }, designer: { input: 0, output: 0 }, coder: { input: 0, output: 0 } };
  always: string[] = [];
  convCounter = 0;
  task: string;
  plan: string | null = null;
  design: string | null = null;
  coderSummary: string | null = null;
  coderConv: { id: string; len: number } | null = null;
  constructor(public ctx: RunContext) {
    this.task = ctx.task;
  }

  emit(type: string, role: string | null, payload: Record<string, unknown>) {
    return emitEvent(this.ctx.runId, this.ctx.userId, type, role, payload);
  }

  briefing(text: string) {
    const parts: string[] = [];
    parts.push(`## Demande du client\n${this.task}`);
    if (this.plan) parts.push(`## Plan de l'Architecte\n${this.plan}`);
    if (this.design) parts.push(`## Spécification du Designer\n${this.design}`);
    parts.push(`## Message\n${text}`);
    return parts.join('\n\n');
  }

  consultDefs(self: Role): ToolDef[] {
    return ROLES.filter((r) => r !== self).map((other) => ({
      name: `ask_${other}`,
      description: `Pose une question au cerveau ${ROLE_LABELS[other]} (${this.ctx.brains[other].provider}/${this.ctx.brains[other].model}) et obtiens sa réponse. À utiliser pour ce qui relève de sa spécialité.`,
      parameters: { type: 'object', properties: { question: { type: 'string', description: 'Question précise, avec le contexte utile' } }, required: ['question'] },
    }));
  }

  /** Boucle d'agent : le cerveau répond, appelle des outils, on renvoie les résultats, et ainsi de suite. */
  async agent(role: Role, system: string, firstMessage: string, tools: ToolDef[], maxTurns: number, conv?: { id: string; len: number }) {
    const c = conv ?? { id: `${this.ctx.runId}:${role}:${++this.convCounter}`, len: 0 };
    let append: (ToolResultBlock | { type: 'text'; text: string })[] = [{ type: 'text', text: firstMessage }];
    let finalText = '';
    for (let turn = 1; turn <= maxTurns; turn++) {
      const out = await brainTurn({
        ctx: { runId: this.ctx.runId, userId: this.ctx.userId, brains: this.ctx.brains, keySource: this.ctx.keySource },
        role, convId: c.id, expectedLen: c.len, system, append, tools,
      });
      c.len = out.len;
      this.usage[role].input += out.usage.input;
      this.usage[role].output += out.usage.output;
      await this.emit('usage_total', role, { usage: this.usage[role] });
      if (out.text) finalText = out.text;
      if (out.stop === 'refusal') {
        await this.emit('warning', 'system', { text: `${ROLE_LABELS[role]} a refusé : ${out.refusal}` });
        break;
      }
      if (!out.calls.length) break;
      if (out.stop === 'max_tokens') {
        append = out.calls.map((call) => ({ type: 'tool_result' as const, id: call.id, name: call.name, isError: true, content: 'Réponse coupée (limite de tokens) : outil non exécuté. Découpez en plus petits morceaux.' }));
        continue;
      }
      append = [];
      for (const call of out.calls) append.push(await this.handleCall(role, call, tools));
      if (turn === maxTurns) await this.emit('warning', 'system', { text: `${ROLE_LABELS[role]} : limite de ${maxTurns} tours atteinte.` });
    }
    return { text: finalText, conv: c };
  }

  async handleCall(role: Role, call: ToolCallBlock, tools: ToolDef[]): Promise<ToolResultBlock> {
    const result = (content: string, isError = false): ToolResultBlock => ({ type: 'tool_result', id: call.id, name: call.name, content, isError });
    const def = tools.find((t) => t.name === call.name);
    const invalid = validateInput(def, call.input);
    if (invalid) return result(`Erreur : ${invalid}`, true);

    // Consultation d'un autre cerveau
    if (call.name.startsWith('ask_')) {
      const other = call.name.slice(4) as Role;
      await this.emit('phase', other, { text: `consulté par ${ROLE_LABELS[role]}` });
      const r = await this.agent(other, P.CONSULT(other), this.briefing(String(call.input.question)), READ_TOOLS, 10);
      return result(r.text || '(pas de réponse)');
    }

    // Autorisation de l'utilisateur
    if (needsApproval(call.name, call.input, this.ctx.mode, this.always)) {
      const dangerous = isDangerous(call.name, call.input);
      const id = await createPermission(this.ctx.runId, this.ctx.userId, role, call.name, summarize(call.name, call.input), dangerous);
      const hook = permissionHook.create({ token: permissionToken(id) });
      const answer = await Promise.race([hook.then((p) => p.answer), sleep('30m').then(() => 'timeout' as const)]);
      if (answer === 'timeout') {
        await expirePermission(id);
        return result('Erreur : pas de réponse de l’utilisateur dans les 30 minutes ; action non exécutée.', true);
      }
      if (answer === 'n') return result("Erreur : l'utilisateur a refusé cette action. Proposez une alternative.", true);
      if (answer === 'a' && !dangerous) this.always.push(call.name);
    }

    const r = await runTool(this.ctx.runId, this.ctx.userId, role, call);
    return result(r.content, r.isError);
  }
}

export async function triadeRun(runId: string) {
  'use workflow';

  const ctx = await setupRun(runId);
  const s = new Session(ctx);
  const readTools = (role: Role) => [...READ_TOOLS, ...s.consultDefs(role)];

  try {
    // Consultation d'un seul cerveau
    if (ctx.kind === 'ask') {
      const role = ctx.options.askRole ?? 'architect';
      await s.agent(role, P.CONSULT(role), `${ctx.task}\n\n## Projet\n${ctx.overview}`, READ_TOOLS, 15);
      await finalizeRun(runId, ctx.userId, 'done', s.usage, null, null);
      return { status: 'done' };
    }

    // 1. Plan
    await s.emit('phase', 'architect', { text: 'Conception du plan technique', step: 'plan' });
    s.plan = (await s.agent('architect', P.ARCHITECT_PLAN, `## Demande du client\n${ctx.task}\n\n## Projet\n${ctx.overview}`, readTools('architect'), 30)).text;
    await s.emit('artifact', 'architect', { file: 'plan.md', content: s.plan });

    // 2. Design
    if (!ctx.options.skipDesign) {
      await s.emit('phase', 'designer', { text: 'Spécification du design', step: 'design' });
      s.design = (await s.agent('designer', P.DESIGNER_SPEC, s.briefing('Rédige la spécification de design pour ce projet.'), readTools('designer'), 30)).text;
      await s.emit('artifact', 'designer', { file: 'design.md', content: s.design });
    }

    if (ctx.options.planOnly) {
      await finalizeRun(runId, ctx.userId, 'done', s.usage, null, null);
      return { status: 'done' };
    }

    // 3. Implémentation
    const coderTools: ToolDef[] = [...FILE_TOOLS.map(({ name, description, parameters }) => ({ name, description, parameters })), ...s.consultDefs('coder')];
    await s.emit('phase', 'coder', { text: 'Implémentation', step: 'code' });
    const first = await s.agent('coder', P.CODER_IMPLEMENT, s.briefing('Implémente le projet selon le plan et la spécification de design.'), coderTools, ctx.options.coderMaxTurns);
    s.coderSummary = first.text;
    s.coderConv = first.conv;
    const coderFix = async (feedback: string) => {
      const r = await s.agent('coder', P.CODER_IMPLEMENT, feedback, coderTools, ctx.options.coderMaxTurns, s.coderConv!);
      s.coderSummary = r.text || s.coderSummary;
      s.coderConv = r.conv;
    };

    // 4–5. Vérification + revue croisée
    const rounds = ctx.options.reviewRounds;
    let verification = { ran: false, failures: [] as { command: string; output: string }[] };
    const reviews: { round: number; role: Role; verdict: P.Verdict }[] = [];
    for (let round = 1; round <= Math.max(1, rounds); round++) {
      if (ctx.options.verify) {
        verification = await verifyStep(runId, ctx.userId);
        for (let attempt = 0; verification.failures.length && attempt < 2; attempt++) {
          await s.emit('phase', 'coder', { text: 'Correction des vérifications en échec', step: 'code' });
          await coderFix(`Les vérifications automatiques échouent. Corrige le code (pas les tests, sauf s'ils sont faux) :\n\n${verification.failures.map((f) => `$ ${f.command}\n${f.output}`).join('\n\n')}`);
          verification = await verifyStep(runId, ctx.userId);
        }
      }
      if (rounds === 0) break;

      await s.emit('phase', 'system', { text: `Revue croisée (tour ${round})`, step: 'review' });
      const diff = await diffStep(runId, ctx.userId);
      const request = s.briefing(`Le Codeur annonce :\n${s.coderSummary || '(aucun résumé)'}\n\n## Modifications\n\`\`\`diff\n${diff}\n\`\`\`\n\nFais ta revue.`);
      const [archi, design] = await Promise.all([
        s.agent('architect', P.ARCHITECT_REVIEW, request, readTools('architect'), 25),
        s.agent('designer', P.DESIGNER_REVIEW, request, readTools('designer'), 25),
      ]);
      const verdicts: { role: Role; verdict: P.Verdict }[] = [
        { role: 'architect', verdict: P.parseVerdict(archi.text) },
        { role: 'designer', verdict: P.parseVerdict(design.text) },
      ];
      for (const v of verdicts) {
        reviews.push({ round, ...v });
        await s.emit('verdict', v.role, { verdict: v.verdict });
      }
      if (verdicts.every((v) => v.verdict.approved)) break;
      if (round === rounds) {
        await s.emit('warning', 'system', { text: 'Nombre maximal de tours de revue atteint ; problèmes restants listés dans le rapport.' });
        break;
      }
      const feedback = verdicts
        .filter((v) => !v.verdict.approved)
        .map((v) => `### ${ROLE_LABELS[v.role]}\n` + v.verdict.issues.map((i) => `- [${i.severity || '?'}] ${i.file ? `${i.file} : ` : ''}${i.problem || ''}${i.fix ? ` → ${i.fix}` : ''}`).join('\n'))
        .join('\n\n');
      await s.emit('phase', 'coder', { text: 'Corrections demandées par la revue', step: 'code' });
      await coderFix(`La revue croisée demande ces corrections. Traite chaque point, puis relance les vérifications :\n\n${feedback}`);
    }
    await diffStep(runId, ctx.userId);

    // 6. Livraison
    let delivery: string[] = [];
    if (ctx.options.delivery !== 'none') {
      await s.emit('phase', 'system', { text: 'Livraison GitHub', step: 'deliver' });
      try {
        delivery = await deliverStep(ctx, s.coderSummary || '', ctx.options.delivery === 'pr');
      } catch (err) {
        delivery = [`Échec : ${(err as Error).message}`];
        await s.emit('warning', 'system', { text: `Livraison : ${(err as Error).message}` });
      }
    }

    // 7. Rapport
    const status = verification.failures.length ? 'warning' : 'done';
    const report = [
      '# Rapport Triade', '', `**Demande :** ${ctx.task}`, '', '## Cerveaux', '',
      ...ROLES.map((r) => `- ${ROLE_LABELS[r]} — ${ctx.brains[r].provider}/${ctx.brains[r].model} — ${s.usage[r].input} tokens lus / ${s.usage[r].output} écrits`),
      '', '## Résumé du Codeur', '', s.coderSummary || '(aucun)', '', '## Vérification', '',
      !verification.ran ? 'Non lancée.' : verification.failures.length ? `❌ ${verification.failures.map((f) => f.command).join(', ')}` : '✅ Toutes les vérifications passent.',
      '', '## Revues', '',
      ...reviews.flatMap((r) => [`- Tour ${r.round} — ${ROLE_LABELS[r.role]} : ${r.verdict.approved ? 'approuvé' : 'à corriger'}`, ...r.verdict.issues.map((i) => `  - [${i.severity || '?'}] ${i.file || ''} ${i.problem || ''}`)]),
      ...(delivery.length ? ['', '## Livraison', '', ...delivery.map((d) => `- ${d}`)] : []),
    ].join('\n');
    await finalizeRun(runId, ctx.userId, status, s.usage, report, null);
    return { status };
  } catch (err) {
    await finalizeRun(runId, ctx.userId, 'error', s.usage, null, (err as Error).message);
    throw err;
  }
}

