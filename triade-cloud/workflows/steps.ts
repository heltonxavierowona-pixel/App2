// Étapes du workflow Triade. Chaque fonction « use step » s'exécute dans sa propre
// invocation serveur, est rejouable, et peut utiliser Node, la sandbox et la base.
import { Sandbox } from '@vercel/sandbox';
import { adminClient } from '@/lib/supabase/admin';
import { chat } from '@/lib/engine/providers';
import { summarize } from '@/lib/engine/tools';
import { emit, getSandbox, getUserSecret, resolveApiKey, safePath, sandboxName, sh, shellQuote, SANDBOX_ROOT } from '@/lib/engine/server';
import type { Block, Brains, Message, PermissionMode, Role, RunOptions, ToolCallBlock, ToolDef } from '@/lib/engine/types';

const MAX_RESULT = 40_000;
const clip = (s: string) => (s.length > MAX_RESULT ? `${s.slice(0, MAX_RESULT)}\n… (résultat tronqué)` : s);

export type RunContext = {
  runId: string;
  userId: string;
  task: string;
  kind: 'build' | 'ask';
  brains: Brains;
  keySource: Record<Role, 'user' | 'platform'>;
  mode: PermissionMode;
  options: Required<RunOptions> & { askRole?: Role };
  repo: string | null;
  defaultBranch: string;
  overview: string;
};

// ---------------------------------------------------------------- préparation
export async function setupRun(runId: string): Promise<RunContext> {
  'use step';
  const db = adminClient();
  const { data: run, error } = await db.from('runs').select('*, projects(repo_full_name, default_branch)').eq('id', runId).single();
  if (error || !run) throw new Error(`Exécution introuvable : ${error?.message}`);
  const opts = run.options || {};
  const repo: string | null = run.projects?.repo_full_name ?? null;
  const defaultBranch: string = run.projects?.default_branch ?? 'main';

  await db.from('runs').update({ status: 'running' }).eq('id', runId);
  await emit(runId, run.user_id, 'phase', 'system', { text: 'Préparation de l’espace de travail', step: 'setup' });

  const token = repo ? await getUserSecret(run.user_id, 'github') : null;
  const timeout = Number(process.env.TRIADE_SANDBOX_TIMEOUT_MS || 45 * 60_000);
  let sandbox: Sandbox;
  try {
    sandbox = await Sandbox.get({ name: sandboxName(runId) });
  } catch {
    sandbox = await Sandbox.create({
      name: sandboxName(runId),
      persistent: true,
      timeout,
      region: 'cdg1',
      resources: { vcpus: 2 },
      tags: { app: 'triade', run: runId.slice(0, 32) },
      ...(repo
        ? {
            source: token
              ? { type: 'git' as const, url: `https://github.com/${repo}.git`, username: 'x-access-token', password: token, depth: 50, revision: defaultBranch }
              : { type: 'git' as const, url: `https://github.com/${repo}.git`, depth: 50, revision: defaultBranch },
          }
        : {}),
    });
  }
  if (!repo) await sh(sandbox, 'git init -q 2>/dev/null; git config user.email triade@local; git config user.name Triade');
  const files = await sh(sandbox, 'git ls-files --cached --others --exclude-standard 2>/dev/null | head -400');
  const lines = files.output.trim() ? files.output.trim().split('\n') : [];
  await emit(runId, run.user_id, 'info', 'system', { text: repo ? `Dépôt ${repo} cloné (${lines.length} fichiers).` : 'Espace de travail vide prêt.' });

  return {
    runId,
    userId: run.user_id,
    task: run.task,
    kind: run.kind,
    brains: opts.brains,
    keySource: opts.keySource,
    mode: run.mode,
    options: {
      planOnly: !!opts.planOnly,
      skipDesign: !!opts.skipDesign,
      delivery: opts.delivery || 'none',
      reviewRounds: Math.max(0, Math.min(3, Number(opts.reviewRounds ?? 2))),
      coderMaxTurns: Math.max(5, Math.min(150, Number(opts.coderMaxTurns ?? 80))),
      verify: opts.verify !== false,
      askRole: opts.askRole,
    },
    repo,
    defaultBranch,
    overview: `Dépôt : ${repo ?? '(nouveau projet)'}\nFichiers (${lines.length}${lines.length >= 400 ? '+' : ''}) :\n${lines.slice(0, 200).join('\n')}${lines.length > 200 ? '\n…' : ''}`,
  };
}

export async function emitEvent(runId: string, userId: string, type: string, role: string | null, payload: Record<string, unknown>) {
  'use step';
  await emit(runId, userId, type, role, payload);
}

