// Outils fichiers : lire, lister, chercher, écrire, modifier.
// Tous les chemins sont confinés à la racine du projet.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const IGNORED = new Set(['node_modules', '.git', 'dist', 'build', '.next', '.triade', 'coverage', '__pycache__', '.venv']);
const MAX_READ = 60_000;

export function resolveInRoot(root, p) {
  if (typeof p !== 'string' || !p) throw new Error('Chemin manquant');
  const realRoot = fs.realpathSync(root);
  const abs = path.resolve(realRoot, p);
  // Résout les liens symboliques du parent existant le plus proche.
  let probe = abs;
  while (!fs.existsSync(probe) && probe !== path.dirname(probe)) probe = path.dirname(probe);
  const realProbe = fs.realpathSync(probe);
  const finalPath = path.join(realProbe, path.relative(probe, abs));
  const rel = path.relative(realRoot, finalPath);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error(`Accès refusé hors du projet : ${p}`);
  }
  return finalPath;
}

function walk(dir, root, out, limit) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  entries.sort((a, b) => a.name.localeCompare(b.name));
  for (const e of entries) {
    if (out.length >= limit) return;
    if (IGNORED.has(e.name)) continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walk(full, root, out, limit);
    else out.push(path.relative(root, full));
  }
}

function globToRegex(glob) {
  const re = glob
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*\*\/?/g, '\u0000')
    .replace(/\*/g, '[^/]*')
    .replace(/\?/g, '[^/]')
    .replace(/\u0000/g, '(?:.*/)?');
  return new RegExp(`(^|/)${re}$`);
}

