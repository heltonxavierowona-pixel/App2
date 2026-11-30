// Outil d'exécution de commandes (tests, build, git, CLI de déploiement…).
import { spawn } from 'node:child_process';

const MAX_OUT = 30_000;

// Commandes qui demandent toujours confirmation, même en mode « auto ».
const DANGEROUS = [
  /\brm\s+-[a-z]*r[a-z]*f?\s+(\/|~|\*|\.\s*$)/i,
  /\bgit\s+push\b.*(--force|-f\b)/,
  /\bgit\s+reset\s+--hard\b/,
  /\bgit\s+clean\s+-[a-z]*f/,
  /\b(mkfs|dd\s+if=|shutdown|reboot)\b/,
  /\bcurl\b.*\|\s*(sh|bash)\b/,
  /\b(npm|pnpm|yarn)\s+publish\b/,
  /\bvercel\b.*--prod\b/,
  /\bnetlify\b.*--prod\b/,
  /\bDROP\s+(TABLE|DATABASE)\b/i,
];

export function isDangerous(command) {
  return DANGEROUS.some((re) => re.test(command));
}

function truncate(s) {
  if (s.length <= MAX_OUT) return s;
  const half = MAX_OUT / 2;
  return `${s.slice(0, half)}\n… (${s.length - MAX_OUT} caractères coupés) …\n${s.slice(-half)}`;
}

export function runShell(command, { cwd, env = {}, timeoutMs = 300_000, signal } = {}) {
  return new Promise((resolve) => {
    const child = spawn(process.platform === 'win32' ? 'cmd' : 'bash', process.platform === 'win32' ? ['/c', command] : ['-lc', command], {
      cwd,
      env: { ...process.env, ...env, CI: process.env.CI || '1', FORCE_COLOR: '0' },
      signal,
    });
    let out = '';
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (out += d));
    const timer = setTimeout(() => child.kill('SIGTERM'), timeoutMs);
    child.on('error', (err) => {
      clearTimeout(timer);
      resolve({ code: -1, output: String(err.message) });
    });
    child.on('close', (code, sig) => {
      clearTimeout(timer);
      resolve({ code: code ?? -1, output: truncate(out) + (sig ? `\n(interrompu : ${sig})` : '') });
    });
  });
}

export const shellTools = [
  {
    name: 'run_command',
    kind: 'exec',
    description:
      "Exécute une commande shell à la racine du projet (installer des dépendances, lancer tests/lint/build, git, CLI). Les jetons des outils connectés (GitHub, Vercel, Netlify, Supabase…) sont déjà disponibles en variables d'environnement. Évitez les commandes interactives ou qui ne se terminent pas (serveurs de dev).",
    parameters: {
      type: 'object',
      properties: {
        command: { type: 'string', description: 'Commande à exécuter' },
        timeout_ms: { type: 'integer', description: 'Délai maximum (défaut 300000)' },
      },
      required: ['command'],
    },
    summarize: (i) => `$ ${i.command}`,
    dangerous: (i) => isDangerous(i.command || ''),
    async run({ command, timeout_ms }, ctx) {
      const { code, output } = await runShell(command, {
        cwd: ctx.root,
        env: ctx.env,
        timeoutMs: Math.min(timeout_ms || 300_000, 1_800_000),
        signal: ctx.signal,
      });
      return `code de sortie : ${code}\n${output || '(aucune sortie)'}`;
    },
  },
];
