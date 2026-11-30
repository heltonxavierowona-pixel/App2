// Connecteur GitHub : authentification + outils (PR, issues, dépôts) + git push via GIT_ASKPASS.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { getSecret, setSecret } from '../credentials.js';
import { HOME_DIR } from '../config.js';

const API = 'https://api.github.com';
export const GITHUB_SECRET = 'GITHUB_TOKEN';

export async function gh(method, url, body, token = getSecret(GITHUB_SECRET)) {
  if (!token) throw new Error('GitHub non connecté. Lancez « triade connect github ».');
  const res = await fetch(url.startsWith('http') ? url : API + url, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'triade-cli',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) throw new Error(`GitHub ${res.status} : ${data?.message || text}`);
  return data;
}

/** Récupère le jeton du CLI `gh` s'il est installé et connecté. */
export function tokenFromGhCli() {
  const r = spawnSync('gh', ['auth', 'token'], { encoding: 'utf8' });
  return r.status === 0 ? r.stdout.trim() || null : null;
}

/**
 * Connexion OAuth « device flow » : l'utilisateur ouvre une URL et saisit un code.
 * Nécessite l'identifiant d'une OAuth App GitHub (Settings → Developer settings → OAuth Apps,
 * cocher « Enable Device Flow »), fourni via TRIADE_GITHUB_CLIENT_ID ou config.github.clientId.
 */
export async function deviceFlowLogin(clientId, { scopes = 'repo workflow read:org', onCode } = {}) {
  const post = async (url, params) => {
    const res = await fetch(url, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(params),
    });
    return res.json();
  };
  const code = await post('https://github.com/login/device/code', { client_id: clientId, scope: scopes });
  if (code.error) throw new Error(code.error_description || code.error);
  onCode?.(code.user_code, code.verification_uri);
  let interval = (code.interval || 5) * 1000;
  const deadline = Date.now() + code.expires_in * 1000;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, interval));
    const tok = await post('https://github.com/login/oauth/access_token', {
      client_id: clientId,
      device_code: code.device_code,
      grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
    });
    if (tok.access_token) {
      setSecret(GITHUB_SECRET, tok.access_token);
      return tok.access_token;
    }
    if (tok.error === 'slow_down') interval += 5000;
    else if (tok.error !== 'authorization_pending') throw new Error(tok.error_description || tok.error);
  }
  throw new Error('Délai de connexion GitHub expiré.');
}

/**
 * Script GIT_ASKPASS : git obtient le jeton par une variable d'environnement,
 * sans qu'il apparaisse dans l'URL du remote ni dans l'historique.
 */
export function gitAskpassEnv(token) {
  if (!token) return {};
  const file = path.join(HOME_DIR, process.platform === 'win32' ? 'git-askpass.cmd' : 'git-askpass.sh');
  if (!fs.existsSync(file)) {
    fs.mkdirSync(HOME_DIR, { recursive: true });
    const script =
      process.platform === 'win32'
        ? '@echo off\r\necho %1 | findstr /i "Username" >nul && (echo x-access-token) || (echo %TRIADE_GIT_TOKEN%)\r\n'
        : '#!/bin/sh\ncase "$1" in\n  Username*) echo x-access-token ;;\n  *) echo "$TRIADE_GIT_TOKEN" ;;\nesac\n';
    fs.writeFileSync(file, script, { mode: 0o700 });
  }
  return { GIT_ASKPASS: file, GIT_TERMINAL_PROMPT: '0', TRIADE_GIT_TOKEN: token, GH_TOKEN: token, GITHUB_TOKEN: token };
}

/** Déduit owner/repo du remote « origin » du projet. */
export function detectRepo(root) {
  const r = spawnSync('git', ['remote', 'get-url', 'origin'], { cwd: root, encoding: 'utf8' });
  if (r.status !== 0) return null;
  const m = r.stdout.trim().match(/github\.com[:/]([^/]+)\/(.+?)(\.git)?$/);
  return m ? { owner: m[1], repo: m[2] } : null;
}

function repoArgs(input, ctx) {
  const detected = detectRepo(ctx.root);
  const owner = input.owner || detected?.owner;
  const repo = input.repo || detected?.repo;
  if (!owner || !repo) throw new Error('Dépôt introuvable : précisez owner et repo (aucun remote GitHub « origin »).');
  return { owner, repo };
}

const repoProps = {
  owner: { type: 'string', description: 'Propriétaire (défaut : remote origin)' },
  repo: { type: 'string', description: 'Nom du dépôt (défaut : remote origin)' },
};