export const fileTools = [
  {
    name: 'read_file',
    kind: 'read',
    description: 'Lit un fichier texte du projet. Renvoie le contenu avec numéros de ligne.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Chemin relatif à la racine du projet' },
        offset: { type: 'integer', description: 'Première ligne (1 = début)' },
        limit: { type: 'integer', description: 'Nombre de lignes maximum' },
      },
      required: ['path'],
    },
    summarize: (i) => `lire ${i.path}`,
    run({ path: p, offset = 1, limit = 2000 }, ctx) {
      const abs = resolveInRoot(ctx.root, p);
      const lines = fs.readFileSync(abs, 'utf8').split('\n');
      const start = Math.max(1, offset);
      const slice = lines.slice(start - 1, start - 1 + limit);
      let out = slice.map((l, i) => `${String(start + i).padStart(5)}\t${l}`).join('\n');
      if (out.length > MAX_READ) out = out.slice(0, MAX_READ) + '\n… (tronqué, utilisez offset/limit)';
      return out || '(fichier vide)';
    },
  },
  {
    name: 'list_files',
    kind: 'read',
    description: 'Liste récursivement les fichiers du projet (ignore node_modules, .git, dist…). Filtre glob optionnel, ex. "src/**/*.tsx".',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Dossier de départ (défaut : racine)' },
        pattern: { type: 'string', description: 'Filtre glob' },
      },
      required: [],
    },
    summarize: (i) => `lister ${i.pattern || i.path || 'les fichiers du projet'}`,
    run({ path: p = '.', pattern }, ctx) {
      const abs = resolveInRoot(ctx.root, p);
      const files = [];
      walk(abs, fs.realpathSync(ctx.root), files, 2000);
      const re = pattern ? globToRegex(pattern) : null;
      const list = re ? files.filter((f) => re.test(f)) : files;
      if (!list.length) return '(aucun fichier)';
      return list.slice(0, 500).join('\n') + (list.length > 500 ? `\n… ${list.length - 500} de plus` : '');
    },
  },
  {
    name: 'search',
    kind: 'read',
    description: 'Cherche une expression régulière dans les fichiers du projet. Renvoie fichier:ligne:texte.',
    parameters: {
      type: 'object',
      properties: {
        pattern: { type: 'string', description: 'Expression régulière' },
        path: { type: 'string', description: 'Dossier ou fichier (défaut : racine)' },
        glob: { type: 'string', description: 'Filtre de fichiers, ex. "*.css"' },
      },
      required: ['pattern'],
    },
    summarize: (i) => `chercher « ${i.pattern} »${i.glob ? ` dans ${i.glob}` : ''}`,
    run({ pattern, path: p = '.', glob }, ctx) {
      const abs = resolveInRoot(ctx.root, p);
      const realRootDir = fs.realpathSync(ctx.root);
      const rg = spawnSync(
        'rg',
        ['-n', '--no-heading', '--max-count', '50', ...(glob ? ['-g', glob] : []), '-e', pattern, '--', path.relative(realRootDir, abs) || '.'],
        { cwd: realRootDir, encoding: 'utf8', maxBuffer: 10 * 1024 * 1024 },
      );
      if (!rg.error) {
        if (rg.status === 2) throw new Error(rg.stderr.trim() || 'Erreur de recherche');
        return (rg.stdout || '').trim().split('\n').slice(0, 300).join('\n') || '(aucun résultat)';
      }
      // Repli JavaScript si ripgrep n'est pas installé.
      const re = new RegExp(pattern);
      const gre = glob ? globToRegex(glob) : null;
      const files = [];
      const realRoot = fs.realpathSync(ctx.root);
      if (fs.statSync(abs).isFile()) files.push(path.relative(realRoot, abs));
      else walk(abs, realRoot, files, 5000);
      const hits = [];
      for (const f of files) {
        if (gre && !gre.test(f)) continue;
        let text;
        try {
          text = fs.readFileSync(path.join(realRoot, f), 'utf8');
        } catch {
          continue;
        }
        if (text.includes('\u0000')) continue;
        text.split('\n').forEach((line, i) => {
          if (hits.length < 300 && re.test(line)) hits.push(`${f}:${i + 1}:${line.slice(0, 300)}`);
        });
      }
      return hits.join('\n') || '(aucun résultat)';
    },
  },
  {
    name: 'write_file',
    kind: 'write',
    description: 'Crée ou remplace entièrement un fichier. Pour une petite modification, préférez edit_file.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Chemin relatif à la racine du projet' },
        content: { type: 'string', description: 'Contenu complet du fichier' },
      },
      required: ['path', 'content'],
    },
    summarize: (i) => `écrire ${i.path} (${(i.content || '').split('\n').length} lignes)`,
    run({ path: p, content }, ctx) {
      const abs = resolveInRoot(ctx.root, p);
      const existed = fs.existsSync(abs);
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, content);
      ctx.changedFiles?.add(path.relative(fs.realpathSync(ctx.root), abs));
      return `${existed ? 'Remplacé' : 'Créé'} : ${p}`;
    },
  },
  {
    name: 'edit_file',
    kind: 'write',
    description:
      'Remplace un passage exact dans un fichier. old_string doit apparaître une seule fois (sauf replace_all). Lisez le fichier avant.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string' },
        old_string: { type: 'string', description: 'Texte exact à remplacer' },
        new_string: { type: 'string', description: 'Nouveau texte' },
        replace_all: { type: 'boolean', description: 'Remplacer toutes les occurrences' },
      },
      required: ['path', 'old_string', 'new_string'],
    },
    summarize: (i) => `modifier ${i.path}`,
    run({ path: p, old_string, new_string, replace_all = false }, ctx) {
      const abs = resolveInRoot(ctx.root, p);
      const text = fs.readFileSync(abs, 'utf8');
      const count = text.split(old_string).length - 1;
      if (count === 0) throw new Error('old_string introuvable : relisez le fichier et copiez le texte exact.');
      if (count > 1 && !replace_all)
        throw new Error(`old_string apparaît ${count} fois : ajoutez du contexte ou utilisez replace_all.`);
      const next = replace_all ? text.split(old_string).join(new_string) : text.replace(old_string, () => new_string);
      fs.writeFileSync(abs, next);
      ctx.changedFiles?.add(path.relative(fs.realpathSync(ctx.root), abs));
      return `Modifié : ${p} (${replace_all ? count : 1} remplacement(s))`;
    },
  },
];
