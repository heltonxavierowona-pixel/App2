// Orchestrateur : fait travailler les trois cerveaux ensemble.
//
//   1. Architecte  → plan technique            (.triade/plan.md)
//   2. Designer    → spécification de design   (.triade/design.md)
//   3. Codeur      → implémentation + tests
//   4. Vérification automatique (install, lint, tests, build) → corrections
//   5. Revue croisée : Architecte ET Designer relisent ; le Codeur corrige
//      (jusqu'à N tours, ou jusqu'à approbation des deux)
//   6. Rapport (.triade/report.md) et, sur demande, commit / push / PR
//
// À tout moment, un cerveau peut consulter les deux autres (outils ask_*).
import fs from 'node:fs';
import path from 'node:path';
import { ROLES, ROLE_LABELS } from './config.js';
import { createProvider } from './providers/index.js';
import { runAgent } from './agent.js';
import { fileTools } from './tools/files.js';
import { shellTools, runShell } from './tools/shell.js';
import { connectorEnv, connectorTools } from './connectors/index.js';
import { startMcpServers } from './connectors/mcp.js';
import { detectVerifyCommands } from './verify.js';
import { gitDiff, deliver } from './git.js';
import * as P from './brains/prompts.js';

const READ_TOOLS = fileTools.filter((t) => t.kind === 'read');

export class Triade {
  /**
   * @param {object} o
   * @param {string} o.root
   * @param {object} o.config            résultat de loadConfig()
   * @param {import('./permissions.js').Permissions} o.permissions
   * @param {Function} [o.onEvent]
   * @param {object} [o.providers]       {architect, designer, coder} déjà construits (tests)
   */
  constructor({ root, config, permissions, onEvent = () => {}, providers }) {
    this.root = path.resolve(root);
    this.config = config;
    this.onEvent = onEvent;
    this.brains = {};
    for (const role of ROLES) {
      this.brains[role] = { role, provider: providers?.[role] || createProvider(config.brains[role]) };
    }
    this.usage = Object.fromEntries(ROLES.map((r) => [r, { input: 0, output: 0 }]));
    this.mcpClients = [];
    this.ctx = {
      root: this.root,
      env: connectorEnv(),
      permissions,
      changedFiles: new Set(),
      exec: async (command, timeoutMs) => {
        const { code, output } = await runShell(command, { cwd: this.root, env: this.ctx.env, timeoutMs });
        return `code de sortie : ${code}\n${output}`;
      },
    };
    this.workDir = path.join(this.root, '.triade');
  }

  async start() {
    this.mcpClients = await startMcpServers(this.config.mcpServers, {
      onError: (name, err) => this.emit('system', 'warning', `Serveur MCP « ${name} » indisponible : ${err.message}`),
    });
    for (const c of this.mcpClients) this.emit('system', 'info', `MCP « ${c.name} » : ${c.tools.length} outil(s)`);
    return this;
  }

  stop() {
    for (const c of this.mcpClients) c.close();
  }

  emit(role, type, text, extra = {}) {
    this.onEvent({ role, type, text, ...extra });
  }

  /** Outils externes : connecteurs (GitHub, Vercel…) + serveurs MCP. */
  externalTools({ readOnly }) {
    const all = [...connectorTools(), ...this.mcpClients.flatMap((c) => c.asTriadeTools())];
    return readOnly ? all.filter((t) => t.kind === 'read') : all;
  }