export const githubTools = [
  {
    name: 'github_list_issues',
    kind: 'read',
    description: 'Liste les issues ouvertes du dépôt GitHub.',
    parameters: { type: 'object', properties: { ...repoProps, state: { type: 'string', enum: ['open', 'closed', 'all'] } }, required: [] },
    async run(input, ctx) {
      const { owner, repo } = repoArgs(input, ctx);
      const items = await gh('GET', `/repos/${owner}/${repo}/issues?state=${input.state || 'open'}&per_page=50`);
      return items.map((i) => `#${i.number} ${i.pull_request ? '[PR] ' : ''}${i.title} (${i.user?.login})`).join('\n') || '(aucune)';
    },
  },
  {
    name: 'github_get_issue',
    kind: 'read',
    description: "Lit une issue (ou PR) GitHub et ses commentaires.",
    parameters: { type: 'object', properties: { ...repoProps, number: { type: 'integer' } }, required: ['number'] },
    async run(input, ctx) {
      const { owner, repo } = repoArgs(input, ctx);
      const i = await gh('GET', `/repos/${owner}/${repo}/issues/${input.number}`);
      const comments = await gh('GET', `/repos/${owner}/${repo}/issues/${input.number}/comments?per_page=50`);
      return [`#${i.number} ${i.title}\n${i.body || ''}`, ...comments.map((c) => `— ${c.user?.login} : ${c.body}`)].join('\n\n');
    },
  },
  {
    name: 'github_create_pr',
    kind: 'network',
    description: 'Ouvre une pull request (la branche doit déjà être poussée).',
    parameters: {
      type: 'object',
      properties: {
        ...repoProps,
        title: { type: 'string' },
        body: { type: 'string' },
        head: { type: 'string', description: 'Branche source' },
        base: { type: 'string', description: 'Branche cible (défaut : branche par défaut du dépôt)' },
        draft: { type: 'boolean' },
      },
      required: ['title', 'head'],
    },
    summarize: (i) => `ouvrir la PR « ${i.title} » (${i.head} → ${i.base || 'défaut'})`,
    async run(input, ctx) {
      const { owner, repo } = repoArgs(input, ctx);
      const base = input.base || (await gh('GET', `/repos/${owner}/${repo}`)).default_branch;
      const pr = await gh('POST', `/repos/${owner}/${repo}/pulls`, {
        title: input.title,
        body: input.body || '',
        head: input.head,
        base,
        draft: !!input.draft,
      });
      return `PR #${pr.number} créée : ${pr.html_url}`;
    },
  },
  {
    name: 'github_comment',
    kind: 'network',
    description: 'Ajoute un commentaire sur une issue ou une PR.',
    parameters: { type: 'object', properties: { ...repoProps, number: { type: 'integer' }, body: { type: 'string' } }, required: ['number', 'body'] },
    summarize: (i) => `commenter #${i.number}`,
    async run(input, ctx) {
      const { owner, repo } = repoArgs(input, ctx);
      const c = await gh('POST', `/repos/${owner}/${repo}/issues/${input.number}/comments`, { body: input.body });
      return `Commentaire publié : ${c.html_url}`;
    },
  },
  {
    name: 'github_create_repo',
    kind: 'network',
    description: "Crée un dépôt GitHub (privé par défaut) dans le compte de l'utilisateur.",
    parameters: {
      type: 'object',
      properties: { name: { type: 'string' }, description: { type: 'string' }, private: { type: 'boolean' } },
      required: ['name'],
    },
    summarize: (i) => `créer le dépôt ${i.name} (${i.private === false ? 'public' : 'privé'})`,
    async run(input) {
      const r = await gh('POST', '/user/repos', {
        name: input.name,
        description: input.description || '',
        private: input.private !== false,
      });
      return `Dépôt créé : ${r.html_url}\nRemote : ${r.clone_url}`;
    },
  },
];

export const githubConnector = {
  id: 'github',
  name: 'GitHub',
  secret: GITHUB_SECRET,
  help: 'Jeton : https://github.com/settings/tokens (fine-grained : Contents, Pull requests, Issues en lecture/écriture) — ou « gh auth login » puis import automatique.',
  async test(token) {
    const u = await gh('GET', '/user', null, token);
    return `connecté en tant que ${u.login}`;
  },
  env: (token) => gitAskpassEnv(token),
  tools: githubTools,
};
