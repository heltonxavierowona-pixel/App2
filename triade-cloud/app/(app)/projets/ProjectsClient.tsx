'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { supabaseBrowser } from '@/lib/supabase/client';
import { Icon, api, timeAgo, useToast } from '@/components/ui';

type Project = { id: string; name: string; repo_full_name: string; default_branch: string; created_at: string };
type Repo = { full_name: string; private: boolean; description: string | null; pushed_at: string; default_branch: string };

export default function ProjectsClient({ projects, githubConnected }: { projects: Project[]; githubConnected: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const [repos, setRepos] = useState<Repo[] | null>(null);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  const added = new Set(projects.map((p) => p.repo_full_name));

  useEffect(() => {
    if (!githubConnected) return;
    api<Repo[]>('GET', '/api/github/repos').then(setRepos).catch((e) => setError(e.message));
  }, [githubConnected]);

  async function add(r: Repo) {
    const sb = supabaseBrowser();
    const { data: auth } = await sb.auth.getUser();
    const { data, error } = await sb
      .from('projects')
      .insert({ user_id: auth.user!.id, name: r.full_name.split('/')[1], repo_full_name: r.full_name, default_branch: r.default_branch })
      .select('id')
      .single();
    if (error) return toast(error.message, 'error');
    toast(`${r.full_name} ajouté.`);
    router.push(`/studio?projet=${data.id}`);
    router.refresh();
  }

  async function remove(p: Project) {
    if (!confirm(`Retirer ${p.repo_full_name} de Triade ? (Le dépôt GitHub n’est pas touché.)`)) return;
    const { error } = await supabaseBrowser().from('projects').delete().eq('id', p.id);
    if (error) return toast(error.message, 'error');
    router.refresh();
  }

  const list = (repos || []).filter((r) => !q || r.full_name.toLowerCase().includes(q.toLowerCase()) || (r.description || '').toLowerCase().includes(q.toLowerCase()));

  return (
    <div className="view">
      <div className="view-head">
        <div>
          <h1 className="view-title">Projets</h1>
          <p className="view-sub">Les dépôts GitHub sur lesquels travaillent vos trois cerveaux. Chaque tâche s’exécute dans une machine virtuelle isolée, puis livre une branche ou une pull request.</p>
        </div>
      </div>

      <div className="section-title">Vos projets</div>
      {projects.length ? (
        <div className="card repo-list">
          {projects.map((p) => (
            <div key={p.id} className="repo">
              <Icon name="git" />
              <div className="grow">
                <div className="repo-name">{p.repo_full_name}</div>
                <div className="repo-desc">Branche {p.default_branch} · ajouté {timeAgo(p.created_at)}</div>
              </div>
              <Link className="btn btn-sm btn-primary" href={`/studio?projet=${p.id}`}>Ouvrir dans le Studio</Link>
              <button className="btn btn-sm btn-ghost" onClick={() => remove(p)}>Retirer</button>
            </div>
          ))}
        </div>
      ) : (
        <div className="card empty">Aucun projet pour l’instant. Ajoutez un dépôt ci-dessous, ou lancez un nouveau projet depuis le Studio.</div>
      )}

      <div className="section-title">Ajouter un dépôt GitHub</div>
      {!githubConnected ? (
        <div className="card card-pad row">
          <div className="grow">
            <strong>GitHub n’est pas connecté.</strong>
            <div className="muted">Connectez votre compte pour choisir vos dépôts, pousser des branches et ouvrir des pull requests.</div>
          </div>
          <Link className="btn btn-primary" href="/connexions">Connecter GitHub</Link>
        </div>
      ) : (
        <>
          <div className="row" style={{ marginBottom: 12 }}>
            <input className="input grow" placeholder="Filtrer les dépôts…" aria-label="Filtrer les dépôts" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <div className="card">
            {error ? (
              <div className="empty">{error}</div>
            ) : !repos ? (
              <div className="empty row" style={{ justifyContent: 'center' }}><span className="spinner" />Chargement des dépôts…</div>
            ) : list.length ? (
              <div className="repo-list">
                {list.map((r) => (
                  <div key={r.full_name} className="repo">
                    <Icon name="git" />
                    <div className="grow">
                      <div className="repo-name">{r.full_name} {r.private && <span className="pill">privé</span>}</div>
                      <div className="repo-desc">{r.description || `Mis à jour ${timeAgo(r.pushed_at)}`}</div>
                    </div>
                    {added.has(r.full_name) ? <span className="pill pill-success">Ajouté</span> : <button className="btn btn-sm" onClick={() => add(r)}>Ajouter</button>}
                  </div>
                ))}
              </div>
            ) : (
              <div className="empty">Aucun dépôt.</div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
