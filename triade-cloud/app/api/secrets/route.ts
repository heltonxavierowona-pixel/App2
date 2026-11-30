import { NextResponse } from 'next/server';
import { getUser } from '@/lib/supabase/server';
import { adminClient } from '@/lib/supabase/admin';
import { encrypt, mask } from '@/lib/crypto';

// Fournisseurs acceptés et test de validité de chaque clé.
const CHECKS: Record<string, ((key: string) => Promise<string>) | null> = {
  github: async (k) => {
    const r = await fetch('https://api.github.com/user', { headers: { Authorization: `Bearer ${k}`, 'User-Agent': 'triade' } });
    if (!r.ok) throw new Error(`GitHub ${r.status}`);
    return `connecté en tant que ${(await r.json()).login}`;
  },
  anthropic: async (k) => {
    const r = await fetch('https://api.anthropic.com/v1/models', { headers: { 'x-api-key': k, 'anthropic-version': '2023-06-01' } });
    if (!r.ok) throw new Error(`Anthropic ${r.status}`);
    return 'clé valide';
  },
  openai: async (k) => {
    const r = await fetch('https://api.openai.com/v1/models', { headers: { Authorization: `Bearer ${k}` } });
    if (!r.ok) throw new Error(`OpenAI ${r.status}`);
    return 'clé valide';
  },
  google: async (k) => {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(k)}`);
    if (!r.ok) throw new Error(`Google ${r.status}`);
    return 'clé valide';
  },
  openrouter: null,
  mistral: null,
  deepseek: null,
  groq: null,
  xai: null,
};

export async function POST(request: Request) {
  const { user } = await getUser();
  if (!user) return NextResponse.json({ error: 'Non connecté.' }, { status: 401 });
  const { provider, value } = await request.json().catch(() => ({}));
  if (!(provider in CHECKS)) return NextResponse.json({ error: 'Fournisseur inconnu.' }, { status: 400 });
  const key = String(value || '').trim();
  if (key.length < 8 || key.length > 500) return NextResponse.json({ error: 'Clé invalide.' }, { status: 400 });
  let info = 'enregistrée';
  const check = CHECKS[provider];
  if (check) {
    try {
      info = await check(key);
    } catch (err) {
      return NextResponse.json({ error: `Clé refusée (${(err as Error).message}).` }, { status: 400 });
    }
  }
  const { error } = await adminClient()
    .from('user_secrets')
    .upsert({ user_id: user.id, provider, ciphertext: encrypt(key), masked: mask(key), updated_at: new Date().toISOString() });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true, info, masked: mask(key) });
}

export async function DELETE(request: Request) {
  const { user } = await getUser();
  if (!user) return NextResponse.json({ error: 'Non connecté.' }, { status: 401 });
  const provider = new URL(request.url).searchParams.get('provider') || '';
  await adminClient().from('user_secrets').delete().eq('user_id', user.id).eq('provider', provider);
  return NextResponse.json({ ok: true });
}