  /** Outils ask_<rôle> : consulter un autre cerveau (lecture seule, conversation courte). */
  consultTools(selfRole) {
    return ROLES.filter((r) => r !== selfRole).map((other) => ({
      name: `ask_${other}`,
      kind: 'read',
      description: `Pose une question au cerveau ${ROLE_LABELS[other]} (${this.brains[other].provider.label}) et obtiens sa réponse. À utiliser pour ce qui relève de sa spécialité.`,
      parameters: {
        type: 'object',
        properties: { question: { type: 'string', description: 'Question précise, avec le contexte utile' } },
        required: ['question'],
      },
      summarize: (i) => `consulte ${ROLE_LABELS[other]} : ${i.question.slice(0, 80)}`,
      run: async ({ question }) => {
        this.emit(other, 'phase', `consulté par ${ROLE_LABELS[selfRole]}`);
        const r = await this.agent(other, P.CONSULT(other), [{ role: 'user', content: [{ type: 'text', text: this.briefing(question) }] }], {
          tools: [...READ_TOOLS, ...this.externalTools({ readOnly: true })],
          maxTurns: 10,
        });
        return r.text || '(pas de réponse)';
      },
    }));
  }

  async agent(role, system, messages, { tools, maxTurns }) {
    const r = await runAgent({ brain: this.brains[role], system, messages, tools, ctx: this.ctx, maxTurns, onEvent: this.onEvent });
    this.usage[role].input += r.usage.input;
    this.usage[role].output += r.usage.output;
    this.emit(role, 'usage_total', '', { usage: { ...this.usage[role] } });
    return r;
  }

  briefing(text) {
    const extra = [];
    if (this.task) extra.push(`## Demande du client\n${this.task}`);
    if (this.plan) extra.push(`## Plan de l'Architecte\n${this.plan}`);
    if (this.design) extra.push(`## Spécification du Designer\n${this.design}`);
    return [...extra, `## Message\n${text}`].join('\n\n');
  }

  save(name, content) {
    fs.mkdirSync(this.workDir, { recursive: true });
    fs.writeFileSync(path.join(this.workDir, name), content);
  }

  projectOverview() {
    const tree = fileTools.find((t) => t.name === 'list_files').run({}, this.ctx);
    const lines = tree.split('\n');
    return `Racine : ${this.root}\nFichiers (${lines.length}${lines.length >= 500 ? '+' : ''}) :\n${lines.slice(0, 200).join('\n')}${lines.length > 200 ? '\n…' : ''}`;
  }

  // ---------------------------------------------------------------- phases

  async planPhase() {
    this.emit('architect', 'phase', 'Conception du plan technique', { step: 'plan' });
    const r = await this.agent(
      'architect',
      P.ARCHITECT_PLAN,
      [{ role: 'user', content: [{ type: 'text', text: `## Demande du client\n${this.task}\n\n## Projet\n${this.projectOverview()}` }] }],
      { tools: [...READ_TOOLS, ...this.externalTools({ readOnly: true }), ...this.consultTools('architect')], maxTurns: 30 },
    );
    this.plan = r.text;
    this.save('plan.md', this.plan);
    this.emit('architect', 'artifact', 'plan.md', { file: 'plan.md' });
    return this.plan;
  }

  async designPhase() {
    this.emit('designer', 'phase', 'Spécification du design', { step: 'design' });
    const r = await this.agent(
      'designer',
      P.DESIGNER_SPEC,
      [{ role: 'user', content: [{ type: 'text', text: this.briefing('Rédige la spécification de design pour ce projet.') }] }],
      { tools: [...READ_TOOLS, ...this.externalTools({ readOnly: true }), ...this.consultTools('designer')], maxTurns: 30 },
    );
    this.design = r.text;
    this.save('design.md', this.design);
    this.emit('designer', 'artifact', 'design.md', { file: 'design.md' });
    return this.design;
  }

  coderTools() {
    return [...fileTools, ...shellTools, ...this.externalTools({ readOnly: false }), ...this.consultTools('coder')];
  }

  async codePhase() {
    this.emit('coder', 'phase', 'Implémentation', { step: 'code' });
    this.coderMessages = [{ role: 'user', content: [{ type: 'text', text: this.briefing('Implémente le projet selon le plan et la spécification de design.') }] }];
    const r = await this.agent('coder', P.CODER_IMPLEMENT, this.coderMessages, {
      tools: this.coderTools(),
      maxTurns: this.config.pipeline.coderMaxTurns,
    });
    this.coderSummary = r.text;
    return r.text;
  }

