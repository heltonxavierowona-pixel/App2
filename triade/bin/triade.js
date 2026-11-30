#!/usr/bin/env node
// Point d'entrée du CLI Triade.
import readline from 'node:readline';
import { parseArgs } from 'node:util';
import { loadConfig, ROLES } from '../src/config.js';
import { Permissions, MODES } from '../src/permissions.js';
import { Triade } from '../src/orchestrator.js';
import { runAgent } from '../src/agent.js';
import { fileTools } from '../src/tools/files.js';
import { CONSULT } from '../src/brains/prompts.js';
import { banner, createRenderer, createPrompter, color } from '../src/cli/ui.js';
import { listConnectors, connect, disconnect, showBrains, initBrains, doctor } from '../src/cli/commands.js';

const HELP = `
${color.bold('triade')} — agent de codage à trois cerveaux (Architecte · Designer · Codeur)

${color.bold('Usage')}
  triade                              session interactive dans le dossier courant
  triade run "<demande>" [options]    réalise une demande de bout en bout
  triade ask <architect|designer|coder> "<question>"
  triade init                         choisir les trois modèles et saisir les clés
  triade brains                       afficher les cerveaux configurés
  triade connect <outil>              connecter GitHub, Vercel, Netlify, Supabase, Cloudflare, npm,
                                      ou une clé de modèle (anthropic, openai, google, openrouter…)
  triade disconnect <outil>
  triade connectors                   état des connexions et serveurs MCP
  triade doctor                       diagnostic
  triade web [--port 4317] [--host 127.0.0.1] [--open]
                                      interface web (Triade Studio)

${color.bold('Options de run')}
  --mode <ask|auto-edit|auto>   permissions (défaut : config, puis « ask »)
  --plan                        plan + design seulement, sans coder
  --no-design                   sauter la phase Designer
  --rounds <n>                  tours de revue croisée (défaut 2)
  --commit | --push | --pr      livrer : commit, push, ou push + pull request GitHub
  --branch <nom>                branche de livraison
  --cwd <dossier>               dossier du projet
  -v, --verbose                 afficher les résultats d'outils
`;

const { values: opts, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    mode: { type: 'string' },
    plan: { type: 'boolean' },
    'no-design': { type: 'boolean' },
    rounds: { type: 'string' },
    commit: { type: 'boolean' },
    push: { type: 'boolean' },
    pr: { type: 'boolean' },
    branch: { type: 'string' },
    cwd: { type: 'string' },
    verbose: { type: 'boolean', short: 'v' },
    help: { type: 'boolean', short: 'h' },
    port: { type: 'string' },
    host: { type: 'string' },
    open: { type: 'boolean' },
  },
});

const root = opts.cwd || process.cwd();
const interactive = process.stdin.isTTY;
let _rl;
// Interface readline créée à la demande (sinon elle garde le processus ouvert).
const rl = new Proxy({}, {
  get(_, prop) {
    if (prop === 'close') return () => _rl?.close();
    if (prop === 'closed') return _rl ? _rl.closed : true;
    _rl ||= readline.createInterface({ input: process.stdin, output: process.stdout, terminal: interactive });
    const v = _rl[prop];
    return typeof v === 'function' ? v.bind(_rl) : v;
  },
});

function buildTriade(config, permissions) {
  if (opts.rounds) config.pipeline.reviewRounds = Number(opts.rounds);
  return new Triade({ root, config, permissions, onEvent: createRenderer({ verbose: opts.verbose }) });
}

async function runTask(triade, task, extra = {}) {
  const controller = new AbortController();
  triade.ctx.signal = controller.signal;
  const onSigint = () => {
    process.stdout.write(color.yellow('\n⏹  Interruption demandée…\n'));
    controller.abort();
  };
  process.once('SIGINT', onSigint);
  try {
    return await triade.run(task, {
      planOnly: opts.plan,
      skipDesign: opts['no-design'],
      commit: opts.commit,
      push: opts.push,
      pr: opts.pr,
      branch: opts.branch,
      ...extra,
    });
  } catch (err) {
    process.stdout.write(color.red(`\n✗ ${err.message}\n`));
  } finally {
    process.removeListener('SIGINT', onSigint);
  }
}

async function askBrain(triade, role, question) {
  if (!ROLES.includes(role)) throw new Error(`Rôle inconnu : ${role} (${ROLES.join(', ')})`);
  await runAgent({
    brain: triade.brains[role],
    system: CONSULT(role),
    messages: [{ role: 'user', content: [{ type: 'text', text: question }] }],
    tools: fileTools.filter((t) => t.kind === 'read'),
    ctx: triade.ctx,
    maxTurns: 15,
    onEvent: createRenderer({ verbose: opts.verbose }),
  });
}

