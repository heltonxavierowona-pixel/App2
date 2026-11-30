// Commandes de gestion : connecteurs, cerveaux, diagnostic.
import { spawnSync } from 'node:child_process';
import { CONNECTORS, getConnector } from '../connectors/index.js';
import { tokenFromGhCli, deviceFlowLogin, GITHUB_SECRET } from '../connectors/github.js';
import { getSecret, setSecret, mask } from '../credentials.js';
import { ROLES, ROLE_LABELS, loadConfig, saveUserConfig, userConfigPath } from '../config.js';
import { PROVIDERS } from '../providers/index.js';
import { startMcpServers } from '../connectors/mcp.js';
import { color, ask, askHidden } from './ui.js';

const log = (s = '') => process.stdout.write(s + '\n');

export async function listConnectors() {
  log(color.bold('\nOutils connectés'));
  for (const c of CONNECTORS.filter((c) => !c.model)) {
    const t = getSecret(c.secret);
    log(`  ${t ? color.green('●') : color.gray('○')} ${c.name.padEnd(12)} ${color.gray(t ? mask(t) : `triade connect ${c.id}`)}`);
  }
  log(color.bold('\nFournisseurs de modèles'));
  for (const c of CONNECTORS.filter((c) => c.model)) {
    const t = getSecret(c.secret);
    log(`  ${t ? color.green('●') : color.gray('○')} ${c.name.padEnd(20)} ${color.gray(t ? mask(t) : `triade connect ${c.id}`)}`);
  }
  const cfg = loadConfig();
  const mcp = Object.keys(cfg.mcpServers || {});
  log(color.bold('\nServeurs MCP') + color.gray(` (${mcp.length ? mcp.join(', ') : 'aucun — ajoutez-les dans .mcp.json ou ~/.triade/config.json'})`));
  log('');
}

export async function connect(id, rl) {
  const c = getConnector(id);
  if (!c) {
    log(color.red(`Connecteur inconnu : ${id}. Disponibles : ${CONNECTORS.map((x) => x.id).join(', ')}`));
    return false;
  }
  let token = null;

  if (c.id === 'github') {
    const fromGh = tokenFromGhCli();
    const clientId = process.env.TRIADE_GITHUB_CLIENT_ID || loadConfig().github?.clientId;
    log(color.bold('\nConnexion à GitHub'));
    log(`  1. ${fromGh ? 'Importer le jeton du CLI « gh » (détecté)' : color.gray('Importer depuis « gh » (non connecté : lancez « gh auth login »)')}`);
    log(`  2. ${clientId ? 'Se connecter dans le navigateur (OAuth device flow)' : color.gray('Navigateur (OAuth) — nécessite TRIADE_GITHUB_CLIENT_ID')}`);
    log('  3. Coller un jeton personnel (https://github.com/settings/tokens)');
    const choice = (await ask(rl, '  Choix › ')).trim();
    if (choice === '1' && fromGh) token = fromGh;
    else if (choice === '2' && clientId) {
      token = await deviceFlowLogin(clientId, {
        onCode: (code, url) => log(`\n  Ouvrez ${color.cyan(url)} et saisissez le code ${color.bold(code)}\n  En attente…`),
      });
    }
  }
  if (!token) {
    log(color.gray(`  ${c.help}`));
    token = await askHidden(`  Jeton ${c.name} : `);
  }
  if (!token) {
    log(color.yellow('  Annulé.'));
    return false;
  }
  if (c.test) {
    try {
      log(color.green(`  ✔ ${await c.test(token)}`));
    } catch (err) {
      log(color.red(`  ✗ Jeton refusé : ${err.message}`));
      return false;
    }
  }
  setSecret(c.secret, token);
  log(color.gray(`  Enregistré (fichier local protégé, mode 600).`));
  if (c.id === 'github') log(color.gray('  git push / pull en HTTPS utiliseront ce jeton automatiquement.'));
  return true;
}

export function disconnect(id) {
  const c = getConnector(id);
  if (!c) return log(color.red(`Connecteur inconnu : ${id}`));
  setSecret(c.secret, null);
  log(`${c.name} déconnecté.`);
}

