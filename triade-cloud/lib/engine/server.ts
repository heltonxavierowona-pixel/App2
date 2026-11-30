// Aides côté serveur pour les étapes du workflow : événements, clés, sandbox.
import 'server-only';
import { Sandbox } from '@vercel/sandbox';
import { adminClient } from '@/lib/supabase/admin';
import { decrypt } from '@/lib/crypto';
import { secretNameFor } from './providers';

export const SANDBOX_ROOT = '/vercel/sandbox';
const PLATFORM_KEYS: Record<string, string | undefined> = {
  anthropic: process.env.PLATFORM_ANTHROPIC_API_KEY,
  openai: process.env.PLATFORM_OPENAI_API_KEY,
  google: process.env.PLATFORM_GEMINI_API_KEY,
};

export async function emit(runId: string, userId: string, type: string, role: string | null, payload: Record<string, unknown> = {}) {
  const { error } = await adminClient().from('run_events').insert({ run_id: runId, user_id: userId, type, role, payload });
  if (error) console.error('emit', error.message);
}

/** Lit un secret de l'utilisateur (clé API, jeton GitHub), déchiffré. */
export async function getUserSecret(userId: string, name: string): Promise<string | null> {
  const { data } = await adminClient().from('user_secrets').select('ciphertext').eq('user_id', userId).eq('provider', name).maybeSingle();
  return data ? decrypt(data.ciphertext) : null;
}

export function platformKeyFor(provider: string): string | undefined {
  return PLATFORM_KEYS[secretNameFor(provider)];
}

/** Clé à utiliser pour un cerveau : celle de l'utilisateur, ou celle de la plateforme si l'exécution est facturée en crédits. */
export async function resolveApiKey(userId: string, provider: string, source: 'user' | 'platform'): Promise<string> {
  if (source === 'platform') {
    const k = platformKeyFor(provider);
    if (!k) throw new Error(`Aucune clé plateforme configurée pour ${provider}.`);
    return k;
  }
  const k = await getUserSecret(userId, secretNameFor(provider));
  if (!k) throw new Error(`Clé ${provider} absente : ajoutez-la dans Connexions.`);
  return k;
}

export const sandboxName = (runId: string) => `triade-${runId}`;

export async function getSandbox(runId: string): Promise<Sandbox> {
  return Sandbox.get({ name: sandboxName(runId) });
}

/** Exécute une commande dans la sandbox et renvoie code + sortie (tronquée). */
export async function sh(sandbox: Sandbox, command: string, opts: { timeoutMs?: number; env?: Record<string, string> } = {}) {
  const res = await sandbox.runCommand({
    cmd: 'bash',
    args: ['-lc', command],
    cwd: SANDBOX_ROOT,
    env: { CI: '1', FORCE_COLOR: '0', ...(opts.env || {}) },
    timeoutMs: opts.timeoutMs ?? 300_000,
  });
  let output = await res.output('both');
  const MAX = 30_000;
  if (output.length > MAX) output = `${output.slice(0, MAX / 2)}\n… (${output.length - MAX} caractères coupés) …\n${output.slice(-MAX / 2)}`;
  return { code: res.exitCode, output };
}

/** Chemin confiné au dépôt cloné. */
export function safePath(p: unknown): string {
  if (typeof p !== 'string' || !p) throw new Error('Chemin manquant');
  const parts: string[] = [];
  for (const seg of p.replace(/\\/g, '/').split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') {
      if (!parts.length) throw new Error(`Accès refusé hors du projet : ${p}`);
      parts.pop();
    } else parts.push(seg);
  }
  if (p.startsWith('/') && !p.startsWith(SANDBOX_ROOT + '/')) throw new Error(`Accès refusé hors du projet : ${p}`);
  const rel = p.startsWith(SANDBOX_ROOT + '/') ? parts.slice(2).join('/') : parts.join('/');
  if (!rel) throw new Error('Chemin invalide');
  return rel;
}

export const shellQuote = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;
