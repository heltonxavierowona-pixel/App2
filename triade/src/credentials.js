// Stockage local des jetons (GitHub, Vercel, clés API…).
// Fichier ~/.triade/credentials.json en mode 600 — jamais dans le dépôt.
// Une variable d'environnement a toujours priorité sur le fichier.
import fs from 'node:fs';
import path from 'node:path';
import { HOME_DIR } from './config.js';

const FILE = () => path.join(HOME_DIR, 'credentials.json');

function readAll() {
  try {
    return JSON.parse(fs.readFileSync(FILE(), 'utf8'));
  } catch {
    return {};
  }
}

function writeAll(data) {
  fs.mkdirSync(HOME_DIR, { recursive: true, mode: 0o700 });
  fs.writeFileSync(FILE(), JSON.stringify(data, null, 2) + '\n', { mode: 0o600 });
  try {
    fs.chmodSync(FILE(), 0o600);
  } catch {
    /* Windows */
  }
}

/** Lit un secret : d'abord l'env (ex. GITHUB_TOKEN), sinon le fichier. */
export function getSecret(name) {
  if (process.env[name]) return process.env[name];
  return readAll()[name] || null;
}

export function setSecret(name, value) {
  const all = readAll();
  if (value == null) delete all[name];
  else all[name] = value;
  writeAll(all);
}

export function listSecretNames() {
  return Object.keys(readAll());
}

/** Masque un secret pour l'affichage. */
export function mask(value) {
  if (!value) return '(absent)';
  return value.length <= 8 ? '••••' : `${value.slice(0, 4)}…${value.slice(-4)}`;
}
