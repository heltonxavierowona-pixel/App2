// Définitions des outils et règles de permission. Code pur : utilisable dans un workflow.
import type { PermissionMode, ToolDef } from './types';

export type ToolKind = 'read' | 'write' | 'exec';

export const FILE_TOOLS: (ToolDef & { kind: ToolKind })[] = [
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
  },
  {
    name: 'list_files',
    kind: 'read',
    description: 'Liste les fichiers du projet (hors node_modules, .git…). Filtre glob optionnel, ex. "src/**/*.tsx".',
    parameters: { type: 'object', properties: { pattern: { type: 'string', description: 'Filtre glob' } }, required: [] },
  },
  {
    name: 'search',
    kind: 'read',
    description: 'Cherche une expression régulière dans les fichiers du projet. Renvoie fichier:ligne:texte.',
    parameters: {
      type: 'object',
      properties: { pattern: { type: 'string', description: 'Expression régulière (étendue)' }, glob: { type: 'string', description: 'Filtre de fichiers, ex. "*.css"' } },
      required: ['pattern'],
    },
  },
  {
    name: 'write_file',
    kind: 'write',
    description: 'Crée ou remplace entièrement un fichier. Pour une petite modification, préférez edit_file.',
    parameters: {
      type: 'object',
      properties: { path: { type: 'string' }, content: { type: 'string', description: 'Contenu complet du fichier' } },
      required: ['path', 'content'],
    },
  },
  {
    name: 'edit_file',
    kind: 'write',
    description: 'Remplace un passage exact dans un fichier. old_string doit apparaître une seule fois (sauf replace_all). Lisez le fichier avant.',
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
  },
  {
    name: 'run_command',
    kind: 'exec',
    description:
      "Exécute une commande shell à la racine du projet, dans une machine virtuelle isolée (installer des dépendances, lancer tests/lint/build). Évitez les commandes interactives ou qui ne se terminent pas (serveurs de dev). Ne faites ni commit ni push.",
    parameters: {
      type: 'object',
      properties: { command: { type: 'string', description: 'Commande à exécuter' }, timeout_ms: { type: 'integer', description: 'Délai maximum (défaut 300000)' } },
      required: ['command'],
    },
  },
];

export const READ_TOOLS = FILE_TOOLS.filter((t) => t.kind === 'read');
export const toolKind = (name: string): ToolKind => FILE_TOOLS.find((t) => t.name === name)?.kind ?? (name.startsWith('ask_') ? 'read' : 'exec');

const DANGEROUS = [
  /\brm\s+-[a-z]*r[a-z]*f?\s+(\/|~|\*|\.\s*$)/i,
  /\bgit\s+push\b/,
  /\bgit\s+reset\s+--hard\b/,
  /\bgit\s+clean\s+-[a-z]*f/,
  /\bcurl\b.*\|\s*(sh|bash)\b/,
  /\b(npm|pnpm|yarn)\s+publish\b/,
  /\bvercel\b.*--prod\b/,
  /\bnetlify\b.*--prod\b/,
  /\bDROP\s+(TABLE|DATABASE)\b/i,
];

export function isDangerous(name: string, input: Record<string, unknown>): boolean {
  return name === 'run_command' && DANGEROUS.some((re) => re.test(String(input.command ?? '')));
}

export function summarize(name: string, input: Record<string, unknown>): string {
  switch (name) {
    case 'read_file':
      return `lire ${input.path}`;
    case 'list_files':
      return `lister ${input.pattern || 'les fichiers du projet'}`;
    case 'search':
      return `chercher « ${input.pattern} »${input.glob ? ` dans ${input.glob}` : ''}`;
    case 'write_file':
      return `écrire ${input.path} (${String(input.content ?? '').split('\n').length} lignes)`;
    case 'edit_file':
      return `modifier ${input.path}`;
    case 'run_command':
      return `$ ${input.command}`;
    default:
      if (name.startsWith('ask_')) return `consulte ${name.slice(4)} : ${String(input.question ?? '').slice(0, 80)}`;
      return name;
  }
}

/** Faut-il demander l'accord de l'utilisateur ? */
export function needsApproval(name: string, input: Record<string, unknown>, mode: PermissionMode, always: string[]): boolean {
  const kind = toolKind(name);
  if (kind === 'read') return false;
  if (isDangerous(name, input)) return true;
  if (always.includes(name)) return false;
  if (kind === 'write') return mode === 'ask';
  return mode !== 'auto';
}

/** Validation légère des entrées d'outil (champs requis + types de premier niveau). */
export function validateInput(def: ToolDef | undefined, input: unknown): string | null {
  if (!def) return 'Outil inconnu.';
  if (!input || typeof input !== 'object' || Array.isArray(input)) return 'Entrée invalide : un objet JSON est attendu.';
  const obj = input as Record<string, unknown>;
  if ('__invalid_json' in obj) return `JSON invalide : ${JSON.stringify({ INVALID_JSON: obj.__invalid_json })}`;
  for (const key of def.parameters.required) if (obj[key] === undefined || obj[key] === null) return `Paramètre requis manquant : ${key}`;
  for (const [key, value] of Object.entries(obj)) {
    const type = def.parameters.properties[key]?.type;
    if (!type || value == null) continue;
    const ok =
      type === 'string' ? typeof value === 'string'
      : type === 'integer' ? Number.isInteger(value)
      : type === 'number' ? typeof value === 'number'
      : type === 'boolean' ? typeof value === 'boolean'
      : true;
    if (!ok) return `Type incorrect pour ${key} : ${type} attendu.`;
  }
  return null;
}