export function showBrains(cfg = loadConfig()) {
  log(color.bold('\nCerveaux'));
  for (const role of ROLES) {
    const b = cfg.brains[role];
    log(`  ${ROLE_LABELS[role].padEnd(11)} ${b.provider}/${b.model}${b.effort ? color.gray(` (effort ${b.effort})`) : ''}${b.baseURL ? color.gray(` @ ${b.baseURL}`) : ''}`);
  }
  log(color.gray(`\n  Modifier : triade init   ou   ${userConfigPath()}\n`));
}

const SUGGESTIONS = {
  architect: 'anthropic / claude-opus-5-5 — raisonnement et vision d’ensemble',
  designer: 'google / gemini-2.5-pro, ou anthropic / claude-opus-5-5 — sens visuel et UX',
  coder: 'openai / gpt-5, ou un modèle orienté code (via openrouter, mistral, deepseek…)',
};

export async function initBrains(rl) {
  const cfg = loadConfig();
  log(color.bold('\nConfiguration des trois cerveaux'));
  log(color.gray(`Fournisseurs : ${PROVIDERS.join(', ')}. Laissez vide pour garder la valeur actuelle.\n`));
  const brains = {};
  for (const role of ROLES) {
    const cur = cfg.brains[role];
    log(`${color.bold(ROLE_LABELS[role])}  ${color.gray('suggestion : ' + SUGGESTIONS[role])}`);
    const provider = (await ask(rl, `  fournisseur [${cur.provider}] › `)).trim() || cur.provider;
    if (!PROVIDERS.includes(provider)) log(color.yellow(`  « ${provider} » : fournisseur non prédéfini, une URL compatible OpenAI sera demandée.`));
    const model = (await ask(rl, `  modèle [${provider === cur.provider ? cur.model : ''}] › `)).trim() || (provider === cur.provider ? cur.model : '');
    const b = { provider, model };
    if (!PROVIDERS.includes(provider)) b.baseURL = (await ask(rl, '  URL de l’API (compatible OpenAI) › ')).trim();
    brains[role] = b;
    const conn = getConnector(provider === 'gemini' ? 'google' : provider);
    if (conn && !getSecret(conn.secret)) {
      const yes = (await ask(rl, `  Aucune clé ${conn.name}. La saisir maintenant ? [O/n] › `)).trim().toLowerCase();
      if (yes !== 'n') await connect(conn.id, rl);
    }
    log('');
  }
  const mode = (await ask(rl, `Mode de permission (ask / auto-edit / auto) [${cfg.permissionMode}] › `)).trim() || cfg.permissionMode;
  saveUserConfig({ brains, permissionMode: mode });
  log(color.green(`✔ Configuration enregistrée dans ${userConfigPath()}`));
  showBrains(loadConfig());
}

export async function doctor() {
  const cfg = loadConfig();
  const ok = (b, s, hint = '') => log(`  ${b ? color.green('✔') : color.red('✗')} ${s}${!b && hint ? color.gray(' — ' + hint) : ''}`);
  log(color.bold('\nDiagnostic Triade'));
  ok(Number(process.versions.node.split('.')[0]) >= 20, `Node.js ${process.versions.node}`, 'Node 20+ requis');
  ok(spawnSync('git', ['--version']).status === 0, 'git installé', 'installez git');
  ok(spawnSync('rg', ['--version']).status === 0, 'ripgrep (recherche rapide)', 'optionnel');
  for (const role of ROLES) {
    const b = cfg.brains[role];
    const conn = getConnector(b.provider === 'gemini' ? 'google' : b.provider);
    const has = b.provider === 'mock' || b.provider === 'ollama' || !conn || !!getSecret(b.apiKeyEnv || conn.secret);
    ok(has, `${ROLE_LABELS[role]} : ${b.provider}/${b.model}`, conn ? `clé manquante : triade connect ${conn.id}` : '');
  }
  ok(!!getSecret(GITHUB_SECRET), 'GitHub connecté', 'triade connect github');
  const servers = Object.keys(cfg.mcpServers || {});
  if (servers.length) {
    const clients = await startMcpServers(cfg.mcpServers, { onError: (n, e) => ok(false, `MCP ${n}`, e.message) });
    for (const cl of clients) {
      ok(true, `MCP ${cl.name} : ${cl.tools.length} outil(s)`);
      cl.close();
    }
  }
  log('');
}
