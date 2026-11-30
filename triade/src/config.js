// Configuration de Triade : cerveaux, permissions, connecteurs, serveurs MCP.
// Ordre de priorité (le dernier gagne) :
//   valeurs par défaut  <  ~/.triade/config.json  <  <projet>/.triade/config.json  <  variables d'environnement
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const HOME_DIR = process.env.TRIADE_HOME || path.join(os.homedir(), '.triade');

/** Les trois rôles. L'ordre compte : c'est l'ordre du pipeline. */
export const ROLES = ['architect', 'designer', 'coder'];

export const ROLE_LABELS = {
  architect: 'Architecte',
  designer: 'Designer',
  coder: 'Codeur',
};

// Valeurs par défaut : trois fournisseurs différents, pour que chaque cerveau
// compense les angles morts des autres. Les noms de modèles se changent avec
// `triade brains` ou dans config.json — vérifiez le dernier modèle de chaque fournisseur.
export const DEFAULT_CONFIG = {
  brains: {
    architect: { provider: 'anthropic', model: 'claude-opus-5-5', effort: 'high' },
    designer: { provider: 'google', model: 'gemini-2.5-pro' },
    coder: { provider: 'openai', model: 'gpt-5' },
  },
  // ask      : demande avant toute écriture et toute commande
  // auto-edit: écrit librement, demande avant les commandes
  // auto     : tout est automatique (les commandes dangereuses demandent toujours)
  permissionMode: 'ask',
  pipeline: {
    reviewRounds: 2, // nombre maximal de tours « revue croisée → correction »
    coderMaxTurns: 80,
    verify: true, // lance tests / lint / build après le codage
  },
  // Commandes de vérification ; vide = détection automatique (package.json, etc.)
  verifyCommands: [],
  // Même format que le .mcp.json de Claude Code
  mcpServers: {},
};

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    if (err.code === 'ENOENT') return {};
    throw new Error(`Fichier de configuration invalide : ${file} (${err.message})`);
  }
}

function isObject(v) {
  return v && typeof v === 'object' && !Array.isArray(v);
}

export function deepMerge(base, extra) {
  const out = { ...base };
  for (const [k, v] of Object.entries(extra || {})) {
    out[k] = isObject(v) && isObject(base[k]) ? deepMerge(base[k], v) : v;
  }
  return out;
}

export function userConfigPath() {
  return path.join(HOME_DIR, 'config.json');
}

export function projectConfigPath(root) {
  return path.join(root, '.triade', 'config.json');
}

/** Variables d'environnement : TRIADE_ARCHITECT_MODEL=..., TRIADE_CODER_PROVIDER=..., etc. */
function envOverrides() {
  const brains = {};
  for (const role of ROLES) {
    const up = role.toUpperCase();
    const b = {};
    if (process.env[`TRIADE_${up}_PROVIDER`]) b.provider = process.env[`TRIADE_${up}_PROVIDER`];
    if (process.env[`TRIADE_${up}_MODEL`]) b.model = process.env[`TRIADE_${up}_MODEL`];
    if (process.env[`TRIADE_${up}_BASE_URL`]) b.baseURL = process.env[`TRIADE_${up}_BASE_URL`];
    if (Object.keys(b).length) brains[role] = b;
  }
  const out = {};
  if (Object.keys(brains).length) out.brains = brains;
  if (process.env.TRIADE_PERMISSION_MODE) out.permissionMode = process.env.TRIADE_PERMISSION_MODE;
  return out;
}

export function loadConfig(root = process.cwd()) {
  let cfg = deepMerge(DEFAULT_CONFIG, readJson(userConfigPath()));
  cfg = deepMerge(cfg, readJson(projectConfigPath(root)));
  // Les serveurs MCP du projet au format Claude Code (.mcp.json) sont repris tels quels.
  const mcpJson = readJson(path.join(root, '.mcp.json'));
  if (isObject(mcpJson.mcpServers)) cfg.mcpServers = { ...mcpJson.mcpServers, ...cfg.mcpServers };
  cfg = deepMerge(cfg, envOverrides());
  return cfg;
}

export function saveUserConfig(patch) {
  fs.mkdirSync(HOME_DIR, { recursive: true });
  const current = readJson(userConfigPath());
  const next = deepMerge(current, patch);
  fs.writeFileSync(userConfigPath(), JSON.stringify(next, null, 2) + '\n');
  return next;
}