// ---------------------------------------------------------------- un tour de cerveau
export type TurnInput = {
  ctx: Pick<RunContext, 'runId' | 'userId' | 'brains' | 'keySource'>;
  role: Role;
  convId: string;
  expectedLen: number;
  system: string;
  append: Block[]; // nouveau message utilisateur (texte ou résultats d'outils)
  tools: ToolDef[];
};
export type TurnOutput = {
  text: string;
  calls: ToolCallBlock[];
  stop: 'end' | 'tool_use' | 'max_tokens' | 'refusal';
  refusal?: string;
  len: number;
  usage: { input: number; output: number };
};

export async function brainTurn(input: TurnInput): Promise<TurnOutput> {
  'use step';
  const { ctx, role, convId, expectedLen, system, append, tools } = input;
  const db = adminClient();
  const { data } = await db.from('conversations').select('messages').eq('id', convId).maybeSingle();
  // En cas de nouvelle tentative de l'étape, on repart de l'état attendu.
  const messages: Message[] = ((data?.messages as Message[]) || []).slice(0, expectedLen);
  messages.push({ role: 'user', content: append });

  const cfg = ctx.brains[role];
  const apiKey = await resolveApiKey(ctx.userId, cfg.provider, ctx.keySource[role]);
  await emit(ctx.runId, ctx.userId, 'thinking', role, {});

  // Le texte est diffusé par petits lots pour limiter les écritures.
  let buffer = '';
  const flush = async () => {
    if (!buffer) return;
    const text = buffer;
    buffer = '';
    await emit(ctx.runId, ctx.userId, 'text_delta', role, { text });
  };
  const timer = setInterval(() => void flush(), 350);
  let res;
  try {
    res = await chat(cfg, apiKey, { system, messages, tools, onText: (d) => (buffer += d) });
  } finally {
    clearInterval(timer);
    await flush();
  }

  messages.push({ role: 'assistant', content: res.content, raw: res.raw });
  await db.from('conversations').upsert({ id: convId, run_id: ctx.runId, messages, updated_at: new Date().toISOString() });
  const text = res.content.filter((b) => b.type === 'text').map((b) => (b as { text: string }).text).join('\n').trim();
  await emit(ctx.runId, ctx.userId, 'turn_end', role, {});
  return {
    text,
    calls: res.content.filter((b): b is ToolCallBlock => b.type === 'tool_call'),
    stop: res.stop,
    refusal: res.refusal,
    len: messages.length,
    usage: res.usage,
  };
}

