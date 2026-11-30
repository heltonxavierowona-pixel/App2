import Link from 'next/link';
import { getUser } from '@/lib/supabase/server';
import { STATUS_LABELS } from './labels';

export const metadata = { title: 'Historique' };

export default async function HistoryPage() {
  const { supabase } = await getUser();
  const { data: runs } = await supabase
    .from('runs')
    .select('id, task, status, kind, created_at, ended_at, pr_url, projects(repo_full_name)')
    .order('created_at', { ascending: false })
    .limit(100);
  return (
    <div className="view">
      <div className="view-head">
        <div>
          <h1 className="view-title">Historique</h1>
          <p className="view-sub">Toutes vos tâches. Cliquez pour revoir le déroulé complet.</p>
        </div>
      </div>
      {runs?.length ? (
        <div className="card runs">
          {runs.map((r) => {
            const [label, cls] = STATUS_LABELS[r.status] || [r.status, ''];
            const dur = r.ended_at ? Math.round((new Date(r.ended_at).getTime() - new Date(r.created_at).getTime()) / 1000) : null;
            const repo = (r.projects as unknown as { repo_full_name: string } | null)?.repo_full_name;
            return (
              <Link key={r.id} href={`/studio?run=${r.id}`} className="run-row" style={{ textDecoration: 'none', color: 'inherit' }}>
                <span className={`pill ${cls}`}><span className="dot" />{label}</span>
                <span className="run-task" title={r.task}>{r.kind === 'ask' ? '💬 ' : ''}{r.task}</span>
                <span className="run-meta">{repo || 'nouveau projet'}{r.pr_url ? ' · PR' : ''}</span>
                <span className="run-meta">{dur != null ? `${Math.floor(dur / 60)} min ${dur % 60} s` : '…'} · {new Date(r.created_at).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}</span>
              </Link>
            );
          })}
        </div>
      ) : (
        <div className="card empty">Aucune tâche pour le moment. <Link href="/studio">Lancez-en une depuis le Studio.</Link></div>
      )}
    </div>
  );
}
