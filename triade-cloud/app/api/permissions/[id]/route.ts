import { NextResponse } from 'next/server';
import { getUser } from '@/lib/supabase/server';
import { adminClient } from '@/lib/supabase/admin';
import { permissionHook, permissionToken } from '@/workflows/hooks';

const STATUS = { y: 'allowed', a: 'always', n: 'denied' } as const;

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { user } = await getUser();
  if (!user) return NextResponse.json({ error: 'Non connecté.' }, { status: 401 });
  const body = await request.json().catch(() => ({}));
  const answer = (['y', 'a', 'n'] as const).find((a) => a === body.answer) ?? 'n';

  const db = adminClient();
  // Mise à jour conditionnelle : une seule réponse possible, uniquement par le propriétaire.
  const { data } = await db
    .from('permission_requests')
    .update({ status: STATUS[answer], answered_at: new Date().toISOString() })
    .eq('id', id)
    .eq('user_id', user.id)
    .eq('status', 'pending')
    .select('id, run_id, dangerous')
    .maybeSingle();
  if (!data) return NextResponse.json({ error: 'Demande expirée ou déjà traitée.' }, { status: 404 });

  try {
    await permissionHook.resume(permissionToken(id), { answer: answer === 'a' && data.dangerous ? 'y' : answer });
  } catch (err) {
    return NextResponse.json({ error: `La tâche n'attend plus cette réponse : ${(err as Error).message}` }, { status: 410 });
  }
  return NextResponse.json({ ok: true });
}