  async coderFix(feedback) {
    this.coderMessages.push({ role: 'user', content: [{ type: 'text', text: feedback }] });
    const r = await this.agent('coder', P.CODER_IMPLEMENT, this.coderMessages, {
      tools: this.coderTools(),
      maxTurns: this.config.pipeline.coderMaxTurns,
    });
    this.coderSummary = r.text;
    return r.text;
  }

  /** Lance les vérifications ; renvoie les échecs (vide = tout passe). */
  async verifyPhase() {
    const { install, checks } = detectVerifyCommands(this.root, this.config.verifyCommands);
    if (!install && !checks.length) {
      this.emit('system', 'info', 'Aucune commande de vérification détectée.');
      return { ran: false, failures: [] };
    }
    this.emit('system', 'phase', 'Vérification automatique', { step: 'verify' });
    const runTool = shellTools[0];
    const failures = [];
    for (const command of [install, ...checks].filter(Boolean)) {
      const perm = await this.ctx.permissions.check(runTool, { command }, 'vérification');
      if (!perm.allowed) {
        this.emit('system', 'warning', `Vérification ignorée : ${command}`);
        continue;
      }
      this.emit('system', 'tool_call', `$ ${command}`, { name: 'run_command', summary: `$ ${command}` });
      const { code, output } = await runShell(command, { cwd: this.root, env: this.ctx.env, timeoutMs: 900_000 });
      this.emit('system', 'tool_result', output.slice(-400), { name: 'run_command', isError: code !== 0, content: output });
      if (code !== 0) {
        failures.push({ command, output: output.slice(-8000) });
        if (command === install) break;
      }
    }
    return { ran: true, failures };
  }

  async reviewPhase(round) {
    this.emit('system', 'phase', `Revue croisée (tour ${round})`, { step: 'review' });
    const diff = (await gitDiff(this.root)) ?? `Fichiers modifiés : ${[...this.ctx.changedFiles].join(', ') || '(inconnus)'}`;
    const request = this.briefing(
      `Le Codeur annonce :\n${this.coderSummary || '(aucun résumé)'}\n\n## Modifications\n\`\`\`diff\n${diff}\n\`\`\`\n\nFais ta revue.`,
    );
    const review = (role, system) =>
      this.agent(role, system, [{ role: 'user', content: [{ type: 'text', text: request }] }], {
        tools: [...READ_TOOLS, ...this.externalTools({ readOnly: true }), ...this.consultTools(role)],
        maxTurns: 25,
      }).then((r) => ({ role, text: r.text, verdict: P.parseVerdict(r.text) }));
    // Les deux relecteurs travaillent en parallèle.
    return Promise.all([review('architect', P.ARCHITECT_REVIEW), review('designer', P.DESIGNER_REVIEW)]);
  }

  // ---------------------------------------------------------------- pipeline