// ---------------------------------------------------------------- outils dans la sandbox
async function execTool(sandbox: Sandbox, name: string, input: Record<string, unknown>): Promise<string> {
  switch (name) {
    case 'read_file': {
      const path = safePath(input.path);
      const buf = await sandbox.readFileToBuffer({ path, cwd: SANDBOX_ROOT });
      if (!buf) throw new Error(`Fichier introuvable : ${path}`);
      const lines = buf.toString('utf8').split('\n');
      const start = Math.max(1, Number(input.offset) || 1);
      const limit = Number(input.limit) || 2000;
      const out = lines.slice(start - 1, start - 1 + limit).map((l, i) => `${String(start + i).padStart(5)}\t${l}`).join('\n');
      return out || '(fichier vide)';
    }
    case 'list_files': {
      const { output } = await sh(sandbox, 'git ls-files --cached --others --exclude-standard 2>/dev/null | head -3000');
      let list = output.trim().split('\n').filter(Boolean);
      if (input.pattern) {
        const re = new RegExp(
          '(^|/)' +
            String(input.pattern)
              .replace(/[.+^${}()|[\]\\]/g, '\\$&')
              .replace(/\*\*\/?/g, '\u0000')
              .replace(/\*/g, '[^/]*')
              .replace(/\?/g, '[^/]')
              .replace(/\u0000/g, '(?:.*/)?') +
            '$',
        );
        list = list.filter((f) => re.test(f));
      }
      return list.slice(0, 500).join('\n') || '(aucun fichier)';
    }
    case 'search': {
      const glob = input.glob ? `--include=${shellQuote(String(input.glob))}` : '';
      const { output } = await sh(
        sandbox,
        `grep -rnIE --exclude-dir=node_modules --exclude-dir=.git --exclude-dir=dist --exclude-dir=.next ${glob} -e ${shellQuote(String(input.pattern))} . 2>/dev/null | cut -c1-300 | head -300`,
      );
      return output.trim().replace(/^\.\//gm, '') || '(aucun résultat)';
    }
    case 'write_file': {
      const path = safePath(input.path);
      const dir = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
      if (dir) await sh(sandbox, `mkdir -p ${shellQuote(dir)}`);
      await sandbox.writeFiles([{ path: `${SANDBOX_ROOT}/${path}`, content: Buffer.from(String(input.content), 'utf8') }]);
      return `Écrit : ${path}`;
    }
    case 'edit_file': {
      const path = safePath(input.path);
      const buf = await sandbox.readFileToBuffer({ path, cwd: SANDBOX_ROOT });
      if (!buf) throw new Error(`Fichier introuvable : ${path}`);
      const text = buf.toString('utf8');
      const oldS = String(input.old_string);
      const count = text.split(oldS).length - 1;
      if (count === 0) throw new Error('old_string introuvable : relisez le fichier et copiez le texte exact.');
      if (count > 1 && !input.replace_all) throw new Error(`old_string apparaît ${count} fois : ajoutez du contexte ou utilisez replace_all.`);
      const next = input.replace_all ? text.split(oldS).join(String(input.new_string)) : text.replace(oldS, () => String(input.new_string));
      await sandbox.writeFiles([{ path: `${SANDBOX_ROOT}/${path}`, content: Buffer.from(next, 'utf8') }]);
      return `Modifié : ${path}`;
    }
    case 'run_command': {
      const { code, output } = await sh(sandbox, String(input.command), { timeoutMs: Math.min(Number(input.timeout_ms) || 300_000, 900_000) });
      return `code de sortie : ${code}\n${output || '(aucune sortie)'}`;
    }
    default:
      throw new Error(`Outil inconnu : ${name}`);
  }
}

export async function runTool(runId: string, userId: string, role: Role, call: ToolCallBlock): Promise<{ content: string; isError: boolean }> {
  'use step';
  await emit(runId, userId, 'tool_call', role, { name: call.name, summary: summarize(call.name, call.input) });
  let content: string;
  let isError = false;
  try {
    content = clip(await execTool(await getSandbox(runId), call.name, call.input));
  } catch (err) {
    isError = true;
    content = `Erreur : ${(err as Error).message}`;
  }
  await emit(runId, userId, 'tool_result', role, { name: call.name, isError, content: content.slice(0, 4000) });
  return { content, isError };
}

// ---------------------------------------------------------------- autorisations
export async function createPermission(runId: string, userId: string, role: Role, tool: string, summary: string, dangerous: boolean): Promise<string> {
  'use step';
  const { data, error } = await adminClient()
    .from('permission_requests')
    .insert({ run_id: runId, user_id: userId, role, tool, summary, dangerous })
    .select('id')
    .single();
  if (error) throw new Error(error.message);
  await emit(runId, userId, 'permission', role, { id: data.id, summary, dangerous });
  return data.id as string;
}

export async function expirePermission(id: string) {
  'use step';
  await adminClient().from('permission_requests').update({ status: 'expired', answered_at: new Date().toISOString() }).eq('id', id).eq('status', 'pending');
}

// ---------------------------------------------------------------- vérification
export async function verifyStep(runId: string, userId: string): Promise<{ ran: boolean; failures: { command: string; output: string }[] }> {
  'use step';
  const sandbox = await getSandbox(runId);
  const pkgRaw = await sandbox.readFileToBuffer({ path: 'package.json', cwd: SANDBOX_ROOT }).catch(() => null);
  const commands: string[] = [];
  if (pkgRaw) {
    let pkg: { scripts?: Record<string, string>; dependencies?: object; devDependencies?: object } = {};
    try {
      pkg = JSON.parse(pkgRaw.toString('utf8'));
    } catch {
      /* package.json invalide */
    }
    const lock = await sh(sandbox, 'ls pnpm-lock.yaml yarn.lock package-lock.json 2>/dev/null | head -1');
    const pm = lock.output.includes('pnpm') ? 'pnpm' : lock.output.includes('yarn') ? 'yarn' : 'npm';
    if (Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).length) commands.push(pm === 'npm' ? (lock.output.includes('package-lock') ? 'npm ci' : 'npm install') : `npx --yes ${pm} install`);
    const s = pkg.scripts || {};
    const run = (x: string) => (pm === 'npm' ? `npm run ${x}` : `npx --yes ${pm} ${x}`);
    for (const x of ['typecheck', 'lint']) if (s[x]) commands.push(run(x));
    if (s.test && !/no test specified/.test(s.test)) commands.push(pm === 'npm' ? 'npm test' : `npx --yes ${pm} test`);
    if (s.build) commands.push(run('build'));
  }
  if (!commands.length) {
    await emit(runId, userId, 'info', 'system', { text: 'Aucune commande de vérification détectée.' });
    return { ran: false, failures: [] };
  }
  await emit(runId, userId, 'phase', 'system', { text: 'Vérification automatique', step: 'verify' });
  const failures: { command: string; output: string }[] = [];
  for (const command of commands) {
    await emit(runId, userId, 'tool_call', 'system', { name: 'run_command', summary: `$ ${command}` });
    const { code, output } = await sh(sandbox, command, { timeoutMs: 900_000 });
    await emit(runId, userId, 'tool_result', 'system', { name: 'run_command', isError: code !== 0, content: output.slice(-4000) });
    if (code !== 0) {
      failures.push({ command, output: output.slice(-8000) });
      if (/install|ci$/.test(command)) break;
    }
  }
  return { ran: true, failures };
}