async function repl() {
  const config = loadConfig(root);
  const permissions = new Permissions(opts.mode || config.permissionMode, createPrompter(rl));
  process.stdout.write('\n' + banner(config.brains));
  process.stdout.write(color.gray(`  Projet : ${root}   ·   permissions : ${permissions.mode}   ·   /aide pour les commandes\n\n`));
  let triade;
  try {
    triade = await buildTriade(config, permissions).start();
  } catch (err) {
    process.stdout.write(color.red(`✗ ${err.message}\n`) + color.gray('  Lancez « triade init » pour configurer les cerveaux.\n'));
  }
  const delivery = { commit: false, push: false, pr: false };

  const prompt = () => rl.question(color.bold('▲ ') , handle);
  async function handle(line) {
    const input = line.trim();
    try {
      if (!input) return;
      if (input.startsWith('/')) {
        const [cmd, ...rest] = input.slice(1).split(' ');
        const arg = rest.join(' ').trim();
        switch (cmd) {
          case 'aide':
          case 'help':
            process.stdout.write(`
  ${color.bold('<demande>')}            les trois cerveaux réalisent la demande
  /plan <demande>       plan + design seulement
  /ask <rôle> <question> consulter un cerveau (architect, designer, coder)
  /mode <${MODES.join('|')}>
  /livraison <aucune|commit|push|pr>   après chaque demande
  /brains  /connectors  /connect <outil>  /init  /doctor  /quitter
`);
            break;
          case 'quitter':
          case 'exit':
          case 'quit':
            triade?.stop();
            rl.close();
            return;
          case 'mode':
            if (!MODES.includes(arg)) throw new Error(`Modes : ${MODES.join(', ')}`);
            permissions.mode = arg;
            process.stdout.write(color.gray(`Permissions : ${arg}\n`));
            break;
          case 'livraison':
            delivery.commit = ['commit', 'push', 'pr'].includes(arg);
            delivery.push = ['push', 'pr'].includes(arg);
            delivery.pr = arg === 'pr';
            process.stdout.write(color.gray(`Livraison : ${arg || 'aucune'}\n`));
            break;
          case 'brains':
            showBrains();
            break;
          case 'connectors':
            await listConnectors();
            break;
          case 'connect':
            if (await connect(arg, rl)) {
              triade?.stop();
              triade = await buildTriade(loadConfig(root), permissions).start();
            }
            break;
          case 'init':
            await initBrains(rl);
            triade?.stop();
            triade = await buildTriade(loadConfig(root), permissions).start();
            break;
          case 'doctor':
            await doctor();
            break;
          case 'ask': {
            const [role, ...q] = arg.split(' ');
            if (!triade) throw new Error('Cerveaux non configurés (/init).');
            await askBrain(triade, role, q.join(' '));
            break;
          }
          case 'plan':
            if (!triade) throw new Error('Cerveaux non configurés (/init).');
            await runTask(triade, arg, { planOnly: true });
            break;
          default:
            process.stdout.write(color.yellow(`Commande inconnue : /${cmd} (/aide)\n`));
        }
      } else {
        if (!triade) throw new Error('Cerveaux non configurés : lancez /init.');
        await runTask(triade, input, delivery);
      }
    } catch (err) {
      process.stdout.write(color.red(`✗ ${err.message}\n`));
    } finally {
      if (!rl.closed) prompt();
    }
  }
  prompt();
}

async function main() {
  const [cmd, ...rest] = positionals;
  if (opts.help || cmd === 'help') return void process.stdout.write(HELP);
  switch (cmd) {
    case undefined:
      if (!interactive) return process.stdout.write(HELP);
      return repl();
    case 'run': {
      const task = rest.join(' ').trim();
      if (!task) throw new Error('Précisez la demande : triade run "…"');
      const config = loadConfig(root);
      const permissions = new Permissions(opts.mode || config.permissionMode, interactive ? createPrompter(rl) : undefined);
      process.stdout.write('\n' + banner(config.brains));
      const triade = await buildTriade(config, permissions).start();
      const report = await runTask(triade, task);
      triade.stop();
      rl.close();
      const failed = report?.verification?.failures?.length;
      process.exitCode = report && !failed ? 0 : 1;
      return;
    }
    case 'ask': {
      const [role, ...q] = rest;
      const config = loadConfig(root);
      const triade = buildTriade(config, new Permissions('ask'));
      await askBrain(triade, role, q.join(' '));
      rl.close();
      return;
    }
    case 'init':
      await initBrains(rl);
      return rl.close();
    case 'brains':
      showBrains();
      return rl.close();
    case 'connect':
      if (!rest[0]) throw new Error('Précisez l’outil : triade connect github');
      await connect(rest[0], rl);
      return rl.close();
    case 'disconnect':
      disconnect(rest[0]);
      return rl.close();
    case 'connectors':
      await listConnectors();
      return rl.close();
    case 'doctor':
      await doctor();
      return rl.close();
    case 'web':
    case 'studio': {
      const { createWebServer } = await import('../src/web/server.js');
      const host = opts.host || process.env.TRIADE_WEB_HOST || '127.0.0.1';
      const web = createWebServer({ root, host, port: Number(opts.port || process.env.PORT || 4317) });
      const { url } = await web.listen();
      process.stdout.write(`\n  ${color.bold('▲ Triade Studio')} est prêt\n\n  ${color.cyan(url)}\n\n`);
      process.stdout.write(color.gray(`  Projet : ${root}\n  Ce lien contient un jeton secret : ne le partagez pas. Ctrl+C pour arrêter.\n`));
      if (!['127.0.0.1', 'localhost', '::1'].includes(host)) {
        process.stdout.write(color.yellow(`\n  ⚠ Le serveur écoute sur ${host} : toute personne ayant le lien peut agir sur cette machine.\n    Ajoutez votre nom de domaine à TRIADE_WEB_ALLOWED_HOSTS et placez-le derrière HTTPS.\n`));
      }
      if (opts.open) {
        const { spawn } = await import('node:child_process');
        const opener = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'explorer' : 'xdg-open';
        spawn(opener, [url], { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
      }
      process.on('SIGINT', async () => {
        await web.close();
        process.exit(0);
      });
      return;
    }
    default:
      process.stdout.write(color.red(`Commande inconnue : ${cmd}\n`) + HELP);
      rl.close();
      process.exitCode = 1;
  }
}

main().catch((err) => {
  process.stdout.write(color.red(`✗ ${err.message}\n`));
  rl.close();
  process.exitCode = 1;
});