  /**
   * @param {string} task
   * @param {object} [opts] {planOnly, skipDesign, commit, push, pr, branch}
   */
  async run(task, opts = {}) {
    this.task = task;
    this.plan = this.design = this.coderSummary = null;
    const started = Date.now();
    const report = { task, reviews: [], verification: null, delivery: [] };

    await this.planPhase();
    if (!opts.skipDesign) await this.designPhase();
    if (opts.planOnly) {
      this.emit('system', 'done', 'Plan et design prêts dans .triade/ (mode plan seul).');
      return { ...report, plan: this.plan, design: this.design };
    }

    await this.codePhase();

    const rounds = Math.max(0, this.config.pipeline.reviewRounds);
    let lastVerify = { ran: false, failures: [] };
    for (let round = 1; round <= Math.max(1, rounds); round++) {
      if (this.config.pipeline.verify) {
        lastVerify = await this.verifyPhase();
        for (let attempt = 0; lastVerify.failures.length && attempt < 2; attempt++) {
          this.emit('coder', 'phase', 'Correction des vérifications en échec', { step: 'code' });
          await this.coderFix(
            `Les vérifications automatiques échouent. Corrige le code (pas les tests, sauf s'ils sont faux) :\n\n${lastVerify.failures
              .map((f) => `$ ${f.command}\n${f.output}`)
              .join('\n\n')}`,
          );
          lastVerify = await this.verifyPhase();
        }
      }
      if (rounds === 0) break;

      const reviews = await this.reviewPhase(round);
      report.reviews.push({ round, reviews: reviews.map((r) => ({ role: r.role, verdict: r.verdict })) });
      for (const r of reviews) {
        this.emit(r.role, 'verdict', r.verdict.approved ? 'Approuvé ✔' : `${r.verdict.issues.length} problème(s) à corriger`, { verdict: r.verdict });
      }
      if (reviews.every((r) => r.verdict.approved)) break;
      if (round === rounds) {
        this.emit('system', 'warning', 'Nombre maximal de tours de revue atteint ; problèmes restants listés dans le rapport.');
        break;
      }
      const feedback = reviews
        .filter((r) => !r.verdict.approved)
        .map(
          (r) =>
            `### ${ROLE_LABELS[r.role]}\n` +
            r.verdict.issues.map((i) => `- [${i.severity || '?'}] ${i.file ? `${i.file} : ` : ''}${i.problem || ''}${i.fix ? ` → ${i.fix}` : ''}`).join('\n'),
        )
        .join('\n\n');
      this.emit('coder', 'phase', 'Corrections demandées par la revue', { step: 'code' });
      await this.coderFix(`La revue croisée demande ces corrections. Traite chaque point, puis relance les vérifications :\n\n${feedback}`);
    }
    report.verification = lastVerify;

    if (opts.commit || opts.push || opts.pr) {
      this.emit('system', 'phase', 'Livraison Git', { step: 'deliver' });
      try {
        report.delivery = await deliver({ task, summary: this.coderSummary || '', push: opts.push, pr: opts.pr, branch: opts.branch }, this.ctx);
        for (const s of report.delivery) this.emit('system', 'info', s);
      } catch (err) {
        this.emit('system', 'warning', `Livraison : ${err.message}`);
        report.delivery.push(`Échec : ${err.message}`);
      }
    }

    report.durationSec = Math.round((Date.now() - started) / 1000);
    report.usage = this.usage;
    report.summary = this.coderSummary;
    this.save('report.md', renderReport(report, this));
    this.emit('system', 'artifact', 'report.md', { file: 'report.md' });
    this.emit('system', 'done', 'Terminé. Rapport : .triade/report.md');
    return report;
  }
}

export function renderReport(report, triade) {
  const lines = [`# Rapport Triade`, '', `**Demande :** ${report.task}`, '', `**Durée :** ${report.durationSec}s`, '', '## Cerveaux', ''];
  for (const role of ROLES) {
    const u = report.usage[role];
    lines.push(`- ${ROLE_LABELS[role]} — ${triade.brains[role].provider.label} — ${u.input} tokens entrée / ${u.output} sortie`);
  }
  lines.push('', '## Résumé du Codeur', '', report.summary || '(aucun)', '', '## Vérification', '');
  const v = report.verification;
  lines.push(!v?.ran ? 'Non lancée.' : v.failures.length ? `❌ ${v.failures.map((f) => f.command).join(', ')}` : '✅ Toutes les vérifications passent.');
  lines.push('', '## Revues', '');
  for (const r of report.reviews) {
    for (const rv of r.reviews) {
      lines.push(`- Tour ${r.round} — ${ROLE_LABELS[rv.role]} : ${rv.verdict.approved ? 'approuvé' : 'à corriger'}`);
      for (const i of rv.verdict.issues) lines.push(`  - [${i.severity || '?'}] ${i.file || ''} ${i.problem || ''}`);
    }
  }
  if (report.delivery.length) lines.push('', '## Livraison', '', ...report.delivery.map((d) => `- ${d}`));
  return lines.join('\n') + '\n';
}
