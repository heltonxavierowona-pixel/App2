import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

process.env.TRIADE_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'triade-home-'));
delete process.env.GITHUB_TOKEN;

const { Triade } = await import('../src/orchestrator.js');
const { Permissions } = await import('../src/permissions.js');
const { MockProvider } = await import('../src/providers/mock.js');
const { validateInput, runAgent } = await import('../src/agent.js');
const { resolveInRoot, fileTools } = await import('../src/tools/files.js');
const { isDangerous } = await import('../src/tools/shell.js');
const { parseVerdict } = await import('../src/brains/prompts.js');
const { McpClient } = await import('../src/connectors/mcp.js');
const { DEFAULT_CONFIG, deepMerge } = await import('../src/config.js');
const { deliver } = await import('../src/git.js');
const { detectVerifyCommands } = await import('../src/verify.js');

const here = path.dirname(fileURLToPath(import.meta.url));
const tmpProject = () => fs.mkdtempSync(path.join(os.tmpdir(), 'triade-proj-'));
const verdict = (approved, issues = []) => `Revue faite.\n\`\`\`json\n${JSON.stringify({ approved, issues })}\n\`\`\``;

test('confinement des chemins au projet', () => {
  const root = tmpProject();
  assert.ok(resolveInRoot(root, 'src/a.js').endsWith(path.join('src', 'a.js')));
  assert.throws(() => resolveInRoot(root, '../outside.txt'), /hors du projet/);
  assert.throws(() => resolveInRoot(root, '/etc/passwd'), /hors du projet/);
  fs.symlinkSync(os.tmpdir(), path.join(root, 'lien'));
  assert.throws(() => resolveInRoot(root, 'lien/x'), /hors du projet/);
});

test('outils fichiers : écrire, modifier, lire, chercher', async () => {
  const root = tmpProject();
  const ctx = { root, changedFiles: new Set() };
  const t = Object.fromEntries(fileTools.map((x) => [x.name, x]));
  t.write_file.run({ path: 'src/a.txt', content: 'bonjour\nmonde\n' }, ctx);
  t.edit_file.run({ path: 'src/a.txt', old_string: 'monde', new_string: 'Triade' }, ctx);
  assert.match(t.read_file.run({ path: 'src/a.txt' }, ctx), /Triade/);
  assert.match(t.list_files.run({ pattern: '**/*.txt' }, ctx), /src\/a\.txt/);
  assert.match(t.search.run({ pattern: 'Triade' }, ctx), /a\.txt:2/);
  assert.throws(() => t.edit_file.run({ path: 'src/a.txt', old_string: 'absent', new_string: 'x' }, ctx), /introuvable/);
  assert.deepEqual([...ctx.changedFiles], ['src/a.txt']);
});

test('validation des entrées d’outil', () => {
  const schema = { type: 'object', properties: { path: { type: 'string' }, n: { type: 'integer' } }, required: ['path'] };
  assert.equal(validateInput(schema, { path: 'a', n: 2 }), null);
  assert.match(validateInput(schema, {}), /requis/);
  assert.match(validateInput(schema, { path: 3 }), /Type incorrect/);
  assert.match(validateInput(schema, { __invalid_json: '{"pa' }), /JSON invalide/);
});

test('permissions selon le mode', async () => {
  const write = { name: 'write_file', kind: 'write' };
  const exec = { name: 'run_command', kind: 'exec', dangerous: (i) => isDangerous(i.command) };
  assert.equal((await new Permissions('ask').check(write, {})).allowed, false);
  assert.equal((await new Permissions('auto-edit').check(write, {})).allowed, true);
  assert.equal((await new Permissions('auto-edit').check(exec, { command: 'ls' })).allowed, false);
  assert.equal((await new Permissions('auto').check(exec, { command: 'npm test' })).allowed, true);
  // Une commande dangereuse demande toujours, même en mode auto.
  assert.equal((await new Permissions('auto').check(exec, { command: 'git push --force origin main' })).allowed, false);
  let asked = 0;
  const p = new Permissions('ask', async () => (asked++, 'a'));
  await p.check(write, {});
  await p.check(write, {});
  assert.equal(asked, 1, '« toujours » mémorise l’autorisation');
});

test('lecture du verdict de revue', () => {
  assert.deepEqual(parseVerdict(verdict(true)), { approved: true, issues: [] });
  assert.equal(parseVerdict(verdict(false, [{ problem: 'x' }])).issues.length, 1);
  assert.equal(parseVerdict('pas de json').approved, false);
});

test('boucle d’agent : outils, erreurs et résultat final', async () => {
  const root = tmpProject();
  const provider = new MockProvider({
    script: [
      { text: 'Je crée le fichier.', calls: [{ name: 'write_file', input: { path: 'x.txt', content: 'ok' } }, { name: 'inexistant', input: {} }] },
      { text: 'Fini.' },
    ],
  });
  const r = await runAgent({
    brain: { role: 'coder', provider },
    system: 's',
    messages: [{ role: 'user', content: [{ type: 'text', text: 'go' }] }],
    tools: fileTools,
    ctx: { root, permissions: new Permissions('auto-edit'), changedFiles: new Set() },
  });
  assert.equal(r.text, 'Fini.');
  assert.equal(fs.readFileSync(path.join(root, 'x.txt'), 'utf8'), 'ok');
  const results = provider.calls[1].messages.find((m) => m.role === 'user' && m.content[0]?.type === 'tool_result').content;
  assert.equal(results.length, 2, 'tous les résultats dans un seul message');
  assert.equal(results[1].isError, true);
});

