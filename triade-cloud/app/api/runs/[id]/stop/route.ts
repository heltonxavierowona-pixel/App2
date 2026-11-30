import { NextResponse } from 'next/server';
import { getRun } from 'workflow/api';
import { Sandbox } from '@vercel/sandbox';
import { getUser } from '@/lib/supabase/server';
import { adminClient } from '@/lib/supabase/admin';

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { user } = await getUser();
  if (!user) return NextResponse.json({ error: 'Non connecté.' }, { status: 401 });
  const db = adminClient();
  const { data: run } = await db.from('runs').select('id, status, workflow_run_id').eq('id', id).eq('user_id', user.id).maybeSingle();
  if (!run) return NextResponse.json({ error: 'Exécution introuvable.' }, { status: 404 });
  if (!['queued', 'running'].includes(run.status)) return NextResponse.json({ ok: true });

  if (run.workflow_run_id) {
    try {
      await getRun(run.workflow_run_id).cancel();
    } catch (err) {
      console.error('cancel', err);
    }
  }
  await db.from('runs').update({ status: 'stopped', ended_at: new Date().toISOString() }).eq('id', id);
  await db.from('permission_requests').update({ status: 'expired' }).eq('run_id', id).eq('status', 'pending');
  await db.from('run_events').insert({ run_id: id, user_id: user.id, type: 'warning', role: 'system', payload: { text: 'Arrêtée à votre demande.' } });
  await db.from('conversations').delete().eq('run_id', id);
  try {
    const sandbox = await Sandbox.get({ name: `triade-${id}` });
    await sandbox.delete();
  } catch {
    /* pas encore créée ou déjà supprimée */
  }
  return NextResponse.json({ ok: true });
}
