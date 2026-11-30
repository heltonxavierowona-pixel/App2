// Détection automatique des commandes de vérification du projet.
import fs from 'node:fs';
import path from 'node:path';

function exists(root, f) {
  return fs.existsSync(path.join(root, f));
}

function packageManager(root) {
  if (exists(root, 'pnpm-lock.yaml')) return 'pnpm';
  if (exists(root, 'yarn.lock')) return 'yarn';
  if (exists(root, 'bun.lockb') || exists(root, 'bun.lock')) return 'bun';
  return 'npm';
}

/** @returns {{install: string|null, checks: string[]}} */
export function detectVerifyCommands(root, configured = []) {
  if (configured.length) return { install: null, checks: configured };
  const checks = [];
  let install = null;

  if (exists(root, 'package.json')) {
    let pkg = {};
    try {
      pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
    } catch {
      /* package.json invalide : le Codeur s'en chargera */
    }
    const pm = packageManager(root);
    if (!exists(root, 'node_modules') && Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).length) {
      install = pm === 'npm' ? (exists(root, 'package-lock.json') ? 'npm ci' : 'npm install') : `${pm} install`;
    }
    const scripts = pkg.scripts || {};
    const run = (s) => (pm === 'npm' ? `npm run ${s}` : `${pm} ${s}`);
    for (const s of ['typecheck', 'lint']) if (scripts[s]) checks.push(run(s));
    if (scripts.test && !/no test specified/.test(scripts.test)) checks.push(pm === 'npm' ? 'npm test' : `${pm} test`);
    if (scripts.build) checks.push(run('build'));
  }
  if (exists(root, 'pyproject.toml') || exists(root, 'pytest.ini') || exists(root, 'tests')) {
    if (exists(root, 'pyproject.toml') || exists(root, 'requirements.txt')) checks.push('python -m pytest -q');
  }
  if (exists(root, 'Cargo.toml')) checks.push('cargo test');
  if (exists(root, 'go.mod')) checks.push('go test ./...');
  return { install, checks };
}
