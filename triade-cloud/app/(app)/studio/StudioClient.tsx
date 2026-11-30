'use client';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { supabaseBrowser } from '@/lib/supabase/client';
import { markdown } from '@/components/markdown';
import { Icon, api, roleMeta, roleVars, useToast, STATUS } from '@/components/ui';
import { applyEvent, displayText, initialTimeline, type Item, type RunEvent, type TimelineState } from './timeline';

type Brain = { provider: string; model: string };
type Profile = { brains: Record<string, Brain>; pipeline: { reviewRounds?: number }; permission_mode: string; plan: string; credits_cents: number };
type Project = { id: string; name: string; repo_full_name: string; default_branch: string };
type Run = { id: string; task: string; status: string; kind: string; mode: string };
type Perm = { id: string; run_id: string; role: string | null; summary: string; dangerous: boolean };

const STEPS = [
  { id: 'plan', label: 'Plan', color: 'var(--architect)' },
  { id: 'design', label: 'Design', color: 'var(--designer)' },
  { id: 'code', label: 'Code', color: 'var(--coder)' },
  { id: 'verify', label: 'Tests', color: 'var(--system)' },
  { id: 'review', label: 'Revue', color: 'var(--architect)' },
  { id: 'deliver', label: 'Livraison', color: 'var(--system)' },
];
const MODES: [string, string][] = [['ask', 'Demander'], ['auto-edit', 'Auto-édition'], ['auto', 'Automatique']];
const EXAMPLES = [
  'Crée une landing page pour un studio de yoga avec réservation de cours',
  'Ajoute un mode sombre et rends le tableau de bord responsive',
  'Construis une API REST de gestion de tâches avec authentification et tests',
  'Refonds la page de connexion : plus moderne, accessible, avec validation',
];
const fmt = (n: number) => new Intl.NumberFormat('fr-FR', { notation: n > 99999 ? 'compact' : 'standard' }).format(n || 0);

function usePref<T>(key: string, initial: T) {
  const [value, setValue] = useState<T>(initial);
  useEffect(() => {
    try {
      const v = localStorage.getItem(`triade:${key}`);
      if (v != null) setValue(JSON.parse(v));
    } catch {
      /* stockage indisponible */
    }
  }, [key]);
  const set = useCallback(
    (v: T) => {
      setValue(v);
      try {
        localStorage.setItem(`triade:${key}`, JSON.stringify(v));
      } catch {
        /* stockage indisponible */
      }
    },
    [key],
  );
  return [value, set] as const;
}

