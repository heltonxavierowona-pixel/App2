// Serveur web de Triade : API JSON + flux d'événements en direct (SSE) + interface.
// Aucune dépendance : module http de Node.
//
// Sécurité : ce serveur peut écrire des fichiers et lancer des commandes sur votre machine.
//  - il écoute sur 127.0.0.1 par défaut ;
//  - l'accès exige un jeton secret (dans l'URL affichée au démarrage), échangé contre un cookie HttpOnly ;
//  - les requêtes qui modifient quelque chose exigent l'en-tête X-Triade (bloque les requêtes d'autres sites) ;
//  - l'en-tête Host est vérifié (protection contre le « DNS rebinding »).
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { loadConfig, saveUserConfig, ROLES, ROLE_LABELS, HOME_DIR } from '../config.js';
import { Permissions, MODES } from '../permissions.js';
import { Triade } from '../orchestrator.js';
import { runAgent } from '../agent.js';
import { fileTools } from '../tools/files.js';
import { runShell } from '../tools/shell.js';
import { CONSULT } from '../brains/prompts.js';
import { PROVIDERS } from '../providers/index.js';
import { CONNECTORS, getConnector } from '../connectors/index.js';
import { gh, tokenFromGhCli, deviceFlowLogin, gitAskpassEnv, GITHUB_SECRET } from '../connectors/github.js';
import { getSecret, setSecret, mask } from '../credentials.js';
import { gitDiff, isGitRepo } from '../git.js';

const PUBLIC_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'public');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml' };
const ARTIFACTS = ['plan.md', 'design.md', 'report.md'];

