import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';

process.env.TRIADE_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'triade-home-'));
delete process.env.GITHUB_TOKEN;
const { createWebServer } = await import('../src/web/server.js');

function project() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'triade-web-'));
  fs.mkdirSync(path.join(root, '.triade'));
  const verdict = 'OK\n```json\n{"approved": true, "issues": []}\n```';
  fs.writeFileSync(
    path.join(root, '.triade', 'config.json'),
    JSON.stringify({
      pipeline: { reviewRounds: 1, verify: false },
      brains: {
        architect: { provider: 'mock', model: 'a', script: [{ text: '# Plan' }, { text: verdict }] },
        designer: { provider: 'mock', model: 'd', script: [{ text: '# Design' }, { text: verdict }] },
        coder: { provider: 'mock', model: 'c', script: [{ text: 'Je code.', calls: [{ name: 'write_file', input: { path: 'index.html', content: '<h1>ok</h1>' } }] }, { text: 'Fini.' }] },
      },
    }),
  );
  return root;
}

test('serveur web : sécurité, exécution et autorisation par l’interface', async (t) => {
  const root = project();
  const web = createWebServer({ root, port: 0, token: 'jeton-de-test-0123456789' });
  const { port } = await web.listen();
  t.after(() => web.close());
  const base = `http://127.0.0.1:${port}`;
  const auth = { Authorization: 'Bearer jeton-de-test-0123456789' };
  const call = (method, url, body, headers = {}) =>
    fetch(base + url, { method, headers: { ...auth, 'X-Triade': '1', 'Content-Type': 'application/json', ...headers }, body: body ? JSON.stringify(body) : undefined });

  // Accès refusé sans jeton, avec un mauvais hôte, ou sans l'en-tête anti-CSRF.
  assert.equal((await fetch(`${base}/api/state`)).status, 401);
  const hostStatus = await new Promise((resolve) =>
    http.get({ host: '127.0.0.1', port, path: '/api/state', headers: { ...auth, Host: 'evil.example' } }, (res) => (res.resume(), resolve(res.statusCode))),
  );
  assert.equal(hostStatus, 403, 'protection DNS rebinding');
  assert.equal((await fetch(`${base}/api/runs`, { method: 'POST', headers: auth, body: '{}' })).status, 403);
  // L'URL avec jeton pose un cookie de session.
  const login = await fetch(`${base}/?token=jeton-de-test-0123456789`, { redirect: 'manual' });
  assert.equal(login.status, 302);
  assert.match(login.headers.get('set-cookie'), /triade_session=.*HttpOnly.*SameSite=Strict/);
  // L'interface est servie.
  assert.match(await (await fetch(base + '/')).text(), /Triade Studio/);

  const state = await (await call('GET', '/api/state')).json();
  assert.equal(state.brains.coder.provider, 'mock');

  // Lancement en mode « ask » : l'écriture du Codeur attend une réponse de l'interface.
  const run = await (await call('POST', '/api/runs', { task: 'Une page', mode: 'ask' })).json();
  assert.equal((await call('POST', '/api/runs', { task: 'Une autre' })).status, 409, 'une seule tâche à la fois');

  let pending;
  for (let i = 0; i < 100 && !pending; i++) {
    await new Promise((r) => setTimeout(r, 30));
    pending = (await (await call('GET', '/api/state')).json()).pendingPermissions[0];
  }
  assert.ok(pending, 'une autorisation est demandée');
  assert.match(pending.question, /index\.html/);
  assert.equal((await call('POST', `/api/permissions/${pending.id}`, { answer: 'y' })).status, 200);

  let finished;
  for (let i = 0; i < 100; i++) {
    await new Promise((r) => setTimeout(r, 30));
    finished = await (await call('GET', `/api/runs/${run.id}`)).json();
    if (finished.status !== 'running') break;
  }
  assert.equal(finished.status, 'done');
  assert.equal(fs.readFileSync(path.join(root, 'index.html'), 'utf8'), '<h1>ok</h1>');
  assert.ok(finished.events.some((e) => e.type === 'verdict'));
  const plan = await (await call('GET', '/api/artifacts/plan.md')).json();
  assert.equal(plan.content, '# Plan');
  assert.equal((await call('GET', '/api/artifacts/..%2F..%2Fetc%2Fpasswd')).status, 400);

  // Enregistrement de la configuration des cerveaux.
  const saved = await (await call('PUT', '/api/config', { brains: { coder: { provider: 'mistral', model: 'codestral-latest' } } })).json();
  const userCfg = JSON.parse(fs.readFileSync(path.join(process.env.TRIADE_HOME, 'config.json'), 'utf8'));
  assert.equal(userCfg.brains.coder.provider, 'mistral');
  // La configuration du projet garde la priorité, et l'interface le signale.
  assert.equal(saved.brains.coder.provider, 'mock');
  assert.equal(saved.projectBrains, true);
});