export async function diffStep(runId: string, userId: string): Promise<string> {
  'use step';
  const sandbox = await getSandbox(runId);
  const { output } = await sh(sandbox, 'git add -A -N . 2>/dev/null; git --no-pager diff --stat HEAD 2>/dev/null; echo; git --no-pager diff HEAD 2>/dev/null | head -c 150000');
  await emit(runId, userId, 'diff', 'system', { diff: output.slice(0, 150_000) });
  return output.slice(0, 60_000);
}

// ---------------------------------------------------------------- livraison et fin
export async function deliverStep(ctx: Pick<RunContext, 'runId' | 'userId' | 'repo' | 'defaultBranch' | 'task'>, summary: string, pr: boolean): Promise<string[]> {
  'use step';
  const steps: string[] = [];
  if (!ctx.repo) return ['Pas de dépôt GitHub : livraison ignorée.'];
  const token = await getUserSecret(ctx.userId, 'github');
  if (!token) return ['GitHub non connecté : livraison ignorée.'];
  const sandbox = await getSandbox(ctx.runId);
  const slug = ctx.task.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'travail';
  const branch = `triade/${slug}-${ctx.runId.slice(0, 6)}`;
  const message = `${ctx.task.split('\n')[0].slice(0, 70)}\n\n${summary.slice(0, 3000)}\n\nRéalisé avec Triade (Architecte + Designer + Codeur).`;
  await sandbox.writeFiles([{ path: '/tmp/triade-commit.txt', content: Buffer.from(message, 'utf8') }]);
  const commit = await sh(sandbox, `git checkout -q -B ${shellQuote(branch)} && git add -A && (git -c user.name=Triade -c user.email=triade@users.noreply.github.com commit -q -F /tmp/triade-commit.txt || true)`);
  if (commit.code !== 0) throw new Error(`Commit impossible : ${commit.output}`);
  steps.push(`Branche ${branch}`);
  const auth = Buffer.from(`x-access-token:${token}`).toString('base64');
  const push = await sh(sandbox, `git -c http.extraHeader="Authorization: Basic ${auth}" push -u origin ${shellQuote(branch)} 2>&1 | grep -v Authorization`, { timeoutMs: 300_000 });
  if (push.code !== 0 && /error|fatal|rejected/i.test(push.output)) throw new Error(`Push refusé : ${push.output.slice(-500)}`);
  steps.push(`Poussé sur origin/${branch}`);
  let prUrl: string | null = null;
  if (pr) {
    const res = await fetch(`https://api.github.com/repos/${ctx.repo}/pulls`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'triade', 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: ctx.task.split('\n')[0].slice(0, 100), head: branch, base: ctx.defaultBranch, body: `${summary}\n\n---\n_Réalisé avec Triade : Architecte, Designer et Codeur._` }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(`Pull request refusée : ${data.message}`);
    prUrl = data.html_url;
    steps.push(`Pull request #${data.number} : ${prUrl}`);
  }
  await adminClient().from('runs').update({ branch, pr_url: prUrl }).eq('id', ctx.runId);
  for (const s of steps) await emit(ctx.runId, ctx.userId, 'info', 'system', { text: s });
  return steps;
}

export async function finalizeRun(runId: string, userId: string, status: string, usage: Record<string, { input: number; output: number }>, report: string | null, error: string | null) {
  'use step';
  const db = adminClient();
  await db.from('runs').update({ status, usage, error, ended_at: new Date().toISOString() }).eq('id', runId);
  if (report) await emit(runId, userId, 'artifact', 'system', { file: 'report.md', content: report });
  await emit(runId, userId, status === 'done' || status === 'warning' ? 'done' : 'warning', 'system', {
    text: status === 'done' ? 'Terminé.' : status === 'warning' ? 'Terminé, mais des vérifications échouent.' : `Arrêt : ${error ?? status}`,
    status,
  });
  await db.from('conversations').delete().eq('run_id', runId);
  try {
    // Supprime la machine virtuelle et son disque : le code reste sur GitHub (branche / PR).
    const sandbox = await getSandbox(runId);
    await sandbox.delete();
  } catch {
    /* déjà supprimée */
  }
}