export default function StudioClient(props: { userId: string; profile: Profile; projects: Project[]; initialRunId: string | null; initialProjectId: string | null; secrets: string[] }) {
  const { profile, projects, userId } = props;
  const router = useRouter();
  const toast = useToast();
  const sb = supabaseBrowser();

  const [runId, setRunId] = useState<string | null>(props.initialRunId);
  const [run, setRun] = useState<Run | null>(null);
  const [tl, setTl] = useState<TimelineState>(initialTimeline);
  const [perms, setPerms] = useState<Perm[]>([]);
  const [task, setTask] = useState('');
  const [busy, setBusy] = useState(false);
  const [docTab, setDocTab] = usePref<'plan' | 'design' | 'report' | 'diff'>('docTab', 'plan');
  const [prefs, setPrefs] = usePref('composer', {
    projectId: props.initialProjectId || projects[0]?.id || '',
    target: 'team',
    mode: profile.permission_mode || 'ask',
    delivery: 'pr',
    rounds: profile.pipeline?.reviewRounds ?? 2,
    design: true,
    planOnly: false,
  });
  const p = { ...prefs, projectId: props.initialProjectId || prefs.projectId };
  const setPref = (patch: Partial<typeof prefs>) => setPrefs({ ...p, ...patch });
  const running = run?.status === 'running' || run?.status === 'queued';

  // ---------------------------------------------------------------- exécution affichée
  useEffect(() => {
    setTl(initialTimeline());
    setRun(null);
    if (!runId) return;
    let cancelled = false;
    const channel = sb
      .channel(`run-${runId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'run_events', filter: `run_id=eq.${runId}` }, (msg: { new: unknown }) => {
        if (!cancelled) setTl((s) => applyEvent(s, msg.new as RunEvent));
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'runs', filter: `id=eq.${runId}` }, (msg: { new: unknown }) => {
        if (!cancelled) setRun(msg.new as Run);
      })
      .subscribe();
    (async () => {
      const [{ data: r }, { data: events }] = await Promise.all([
        sb.from('runs').select('id, task, status, kind, mode').eq('id', runId).maybeSingle(),
        sb.from('run_events').select('id, type, role, payload').eq('run_id', runId).order('id').limit(10000),
      ]);
      if (cancelled) return;
      if (r) setRun(r as Run);
      if (events) setTl((s) => (events as RunEvent[]).reduce(applyEvent, s));
    })();
    return () => {
      cancelled = true;
      sb.removeChannel(channel);
    };
  }, [runId, sb]);

  // ---------------------------------------------------------------- autorisations en attente
  useEffect(() => {
    const load = async () => {
      const { data } = await sb.from('permission_requests').select('id, run_id, role, summary, dangerous').eq('status', 'pending').order('created_at');
      setPerms((data as Perm[]) || []);
    };
    load();
    const channel = sb
      .channel(`perms-${userId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'permission_requests', filter: `user_id=eq.${userId}` }, load)
      .subscribe();
    return () => {
      sb.removeChannel(channel);
    };
  }, [sb, userId]);

  // Défilement automatique quand on est en bas du fil.
  const bodyRef = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  useEffect(() => {
    const b = bodyRef.current;
    if (b && stick.current) b.scrollTop = b.scrollHeight;
  }, [tl.items]);

  // ---------------------------------------------------------------- actions
  async function launch() {
    if (running) return stop();
    const text = task.trim();
    if (!text) return toast('Décrivez d’abord votre demande.', 'error');
    setBusy(true);
    try {
      const { id } = await api<{ id: string }>('POST', '/api/runs', {
        task: text,
        projectId: p.projectId || null,
        kind: p.target === 'team' ? 'build' : 'ask',
        askRole: p.target === 'team' ? undefined : p.target,
        mode: p.mode,
        delivery: p.projectId ? p.delivery : 'none',
        reviewRounds: Number(p.rounds),
        skipDesign: !p.design,
        planOnly: p.planOnly,
      });
      setTask('');
      setRunId(id);
      router.replace(`/studio?run=${id}`, { scroll: false });
    } catch (err) {
      const e = err as Error & { code?: string };
      toast(e.message, 'error');
      if (e.code === 'missing_key') setTimeout(() => router.push('/connexions'), 900);
    } finally {
      setBusy(false);
    }
  }

  async function stop() {
    if (!runId) return;
    try {
      await api('POST', `/api/runs/${runId}/stop`);
      toast('Tâche arrêtée.');
    } catch (err) {
      toast((err as Error).message, 'error');
    }
  }

  async function answer(perm: Perm, a: 'y' | 'a' | 'n') {
    setPerms((list) => list.filter((x) => x.id !== perm.id));
    try {
      await api('POST', `/api/permissions/${perm.id}`, { answer: a });
    } catch (err) {
      toast((err as Error).message, 'error');
    }
  }

  const project = projects.find((x) => x.id === p.projectId);
  const pendingKeys = useMemo(() => {
    const need = new Set(Object.values(profile.brains).map((b) => (b.provider === 'gemini' ? 'google' : b.provider)));
    return [...need].filter((n) => !props.secrets.includes(n));
  }, [profile.brains, props.secrets]);

  return (
    <div className="view">
      {pendingKeys.length > 0 && profile.plan === 'byok' && (
        <div className="notice warning" style={{ margin: '0 0 16px', display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
          <span>Clés manquantes pour vos cerveaux : {pendingKeys.join(', ')}.</span>
          <Link href="/connexions">Ajouter mes clés →</Link>
        </div>
      )}
      <div className="studio">
        <div className="studio-main">
          <form className="card composer" onSubmit={(e) => { e.preventDefault(); launch(); }}>
            <textarea
              rows={3}
              value={task}
              onChange={(e) => {
                setTask(e.target.value);
                e.target.style.height = 'auto';
                e.target.style.height = Math.min(e.target.scrollHeight, 320) + 'px';
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                  e.preventDefault();
                  launch();
                }
              }}
              placeholder="Décrivez ce que vous voulez construire… Plus vous donnez de contexte (public, style, contraintes), meilleur sera le résultat."
              aria-label="Demande"
            />
            <div className="composer-bar">
              <div className="composer-opts">
                <Opt icon="folder" label="Projet">
                  <select value={p.projectId} onChange={(e) => setPref({ projectId: e.target.value })}>
                    <option value="">Nouveau projet (sans dépôt)</option>
                    {projects.map((x) => <option key={x.id} value={x.id}>{x.repo_full_name}</option>)}
                  </select>
                </Opt>
                <Opt icon="users" label="Destinataire">
                  <select value={p.target} onChange={(e) => setPref({ target: e.target.value })}>
                    <option value="team">Toute la Triade</option>
                    <option value="architect">Architecte seul</option>
                    <option value="designer">Designer seul</option>
                    <option value="coder">Codeur seul</option>
                  </select>
                </Opt>
                <Opt icon="shield" label="Permissions">
                  <select value={p.mode} onChange={(e) => setPref({ mode: e.target.value })}>
                    {MODES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </select>
                </Opt>
                {p.projectId && (
                  <Opt icon="git" label="Livraison">
                    <select value={p.delivery} onChange={(e) => setPref({ delivery: e.target.value })}>
                      <option value="none">Sans livraison</option>
                      <option value="branch">Branche GitHub</option>
                      <option value="pr">Pull request</option>
                    </select>
                  </Opt>
                )}
                <Opt icon="refresh" label="Tours de revue">
                  <select value={p.rounds} onChange={(e) => setPref({ rounds: Number(e.target.value) })}>
                    {[0, 1, 2, 3].map((n) => <option key={n} value={n}>{n === 0 ? 'Sans revue' : `${n} tour${n > 1 ? 's' : ''} de revue`}</option>)}
                  </select>
                </Opt>
                <label className="opt toggle"><input type="checkbox" checked={p.design} onChange={(e) => setPref({ design: e.target.checked })} />Designer</label>
                <label className="opt toggle"><input type="checkbox" checked={p.planOnly} onChange={(e) => setPref({ planOnly: e.target.checked })} />Plan seul</label>
              </div>
              <span className="kbd">Ctrl ↵</span>
              <button id="runBtn" className={`btn btn-lg ${running ? 'btn-outline-danger' : 'btn-primary'}`} type="submit" disabled={busy}>
                {busy ? <span className="spinner" /> : <Icon name={running ? 'stop' : 'play'} />}
                {running ? 'Arrêter' : 'Lancer'}
              </button>
            </div>
          </form>

          <div className="stepper" role="list" aria-label="Étapes">
            {STEPS.map((s, i) => {
              const active = tl.step === s.id;
              const done = tl.visited.includes(s.id) && !active;
              return (
                <div key={s.id} role="listitem" aria-current={active ? 'step' : undefined} className={`step${active ? ' active' : ''}${done ? ' done' : ''}`} style={{ '--step-color': s.color } as React.CSSProperties}>
                  <span className="step-num">{i + 1}</span>
                  <span className="step-label">{s.label}</span>
                </div>
              );
            })}
          </div>

          <div className="brains">
            {(['architect', 'designer', 'coder'] as const).map((r) => {
              const b = profile.brains[r];
              const st = tl.brains[r];
              return (
                <div key={r} className={`brain${st.active && running ? ' is-active' : ''}`} data-role={r}>
                  <div className="brain-head">
                    <div className="brain-icon"><Icon name={r} /></div>
                    <div style={{ minWidth: 0 }}>
                      <div className="brain-name">{roleMeta(r).label}</div>
                      <div className="brain-model" title={`${b.provider}/${b.model}`}>{b.provider} · {b.model}</div>
                    </div>
                  </div>
                  <div className="brain-status"><span className="status-dot" /><span>{st.status}</span></div>
                  <div className="brain-tokens">{st.usage && (st.usage.input || st.usage.output) ? `${fmt(st.usage.input)} tokens lus · ${fmt(st.usage.output)} écrits` : ''}</div>
                </div>
              );
            })}
          </div>

          <section className="card timeline" aria-label="Activité des cerveaux">
            <div className="tl-head">
              <div className="tl-title">
                {run ? (
                  <>
                    <span className={`pill ${STATUS[run.status]?.[1] || ''}`}>
                      {running ? <span className="spinner" style={{ width: 9, height: 9, borderWidth: 1.5 }} /> : <span className="dot" />}
                      {STATUS[run.status]?.[0] || run.status}
                    </span>
                    <span style={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={run.task}>{run.task}</span>
                  </>
                ) : 'Activité'}
              </div>
              <div className="row" id="runActions">
                {run && !running && (
                  <button className="btn btn-sm btn-ghost" onClick={() => { setRunId(null); router.replace('/studio', { scroll: false }); }}>Nouvelle page</button>
                )}
              </div>
            </div>
            <div
              className="tl-body"
              ref={bodyRef}
              aria-live="polite"
              onScroll={(e) => {
                const b = e.currentTarget;
                stick.current = b.scrollHeight - b.scrollTop - b.clientHeight < 120;
              }}
            >
              {!runId || (!tl.items.length && !run) ? (
                <Hero onPick={(ex) => setTask(ex)} project={project?.repo_full_name} />
              ) : (
                tl.items.map((it) => <TimelineItem key={it.key} item={it} live={running} perms={perms} onAnswer={answer} />)
              )}
              {run && running && !tl.items.length && <div className="notice info">Démarrage de l’espace de travail…</div>}
            </div>
          </section>
        </div>

        <aside className="card docs" aria-label="Documents">
          <div className="tabs" role="tablist">
            {([['plan', 'Plan', 'var(--architect)'], ['design', 'Design', 'var(--designer)'], ['report', 'Rapport', 'var(--coder)'], ['diff', 'Changements', 'var(--system)']] as const).map(([id, label, c]) => (
              <button key={id} className="tab" role="tab" aria-selected={docTab === id} style={{ '--c': c } as React.CSSProperties} onClick={() => setDocTab(id)}>
                {label}
                {id !== 'diff' && tl.artifacts[id] && docTab !== id && <span className="badge" />}
              </button>
            ))}
          </div>
          <div className="doc-body" role="tabpanel">
            <DocPanel tab={docTab} tl={tl} />
          </div>
        </aside>
      </div>

      {perms[0] && <PermissionModal perm={perms[0]} queue={perms.length - 1} onAnswer={answer} />}
    </div>
  );
}

function Opt({ icon, label, children }: { icon: string; label: string; children: React.ReactNode }) {
  return (
    <label className="opt" title={label}>
      <Icon name={icon} />
      <span className="sr-only">{label}</span>
      {children}
    </label>
  );
}

function Hero({ onPick, project }: { onPick: (t: string) => void; project?: string }) {
  return (
    <div className="hero">
      <svg className="tri" viewBox="0 0 120 104" aria-hidden="true">
        <path d="M60 12 108 92H12Z" fill="none" stroke="var(--border-strong)" strokeWidth="1.5" strokeDasharray="4 5" />
        <circle className="orbit" cx="60" cy="12" r="9" fill="var(--architect)" />
        <circle className="orbit" cx="12" cy="92" r="9" fill="var(--designer)" />
        <circle className="orbit" cx="108" cy="92" r="9" fill="var(--coder)" />
      </svg>
      <h2>Trois cerveaux, un seul projet</h2>
      <p>
        {project ? <>Ils vont travailler sur <strong>{project}</strong>. </> : null}
        L’Architecte planifie, le Designer conçoit l’expérience, le Codeur construit. Puis ils se relisent mutuellement jusqu’à ce que le résultat soit à la hauteur.
      </p>
      <div className="examples">
        {EXAMPLES.map((ex) => <button key={ex} className="example" type="button" onClick={() => onPick(ex)}>{ex}</button>)}
      </div>
    </div>
  );
}

const Msg = memo(function Msg({ role, text, open }: { role: string; text: string; open: boolean }) {
  const shown = displayText(text);
  const html = useMemo(() => markdown(shown), [shown]);
  if (!shown) return null;
  const m = roleMeta(role);
  return (
    <div className="msg" style={roleVars(role)}>
      <div className="avatar"><Icon name={m.icon} /></div>
      <div className="msg-body">
        <div className="msg-who">{m.label}</div>
        <div className={`bubble md${open ? ' streaming' : ''}`} dangerouslySetInnerHTML={{ __html: html }} />
      </div>
    </div>
  );
});

function ToolRow({ item, live }: { item: Extract<Item, { k: 'tool' }>; live: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button type="button" className={`tool${item.isError ? ' error' : ''}`} style={roleVars(item.role)} aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name="tool" />
        <span className="tool-text" title={item.summary}>{item.summary}</span>
        <span>{item.done ? <Icon name={item.isError ? 'alert' : 'check'} /> : live ? <span className="spinner" /> : null}</span>
      </button>
      {(open || item.isError) && item.content ? <div className="tool-out">{item.content}</div> : null}
    </div>
  );
}

function TimelineItem({ item, live, perms, onAnswer }: { item: Item; live: boolean; perms: Perm[]; onAnswer: (p: Perm, a: 'y' | 'a' | 'n') => void }) {
  switch (item.k) {
    case 'phase':
      return (
        <div className="tl-phase" style={roleVars(item.role)}>
          <span className="who">{roleMeta(item.role).label}</span><span>·</span><span>{item.text}</span>
        </div>
      );
    case 'msg':
      return <Msg role={item.role} text={item.text} open={item.open && live} />;
    case 'tool':
      return <ToolRow item={item} live={live} />;
    case 'verdict': {
      const v = item.verdict || { approved: false, issues: [] };
      return (
        <div className={`verdict ${v.approved ? 'ok' : 'ko'}`}>
          <div className="verdict-title"><Icon name={v.approved ? 'check' : 'alert'} />{roleMeta(item.role).label} — {v.approved ? 'approuve le travail' : `${v.issues.length} point(s) à corriger`}</div>
          {v.issues.length > 0 && (
            <ul>
              {v.issues.slice(0, 12).map((i, n) => (
                <li key={n}>
                  <span className={`sev ${i.severity || ''}`}>{i.severity || '?'}</span>
                  {i.file && <code>{i.file}</code>} {i.problem}
                  {i.fix && <span className="muted"> → {i.fix}</span>}
                </li>
              ))}
            </ul>
          )}
        </div>
      );
    }
    case 'notice':
      return <div className={`notice ${item.level}`}>{item.text}</div>;
    case 'perm': {
      const pending = perms.find((x) => x.id === item.permId);
      return (
        <div className="notice permission">
          <span><Icon name="lock" /> {roleMeta(item.role).label} demande : <code>{item.summary}</code></span>
          {pending ? (
            <span className="row">
              <button className="btn btn-sm btn-ghost" onClick={() => onAnswer(pending, 'n')}>Refuser</button>
              <button className="btn btn-sm btn-primary" onClick={() => onAnswer(pending, 'y')}>Autoriser</button>
            </span>
          ) : <span className="muted">traitée</span>}
        </div>
      );
    }
  }
}

function DocPanel({ tab, tl }: { tab: 'plan' | 'design' | 'report' | 'diff'; tl: TimelineState }) {
  if (tab === 'diff') {
    if (!tl.diff?.trim()) return <div className="empty">Les modifications du code apparaîtront ici.</div>;
    return (
      <div className="diff">
        {tl.diff.split('\n').map((line, i) => {
          const cls = /^(\+\+\+|---|diff |index )/.test(line) ? 'meta' : line.startsWith('+') ? 'add' : line.startsWith('-') ? 'del' : line.startsWith('@@') ? 'hunk' : '';
          return cls ? <span key={i} className={cls}>{line}</span> : <span key={i}>{line + '\n'}</span>;
        })}
      </div>
    );
  }
  const content = tl.artifacts[tab];
  if (!content) {
    const empty = { plan: 'L’Architecte rédigera le plan technique ici.', design: 'Le Designer rédigera la spécification de design ici.', report: 'Le rapport final apparaîtra ici.' }[tab];
    return <div className="empty">{empty}</div>;
  }
  return <div className="md" dangerouslySetInnerHTML={{ __html: markdown(content) }} />;
}

function PermissionModal({ perm, queue, onAnswer }: { perm: Perm; queue: number; onAnswer: (p: Perm, a: 'y' | 'a' | 'n') => void }) {
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    ref.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onAnswer(perm, 'n');
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [perm, onAnswer]);
  return (
    <div className="overlay" role="dialog" aria-modal="true" aria-label="Autorisation requise">
      <div className="modal" style={roleVars(perm.role)}>
        <div className="modal-strip" />
        <div className="modal-body">
          <h2><Icon name={perm.dangerous ? 'alert' : 'lock'} />{perm.dangerous ? 'Action sensible' : 'Autorisation requise'}</h2>
          <div className="who">{roleMeta(perm.role).label} souhaite :</div>
          <div className="modal-action">{perm.summary}</div>
          {perm.dangerous && <div className="modal-warn"><Icon name="alert" />Cette action est difficile à annuler ou visible à l’extérieur. Vérifiez avant d’autoriser.</div>}
        </div>
        <div className="modal-foot">
          {queue > 0 && <span className="modal-queue">+{queue} en attente</span>}
          <button className="btn btn-ghost" onClick={() => onAnswer(perm, 'n')}>Refuser</button>
          {!perm.dangerous && <button className="btn" onClick={() => onAnswer(perm, 'a')} title="Ne plus demander pour cet outil pendant cette tâche">Toujours autoriser</button>}
          <button ref={ref} className={`btn ${perm.dangerous ? 'btn-danger' : 'btn-primary'}`} onClick={() => onAnswer(perm, 'y')}>Autoriser</button>
        </div>
      </div>
    </div>
  );
}
