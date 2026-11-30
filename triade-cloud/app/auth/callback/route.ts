import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { adminClient } from '@/lib/supabase/admin';
import { encrypt, mask } from '@/lib/crypto';

// Retour de connexion (GitHub OAuth ou lien e-mail).
export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get('code');
  const next = url.searchParams.get('next');
  const safeNext = next && next.startsWith('/') && !next.startsWith('//') ? next : '/studio';
  if (!code) return NextResponse.redirect(new URL('/login?error=lien', url.origin));

  const supabase = await createClient();
  const { data, error } = await supabase.auth.exchangeCodeForSession(code);
  if (error || !data.session) return NextResponse.redirect(new URL(`/login?error=${encodeURIComponent(error?.message || 'session')}`, url.origin));

  // Connexion via GitHub : on garde le jeton (chiffré) pour cloner, pousser et ouvrir des PR.
  // (connexion GitHub, ou liaison de GitHub à un compte créé par e-mail)
  const token = data.session.provider_token;
  const hasGithub = data.user.identities?.some((i) => i.provider === 'github') || data.user.app_metadata?.provider === 'github';
  if (token && hasGithub) {
    await adminClient()
      .from('user_secrets')
      .upsert({ user_id: data.user.id, provider: 'github', ciphertext: encrypt(token), masked: mask(token), updated_at: new Date().toISOString() });
  }
  return NextResponse.redirect(new URL(safeNext, url.origin));
}
