// Livraison Git : branche, commit, push, pull request.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runShell } from './tools/shell.js';
import { gh, detectRepo } from './connectors/github.js';

async function git(args, ctx) {
  const r = await runShell(`git ${args}`, { cwd: ctx.root, env: ctx.env });
  if (r.code !== 0) throw new Error(`git ${args.split(' ')[0]} : ${r.output.trim()}`);
  return r.output.trim();
}

export async function isGitRepo(root) {
  return (await runShell('git rev-parse --is-inside-work-tree', { cwd: root })).code === 0;
}

export async function gitDiff(root, maxChars = 60_000) {
  if (!(await isGitRepo(root))) return null;
  const diff = (await runShell('git --no-pager diff HEAD --stat && git --no-pager diff HEAD', { cwd: root })).output;
  const untracked = (await runShell('git ls-files --others --exclude-standard', { cwd: root })).output.trim();
  let out = diff;
  if (untracked) out += `\n\nNouveaux fichiers (non suivis) :\n${untracked}`;
  return out.length > maxChars ? out.slice(0, maxChars) + '\n… (diff tronqué : lisez les fichiers)' : out;
}

function slug(text) {
  return (
    text
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 40) || 'travail'
  );
}

/**
 * @param {object} o
 * @param {string} o.task       demande du client (sert au nom de branche et au message)
 * @param {string} o.summary    résumé pour le corps du commit / de la PR
 * @param {boolean} o.push
 * @param {boolean} o.pr
 * @param {string} [o.branch]
 */
export async function deliver({ task, summary, push, pr, branch }, ctx) {
  const pushTool = { name: 'git_push', kind: 'network', summarize: () => `git push ${branch || '(branche courante)'}` };
  const steps = [];
  if (!(await isGitRepo(ctx.root))) throw new Error("Ce dossier n'est pas un dépôt Git (lancez « git init »).");

  const current = await git('rev-parse --abbrev-ref HEAD', ctx);
  const target = branch || (['main', 'master', 'develop'].includes(current) ? `triade/${slug(task)}` : current);
  if (target !== current) {
    await git(`checkout -B ${JSON.stringify(target)}`, ctx);
    steps.push(`Branche ${target}`);
  }

  await git("add -A -- . ':(exclude).triade'", ctx);
  const status = await git('status --porcelain', ctx);
  if (status) {
    const title = task.split('\n')[0].slice(0, 70);
    const message = `${title}\n\n${summary.slice(0, 3000)}\n\nRéalisé avec Triade (Architecte + Designer + Codeur).`;
    const tmp = path.join(os.tmpdir(), `triade-commit-${process.pid}-${Date.now()}.txt`);
    fs.writeFileSync(tmp, message);
    try {
      await git(`commit -F ${JSON.stringify(tmp)}`, ctx);
    } finally {
      fs.rmSync(tmp, { force: true });
    }
    steps.push('Commit créé');
  } else steps.push('Rien à committer');

  if (push || pr) {
    const perm = await ctx.permissions.check(pushTool, {}, 'triade');
    if (!perm.allowed) throw new Error(perm.reason);
    await git(`push -u origin ${JSON.stringify(target)}`, ctx);
    steps.push(`Poussé sur origin/${target}`);
  }

  if (pr) {
    const repo = detectRepo(ctx.root);
    if (!repo) throw new Error('Remote GitHub « origin » introuvable.');
    const info = await gh('GET', `/repos/${repo.owner}/${repo.repo}`);
    const existing = await gh('GET', `/repos/${repo.owner}/${repo.repo}/pulls?head=${repo.owner}:${encodeURIComponent(target)}&state=open`);
    if (existing.length) steps.push(`PR existante mise à jour : ${existing[0].html_url}`);
    else {
      const created = await gh('POST', `/repos/${repo.owner}/${repo.repo}/pulls`, {
        title: task.split('\n')[0].slice(0, 100),
        head: target,
        base: info.default_branch,
        body: `${summary}\n\n---\n_Réalisé avec Triade : Architecte, Designer et Codeur._`,
      });
      steps.push(`PR #${created.number} : ${created.html_url}`);
    }
  }
  return steps;
}