test('client MCP stdio', async () => {
  const client = await new McpClient('fake', { command: process.execPath, args: [path.join(here, 'fake-mcp-server.js')] }).connect();
  const [tool] = client.asTriadeTools();
  assert.equal(tool.name, 'mcp__fake__echo');
  assert.equal(tool.kind, 'read');
  assert.equal(await tool.run({ text: 'salut' }), 'echo: salut');
  client.close();
});

test('détection des commandes de vérification', () => {
  const root = tmpProject();
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ scripts: { test: 'node --test', build: 'vite build', lint: 'eslint .' } }));
  assert.deepEqual(detectVerifyCommands(root).checks, ['npm run lint', 'npm test', 'npm run build']);
  assert.deepEqual(detectVerifyCommands(root, ['make check']).checks, ['make check']);
});

test('pipeline complet : plan → design → code → vérif → revue croisée → correction → commit', async () => {
  const root = tmpProject();
  execSync('git init -q -b main && git config user.email t@t && git config user.name t && git commit -q --allow-empty -m init', { cwd: root });

  const architect = new MockProvider({
    model: 'archi',
    script: [
      { text: 'J’explore.', calls: [{ name: 'list_files', input: {} }] },
      { text: '# Plan\n1. Créer index.html\n2. Ajouter un test' },
      // revue 1 : refus ; revue 2 : approbation
      { text: verdict(false, [{ severity: 'important', file: 'index.html', problem: 'manque lang="fr"', fix: 'ajouter lang' }]) },
      { text: verdict(true) },
    ],
  });
  const designer = new MockProvider({
    model: 'design',
    script: [
      { text: 'Je consulte l’architecte.', calls: [{ name: 'ask_architect', input: { question: 'Quelle stack ?' } }] },
      { text: '# Design\nCouleur primaire #4F46E5' },
      { text: verdict(true) },
      { text: verdict(true) },
    ],
  });
  // L'architecte répond à la consultation du designer : on insère sa réponse en 3e position du script.
  architect.script.splice(2, 0, { text: 'HTML statique, pas de framework.' });

  const coder = new MockProvider({
    model: 'code',
    script: [
      {
        text: 'J’implémente.',
        calls: [
          { name: 'write_file', input: { path: 'index.html', content: '<html><body style="color:#4F46E5">Salut</body></html>' } },
          { name: 'write_file', input: { path: 'package.json', content: '{"scripts":{"test":"node -e \\"process.exit(0)\\""}}' } },
        ],
      },
      { text: 'Implémentation terminée.' },
      { text: 'Je corrige.', calls: [{ name: 'edit_file', input: { path: 'index.html', old_string: '<html>', new_string: '<html lang="fr">' } }] },
      { text: 'Correction faite.' },
    ],
  });

  const events = [];
  const config = deepMerge(DEFAULT_CONFIG, { pipeline: { reviewRounds: 2 } });
  const triade = new Triade({
    root,
    config,
    permissions: new Permissions('auto'),
    providers: { architect, designer, coder },
    onEvent: (e) => events.push(e),
  });
  const report = await triade.run('Une page d’accueil', { commit: true });

  assert.match(fs.readFileSync(path.join(root, '.triade/plan.md'), 'utf8'), /Créer index.html/);
  assert.match(fs.readFileSync(path.join(root, '.triade/design.md'), 'utf8'), /#4F46E5/);
  assert.match(fs.readFileSync(path.join(root, 'index.html'), 'utf8'), /lang="fr"/);
  assert.equal(report.reviews.length, 2);
  assert.equal(report.reviews[1].reviews.every((r) => r.verdict.approved), true);
  assert.equal(report.verification.failures.length, 0);
  // Le coder a reçu les retours de l'architecte.
  assert.ok(coder.calls[2].messages.some((m) => m.content.some((b) => b.type === 'text' && /manque lang/.test(b.text))));
  // Le designer a bien reçu la réponse de l'architecte.
  assert.ok(events.some((e) => e.role === 'architect' && e.type === 'phase' && /consulté/.test(e.text)));
  // Commit sur une branche dédiée, sans le dossier .triade
  const branch = execSync('git rev-parse --abbrev-ref HEAD', { cwd: root, encoding: 'utf8' }).trim();
  assert.match(branch, /^triade\//);
  const files = execSync('git show --name-only --pretty=format: HEAD', { cwd: root, encoding: 'utf8' });
  assert.match(files, /index\.html/);
  assert.doesNotMatch(files, /\.triade/);
  assert.ok(fs.existsSync(path.join(root, '.triade/report.md')));
});

test('livraison refusée sans dépôt git', async () => {
  const root = tmpProject();
  await assert.rejects(deliver({ task: 't', summary: '' }, { root, env: {}, permissions: new Permissions('auto') }), /pas un dépôt Git/);
});