export function createWebServer({ root = process.cwd(), host = '127.0.0.1', port = 4317, token = process.env.TRIADE_WEB_TOKEN } = {}) {
  const secret = token || crypto.randomBytes(24).toString('base64url');
  const state = {
    root: path.resolve(root),
    runs: [], // {id, task, kind, status, startedAt, endedAt, events, report, error}
    active: null, // {run, controller, triade}
    pendingPermissions: new Map(), // id -> {resolve, payload}
    clients: new Set(),
  };

  // ------------------------------------------------------------- événements
  function broadcast(event) {
    const data = `data: ${JSON.stringify(event)}\n\n`;
    for (const res of state.clients) res.write(data);
  }

  function record(run, ev) {
    const event = { ...ev, runId: run.id, t: Date.now() };
    // Regroupe les fragments de texte consécutifs pour garder un historique compact.
    const last = run.events[run.events.length - 1];
    if (ev.type === 'text_delta' && last?.type === 'text_delta' && last.role === ev.role) last.text += ev.text;
    else if (ev.type === 'tool_result') run.events.push({ ...event, content: String(ev.content || '').slice(0, 4000) });
    else run.events.push(event);
    broadcast(ev.type === 'tool_result' ? { ...event, content: String(ev.content || '').slice(0, 4000) } : event);
  }

  function summary(run) {
    const { events, ...rest } = run;
    return { ...rest, eventCount: events.length };
  }

  // ------------------------------------------------------------- permissions
  function webPrompter(run) {
    return (question, { dangerous } = {}) =>
      new Promise((resolve) => {
        const id = crypto.randomUUID();
        const payload = { id, question, dangerous: !!dangerous, runId: run.id };
        state.pendingPermissions.set(id, { resolve, payload });
        record(run, { type: 'permission', role: 'system', ...payload });
        run.controller?.signal.addEventListener('abort', () => {
          if (state.pendingPermissions.delete(id)) resolve('n');
        });
      });
  }

  // ------------------------------------------------------------- exécutions
  function newRun(kind, task) {
    if (state.active) throw httpError(409, 'Une tâche est déjà en cours. Attendez la fin ou arrêtez-la.');
    const run = { id: crypto.randomUUID().slice(0, 8), kind, task, status: 'running', startedAt: Date.now(), events: [], root: state.root };
    state.runs.unshift(run);
    state.runs.splice(30);
    run.controller = new AbortController();
    Object.defineProperty(run, 'controller', { enumerable: false, value: run.controller });
    broadcast({ type: 'run_started', run: summary(run) });
    return run;
  }

  function finishRun(run, patch) {
    Object.assign(run, { endedAt: Date.now(), ...patch });
    state.active = null;
    broadcast({ type: 'run_finished', run: summary(run) });
  }

  async function startRun(body) {
    const task = String(body.task || '').trim();
    if (!task) throw httpError(400, 'Décrivez ce que vous voulez construire.');
    const config = loadConfig(state.root);
    const mode = MODES.includes(body.mode) ? body.mode : config.permissionMode;
    if (body.rounds !== undefined && body.rounds !== '') config.pipeline.reviewRounds = Math.max(0, Math.min(5, Number(body.rounds) || 0));
    const run = newRun('build', task);
    run.mode = mode;
    let triade;
    try {
      triade = new Triade({
        root: state.root,
        config,
        permissions: new Permissions(mode, webPrompter(run)),
        onEvent: (ev) => record(run, ev),
      });
    } catch (err) {
      finishRun(run, { status: 'error', error: err.message });
      throw httpError(400, err.message);
    }
    triade.ctx.signal = run.controller.signal;
    state.active = { run, triade };
    (async () => {
      try {
        await triade.start();
        const delivery = body.delivery || 'none';
        const report = await triade.run(task, {
          planOnly: !!body.planOnly,
          skipDesign: !!body.skipDesign,
          commit: ['commit', 'push', 'pr'].includes(delivery),
          push: ['push', 'pr'].includes(delivery),
          pr: delivery === 'pr',
        });
        const failed = report?.verification?.failures?.length;
        finishRun(run, { status: failed ? 'warning' : 'done', report: { usage: report.usage, delivery: report.delivery, durationSec: report.durationSec } });
      } catch (err) {
        record(run, { type: 'warning', role: 'system', text: err.message });
        finishRun(run, { status: run.controller.signal.aborted ? 'stopped' : 'error', error: err.message });
      } finally {
        triade.stop();
      }
    })();
    return summary(run);
  }

  async function startAsk(body) {
    const role = body.role;
    if (!ROLES.includes(role)) throw httpError(400, 'Rôle inconnu.');
    const question = String(body.question || '').trim();
    if (!question) throw httpError(400, 'Question vide.');
    const config = loadConfig(state.root);
    const run = newRun('ask', `${ROLE_LABELS[role]} : ${question}`);
    let triade;
    try {
      triade = new Triade({ root: state.root, config, permissions: new Permissions('ask'), onEvent: (ev) => record(run, ev) });
    } catch (err) {
      finishRun(run, { status: 'error', error: err.message });
      throw httpError(400, err.message);
    }
    triade.ctx.signal = run.controller.signal;
    state.active = { run, triade };
    runAgent({
      brain: triade.brains[role],
      system: CONSULT(role),
      messages: [{ role: 'user', content: [{ type: 'text', text: question }] }],
      tools: fileTools.filter((t) => t.kind === 'read'),
      ctx: triade.ctx,
      maxTurns: 15,
      onEvent: (ev) => record(run, ev),
    })
      .then(() => finishRun(run, { status: 'done' }))
      .catch((err) => {
        record(run, { type: 'warning', role: 'system', text: err.message });
        finishRun(run, { status: 'error', error: err.message });
      });
    return summary(run);
  }

  // ------------------------------------------------------------- état
  function connectorsState() {
    return CONNECTORS.map((c) => ({
      id: c.id,
      name: c.name,
      model: !!c.model,
      help: c.help,
      connected: !!getSecret(c.secret),
      masked: getSecret(c.secret) ? mask(getSecret(c.secret)) : null,
      fromEnv: !!process.env[c.secret],
      tools: (c.tools || []).map((t) => t.name),
    }));
  }

  async function appState() {
    const config = loadConfig(state.root);
    return {
      root: state.root,
      isGit: await isGitRepo(state.root),
      brains: config.brains,
      roles: ROLES.map((r) => ({ id: r, label: ROLE_LABELS[r] })),
      providers: PROVIDERS,
      permissionMode: config.permissionMode,
      modes: MODES,
      pipeline: config.pipeline,
      mcpServers: config.mcpServers,
      connectors: connectorsState(),
      runs: state.runs.map(summary),
      activeRunId: state.active?.run.id || null,
      pendingPermissions: [...state.pendingPermissions.values()].map((p) => p.payload),
      projectBrains: (() => {
        try {
          return !!JSON.parse(fs.readFileSync(path.join(state.root, '.triade', 'config.json'), 'utf8')).brains;
        } catch {
          return false;
        }
      })(),
      githubClientId: !!(process.env.TRIADE_GITHUB_CLIENT_ID || config.github?.clientId),
      ghCli: !!tokenFromGhCli(),
    };
  }

  // ------------------------------------------------------------- routes
  const routes = {
    'GET /api/state': () => appState(),

    'GET /api/runs/:id': ({ params }) => {
      const run = state.runs.find((r) => r.id === params.id);
      if (!run) throw httpError(404, 'Exécution introuvable.');
      return run;
    },
    'POST /api/runs': ({ body }) => startRun(body),
    'POST /api/ask': ({ body }) => startAsk(body),
    'POST /api/runs/:id/stop': ({ params }) => {
      if (state.active?.run.id !== params.id) throw httpError(404, 'Aucune exécution active avec cet identifiant.');
      state.active.run.controller.abort();
      return { ok: true };
    },

    'POST /api/permissions/:id': ({ params, body }) => {
      const p = state.pendingPermissions.get(params.id);
      if (!p) throw httpError(404, 'Demande expirée.');
      state.pendingPermissions.delete(params.id);
      const answer = ['y', 'a', 'n'].includes(body.answer) ? body.answer : 'n';
      p.resolve(answer);
      broadcast({ type: 'permission_resolved', id: params.id, answer, runId: p.payload.runId });
      return { ok: true };
    },

    'GET /api/artifacts/:name': ({ params }) => {
      if (!ARTIFACTS.includes(params.name)) throw httpError(400, 'Fichier non autorisé.');
      const file = path.join(state.root, '.triade', params.name);
      return { name: params.name, content: fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null };
    },
    'GET /api/diff': async () => ({ diff: (await gitDiff(state.root, 200_000)) ?? null }),

    'POST /api/project': ({ body }) => {
      if (state.active) throw httpError(409, 'Impossible de changer de projet pendant une exécution.');
      const p = path.resolve(String(body.path || '').replace(/^~(?=$|\/)/, os.homedir()));
      if (!fs.existsSync(p) || !fs.statSync(p).isDirectory()) throw httpError(400, `Dossier introuvable : ${p}`);
      state.root = p;
      return appState();
    },
    'POST /api/project/init': async () => {
      const r = await runShell('git init -q && git status --short | head -1', { cwd: state.root });
      if (r.code !== 0) throw httpError(400, r.output);
      return appState();
    },

    'PUT /api/config': ({ body }) => {
      if (body.brains) {
        const current = loadConfig(state.root).brains;
        const brains = {};
        for (const role of ROLES) {
          const b = body.brains[role];
          if (!b) {
            brains[role] = current[role];
            continue;
          }
          if (!PROVIDERS.includes(b.provider) && !b.baseURL) throw httpError(400, `${ROLE_LABELS[role]} : fournisseur inconnu (ou précisez une URL compatible OpenAI).`);
          if (!String(b.model || '').trim()) throw httpError(400, `${ROLE_LABELS[role]} : modèle requis.`);
          brains[role] = { provider: String(b.provider), model: String(b.model).trim() };
          if (b.effort) brains[role].effort = String(b.effort);
          if (b.baseURL) brains[role].baseURL = String(b.baseURL).trim();
        }
        replaceUserConfigKey('brains', brains);
      }
      if (body.permissionMode) {
        if (!MODES.includes(body.permissionMode)) throw httpError(400, 'Mode inconnu.');
        saveUserConfig({ permissionMode: body.permissionMode });
      }
      if (body.pipeline) {
        const p = body.pipeline;
        saveUserConfig({
          pipeline: {
            reviewRounds: Math.max(0, Math.min(5, Number(p.reviewRounds) || 0)),
            coderMaxTurns: Math.max(5, Math.min(300, Number(p.coderMaxTurns) || 80)),
            verify: !!p.verify,
          },
        });
      }
      if (body.mcpServers !== undefined) {
        if (!body.mcpServers || typeof body.mcpServers !== 'object' || Array.isArray(body.mcpServers)) throw httpError(400, 'mcpServers doit être un objet JSON.');
        replaceUserConfigKey('mcpServers', body.mcpServers);
      }
      return appState();
    },

    'POST /api/connectors/:id': async ({ params, body }) => {
      const c = getConnector(params.id);
      if (!c) throw httpError(404, 'Connecteur inconnu.');
      const tokenValue = String(body.token || '').trim();
      if (!tokenValue) throw httpError(400, 'Jeton vide.');
      let info = 'enregistré';
      if (c.test) {
        try {
          info = await c.test(tokenValue);
        } catch (err) {
          throw httpError(400, `Jeton refusé : ${err.message}`);
        }
      }
      setSecret(c.secret, tokenValue);
      return { ok: true, info, state: await appState() };
    },
    'DELETE /api/connectors/:id': async ({ params }) => {
      const c = getConnector(params.id);
      if (!c) throw httpError(404, 'Connecteur inconnu.');
      setSecret(c.secret, null);
      return appState();
    },
    'POST /api/github/import-gh': async () => {
      const t = tokenFromGhCli();
      if (!t) throw httpError(400, 'Le CLI « gh » n’est pas connecté sur cette machine (lancez « gh auth login »).');
      const info = await getConnector('github').test(t);
      setSecret(GITHUB_SECRET, t);
      return { ok: true, info, state: await appState() };
    },
    'POST /api/github/device': async () => {
      const clientId = process.env.TRIADE_GITHUB_CLIENT_ID || loadConfig(state.root).github?.clientId;
      if (!clientId) throw httpError(400, 'Définissez TRIADE_GITHUB_CLIENT_ID (identifiant d’une OAuth App GitHub avec Device Flow).');
      return new Promise((resolve, reject) => {
        deviceFlowLogin(clientId, { onCode: (code, url) => resolve({ code, url }) })
          .then(async (t) => broadcast({ type: 'github_connected', info: await getConnector('github').test(t) }))
          .catch((err) => {
            broadcast({ type: 'github_error', error: err.message });
            reject(httpError(400, err.message));
          });
      });
    },
    'GET /api/github/repos': async () => {
      const repos = await gh('GET', '/user/repos?per_page=100&sort=pushed&affiliation=owner,collaborator,organization_member');
      return repos.map((r) => ({ full_name: r.full_name, private: r.private, description: r.description, pushed_at: r.pushed_at, default_branch: r.default_branch, html_url: r.html_url }));
    },
    'POST /api/github/clone': async ({ body }) => {
      if (state.active) throw httpError(409, 'Impossible pendant une exécution.');
      const name = String(body.full_name || '');
      if (!/^[\w.-]+\/[\w.-]+$/.test(name)) throw httpError(400, 'Nom de dépôt invalide.');
      const base = path.resolve(String(body.dir || path.join(os.homedir(), 'triade-projets')).replace(/^~(?=$|\/)/, os.homedir()));
      const dest = path.join(base, name.split('/')[1]);
      fs.mkdirSync(base, { recursive: true });
      if (!fs.existsSync(dest)) {
        const r = await runShell(`git clone https://github.com/${name}.git ${JSON.stringify(dest)}`, {
          cwd: base,
          env: gitAskpassEnv(getSecret(GITHUB_SECRET)),
          timeoutMs: 600_000,
        });
        if (r.code !== 0) throw httpError(400, `Clonage impossible : ${r.output.slice(-500)}`);
      }
      state.root = dest;
      return appState();
    },
    'POST /api/github/create-repo': async ({ body }) => {
      const name = String(body.name || '').trim();
      if (!/^[\w.-]+$/.test(name)) throw httpError(400, 'Nom de dépôt invalide.');
      const repo = await gh('POST', '/user/repos', { name, private: body.private !== false, description: body.description || '' });
      if (!(await isGitRepo(state.root))) await runShell('git init -q', { cwd: state.root });
      const hasOrigin = (await runShell('git remote get-url origin', { cwd: state.root })).code === 0;
      if (!hasOrigin) await runShell(`git remote add origin ${JSON.stringify(repo.clone_url)}`, { cwd: state.root });
      return { url: repo.html_url, state: await appState() };
    },
  };

  const compiled = Object.entries(routes).map(([key, handler]) => {
    const [method, pattern] = key.split(' ');
    const names = [];
    const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, n) => (names.push(n), '([^/]+)')) + '$');
    return { method, re, names, handler };
  });

  // ------------------------------------------------------------- HTTP
  function allowedHost(req) {
    const h = (req.headers.host || '').replace(/:\d+$/, '').replace(/^\[|\]$/g, '');
    const extra = (process.env.TRIADE_WEB_ALLOWED_HOSTS || '').split(',').map((s) => s.trim()).filter(Boolean);
    return ['localhost', '127.0.0.1', '::1', host, ...extra].includes(h);
  }

  function authed(req) {
    const cookie = Object.fromEntries(
      (req.headers.cookie || '').split(';').map((c) => c.trim().split('=')).filter((p) => p.length === 2),
    ).triade_session;
    const bearer = (req.headers.authorization || '').replace(/^Bearer\s+/, '');
    const ok = (v) => v && v.length === secret.length && crypto.timingSafeEqual(Buffer.from(v), Buffer.from(secret));
    return ok(cookie) || ok(bearer);
  }

  function send(res, status, body, headers = {}) {
    const data = typeof body === 'string' ? body : JSON.stringify(body);
    res.writeHead(status, { 'Content-Type': typeof body === 'string' ? 'text/plain; charset=utf-8' : 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
    res.end(data);
  }

  function readBody(req) {
    return new Promise((resolve, reject) => {
      let size = 0;
      const chunks = [];
      req.on('data', (c) => {
        size += c.length;
        if (size > 2_000_000) {
          reject(httpError(413, 'Requête trop volumineuse.'));
          req.destroy();
        } else chunks.push(c);
      });
      req.on('end', () => {
        if (!chunks.length) return resolve({});
        try {
          resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
        } catch {
          reject(httpError(400, 'JSON invalide.'));
        }
      });
      req.on('error', reject);
    });
  }

  const SECURITY_HEADERS = {
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https://avatars.githubusercontent.com; connect-src 'self'; frame-ancestors 'none'",
  };

  const server = http.createServer(async (req, res) => {
    try {
      if (!allowedHost(req)) return send(res, 403, 'Hôte non autorisé.');
      const url = new URL(req.url, 'http://localhost');

      // Échange du jeton de l'URL contre un cookie de session.
      if (url.searchParams.has('token')) {
        const t = url.searchParams.get('token');
        if (t.length === secret.length && crypto.timingSafeEqual(Buffer.from(t), Buffer.from(secret))) {
          res.writeHead(302, { Location: '/', 'Set-Cookie': `triade_session=${secret}; HttpOnly; SameSite=Strict; Path=/`, ...SECURITY_HEADERS });
          return res.end();
        }
        return send(res, 401, 'Jeton invalide.', SECURITY_HEADERS);
      }

      if (url.pathname.startsWith('/api/')) {
        if (!authed(req)) return send(res, 401, { error: 'Non authentifié : ouvrez l’URL affichée dans le terminal.' });
        if (req.method !== 'GET' && req.headers['x-triade'] !== '1') return send(res, 403, { error: 'En-tête X-Triade manquant.' });

        if (req.method === 'GET' && url.pathname === '/api/stream') {
          res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
          res.write(': connecté\n\n');
          state.clients.add(res);
          const ping = setInterval(() => res.write(': ping\n\n'), 20_000);
          req.on('close', () => {
            clearInterval(ping);
            state.clients.delete(res);
          });
          return;
        }

        for (const r of compiled) {
          if (r.method !== req.method) continue;
          const m = url.pathname.match(r.re);
          if (!m) continue;
          const params = Object.fromEntries(r.names.map((n, i) => [n, decodeURIComponent(m[i + 1])]));
          const body = ['POST', 'PUT', 'DELETE'].includes(req.method) ? await readBody(req) : {};
          const result = await r.handler({ params, body, query: url.searchParams });
          return send(res, 200, result ?? { ok: true });
        }
        return send(res, 404, { error: 'Route inconnue.' });
      }

      // Fichiers statiques (l'interface elle-même ne contient aucun secret).
      const rel = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
      const file = path.join(PUBLIC_DIR, path.normalize(rel));
      if (!file.startsWith(PUBLIC_DIR) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
        return send(res, 200, fs.readFileSync(path.join(PUBLIC_DIR, 'index.html'), 'utf8'), { 'Content-Type': MIME['.html'], ...SECURITY_HEADERS });
      }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache', ...SECURITY_HEADERS });
      fs.createReadStream(file).pipe(res);
    } catch (err) {
      const status = err.status || 500;
      if (!res.headersSent) send(res, status, { error: err.message });
      else res.end();
    }
  });

  return {
    server,
    state,
    secret,
    listen: () =>
      new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, host, () => {
          const actualPort = server.address().port;
          const shownHost = host === '0.0.0.0' || host === '::' ? 'localhost' : host;
          resolve({ port: actualPort, url: `http://${shownHost}:${actualPort}/?token=${secret}` });
        });
      }),
    close: () => {
      state.active?.run.controller.abort();
      for (const c of state.clients) c.end();
      return new Promise((r) => server.close(r));
    },
  };
}

/** Remplace entièrement une clé de ~/.triade/config.json (sans fusion). */
function replaceUserConfigKey(key, value) {
  const file = path.join(HOME_DIR, 'config.json');
  let current = {};
  try {
    current = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    /* fichier absent */
  }
  current[key] = value;
  fs.mkdirSync(HOME_DIR, { recursive: true });
  fs.writeFileSync(file, JSON.stringify(current, null, 2) + '\n');
}

function httpError(status, message) {
  return Object.assign(new Error(message), { status });
}
