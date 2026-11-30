// Triade Studio — interface web (JavaScript natif, sans framework ni build).

// ============================================================ utilitaires
const $ = (sel, root = document) => root.querySelector(sel);

/** Crée un élément DOM. Les enfants texte sont toujours insérés comme texte (pas de HTML). */
function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === false || v == null) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'html') el.innerHTML = v; // réservé au HTML déjà échappé (markdown, icônes)
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, v);
  }
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

const icon = (paths, cls = '') => {
  const span = document.createElement('span');
  span.style.display = 'contents';
  span.innerHTML = `<svg viewBox="0 0 24 24" class="${cls}" aria-hidden="true">${paths}</svg>`;
  return span.firstChild;
};
const I = {
  architect: '<path d="M3 21h18M5 21V10l7-5 7 5v11M9 21v-6h6v6"/>',
  designer: '<path d="M12 3a9 9 0 1 0 0 18c1 0 1.5-.8 1.5-1.6 0-.5-.2-.9-.5-1.2-.3-.3-.5-.8-.5-1.2 0-.9.7-1.6 1.6-1.6H16a5 5 0 0 0 5-5C21 6.4 17 3 12 3Z"/><circle cx="7.5" cy="11" r="1"/><circle cx="10" cy="7" r="1"/><circle cx="15" cy="7.5" r="1"/>',
  coder: '<path d="m8 8-4 4 4 4M16 8l4 4-4 4M13.5 5l-3 14"/>',
  system: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1"/>',
  play: '<path d="M7 5v14l11-7z"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="2"/>',
  tool: '<path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L4 17l3 3 5.3-5.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.5-.5-.5-2.5z"/>',
  check: '<path d="m5 12 5 5 9-10"/>',
  alert: '<path d="M12 9v4M12 17h.01M10.3 3.9 2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"/>',
  shield: '<path d="M12 3 4 6v6c0 5 3.4 8.4 8 9 4.6-.6 8-4 8-9V6z"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  send: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  git: '<circle cx="6" cy="6" r="2.5"/><circle cx="6" cy="18" r="2.5"/><circle cx="18" cy="8" r="2.5"/><path d="M6 8.5v7M18 10.5c0 4-6 3-11 6"/>',
  layers: '<path d="m12 3 9 5-9 5-9-5zM3 13l9 5 9-5"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 7M18 14.5a6.5 6.5 0 0 1 3.5 5.5"/>',
  refresh: '<path d="M20 11a8 8 0 0 0-14.5-4.5L4 8M4 4v4h4M4 13a8 8 0 0 0 14.5 4.5L20 16M20 20v-4h-4"/>',
  folder: '<path d="M3 7h6l2 2h10v10H3z"/>',
  external: '<path d="M14 4h6v6M20 4l-9 9M18 14v6H4V6h6"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  moon: '<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z"/>',
};

const ROLE = {
  architect: { label: 'Architecte', icon: I.architect, color: 'var(--architect)', soft: 'var(--architect-soft)' },
  designer: { label: 'Designer', icon: I.designer, color: 'var(--designer)', soft: 'var(--designer-soft)' },
  coder: { label: 'Codeur', icon: I.coder, color: 'var(--coder)', soft: 'var(--coder-soft)' },
  system: { label: 'Triade', icon: I.system, color: 'var(--system)', soft: 'var(--surface-2)' },
  vérification: { label: 'Vérification', icon: I.system, color: 'var(--system)', soft: 'var(--surface-2)' },
  triade: { label: 'Triade', icon: I.system, color: 'var(--system)', soft: 'var(--surface-2)' },
};
const roleOf = (r) => ROLE[r] || ROLE.system;
const roleVars = (r) => ({ '--c': roleOf(r).color, '--soft': roleOf(r).soft });

const STEPS = [
  { id: 'plan', label: 'Plan', color: 'var(--architect)' },
  { id: 'design', label: 'Design', color: 'var(--designer)' },
  { id: 'code', label: 'Code', color: 'var(--coder)' },
  { id: 'verify', label: 'Tests', color: 'var(--system)' },
  { id: 'review', label: 'Revue', color: 'var(--architect)' },
  { id: 'deliver', label: 'Livraison', color: 'var(--system)' },
];

const MODE_LABELS = { ask: 'Demander', 'auto-edit': 'Auto-édition', auto: 'Automatique' };
const STATUS = {
  running: ['En cours', 'pill-running'],
  done: ['Terminé', 'pill-success'],
  warning: ['Vérifs en échec', 'pill-warning'],
  error: ['Erreur', 'pill-danger'],
  stopped: ['Arrêté', 'pill'],
};

const store = {
  get(k, d) {
    try {
      const v = localStorage.getItem(`triade:${k}`);
      return v == null ? d : JSON.parse(v);
    } catch {
      return d;
    }
  },
  set(k, v) {
    try {
      localStorage.setItem(`triade:${k}`, JSON.stringify(v));
    } catch {
      /* stockage indisponible */
    }
  },
};

async function api(method, url, body) {
  const res = await fetch(url, {
    method,
    headers: { 'X-Triade': '1', ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    credentials: 'same-origin',
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || `Erreur ${res.status}`), { status: res.status });
  return data;
}

function toast(message, kind = 'success') {
  const el = h('div', { class: `toast ${kind}` }, icon(kind === 'error' ? I.alert : I.check), h('div', {}, message));
  $('#toasts').append(el);
  setTimeout(() => el.remove(), kind === 'error' ? 7000 : 3500);
}

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** Markdown minimal et sûr : tout est échappé avant mise en forme. */
function markdown(src) {
  const lines = String(src || '').replace(/\r/g, '').split('\n');
  let out = '';
  let i = 0;
  const inline = (t) => {
    // Les segments `code` sont mis de côté pour ne pas être retouchés par les autres règles.
    const codes = [];
    let x = esc(t).replace(/`([^`]+)`/g, (_, c) => {
      const sw = /^#[0-9a-fA-F]{3,8}$/.test(c) ? `<span class="swatch" style="background:${c}"></span>` : '';
      codes.push(`<code>${sw}${c}</code>`);
      return `\u0000${codes.length - 1}\u0000`;
    });
    x = x
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/(^|[\s(])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>')
      .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>')
      .replace(/(^|[\s(])(#[0-9a-fA-F]{6})\b/g, '$1<span class="swatch" style="background:$2"></span>$2');
    return x.replace(/\u0000(\d+)\u0000/g, (_, n) => codes[Number(n)]);
  };
  while (i < lines.length) {
    const line = lines[i];
    if (/^```/.test(line)) {
      const buf = [];
      i++;
      while (i < lines.length && !/^```/.test(lines[i])) buf.push(lines[i++]);
      i++;
      out += `<pre><code>${esc(buf.join('\n'))}</code></pre>`;
      continue;
    }
    const hm = line.match(/^(#{1,4})\s+(.*)/);
    if (hm) {
      out += `<h${hm[1].length}>${inline(hm[2])}</h${hm[1].length}>`;
      i++;
      continue;
    }
    if (/^\s*(---|\*\*\*)\s*$/.test(line)) {
      out += '<hr>';
      i++;
      continue;
    }
    if (/^\|.*\|\s*$/.test(line) && /^\|[\s:|-]+\|\s*$/.test(lines[i + 1] || '')) {
      const cells = (l) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => inline(c.trim()));
      out += `<table><thead><tr>${cells(line).map((c) => `<th>${c}</th>`).join('')}</tr></thead><tbody>`;
      i += 2;
      while (i < lines.length && /^\|.*\|\s*$/.test(lines[i])) out += `<tr>${cells(lines[i++]).map((c) => `<td>${c}</td>`).join('')}</tr>`;
      out += '</tbody></table>';
      continue;
    }
    if (/^\s*([-*]|\d+\.)\s+/.test(line)) {
      const ordered = /^\s*\d+\./.test(line);
      out += ordered ? '<ol>' : '<ul>';
      while (i < lines.length && /^\s*([-*]|\d+\.)\s+/.test(lines[i])) {
        out += `<li>${inline(lines[i].replace(/^\s*([-*]|\d+\.)\s+/, ''))}</li>`;
        i++;
      }
      out += ordered ? '</ol>' : '</ul>';
      continue;
    }
    if (/^>\s?/.test(line)) {
      const buf = [];
      while (i < lines.length && /^>\s?/.test(lines[i])) buf.push(lines[i++].replace(/^>\s?/, ''));
      out += `<blockquote>${inline(buf.join(' '))}</blockquote>`;
      continue;
    }
    if (!line.trim()) {
      i++;
      continue;
    }
    const buf = [line];
    i++;
    while (i < lines.length && lines[i].trim() && !/^(#{1,4}\s|```|\s*([-*]|\d+\.)\s|>|\|)/.test(lines[i])) buf.push(lines[i++]);
    out += `<p>${inline(buf.join(' '))}</p>`;
  }
  return out;
}

function timeAgo(ts) {
  const s = Math.round((Date.now() - ts) / 1000);
  if (s < 60) return "à l'instant";
  if (s < 3600) return `il y a ${Math.round(s / 60)} min`;
  if (s < 86400) return `il y a ${Math.round(s / 3600)} h`;
  return new Date(ts).toLocaleDateString('fr-FR');
}
const fmt = (n) => new Intl.NumberFormat('fr-FR', { notation: n > 99999 ? 'compact' : 'standard' }).format(n || 0);

// ============================================================ état global
const S = {
  app: null,
  runs: new Map(), // id -> run complet (avec events)
  viewRunId: null, // exécution affichée dans le Studio
  permissions: [], // file d'attente des demandes d'autorisation
  docTab: store.get('docTab', 'plan'),
  repos: null,
};

async function refreshState() {
  S.app = await api('GET', '/api/state');
  S.permissions = S.app.pendingPermissions || [];
  $('#projectName').textContent = S.app.root.split(/[\\/]/).filter(Boolean).pop() || S.app.root;
  $('#projectPath').textContent = S.app.root;
  renderPermissionModal();
  return S.app;
}

async function loadRun(id) {
  if (!id) return null;
  const run = await api('GET', `/api/runs/${id}`);
  S.runs.set(id, run);
  return run;
}

// ============================================================ flux en direct
function connectStream() {
  const es = new EventSource('/api/stream');
  es.onmessage = (msg) => {
    const ev = JSON.parse(msg.data);
    handleEvent(ev);
  };
  es.onerror = () => {
    /* EventSource se reconnecte seul */
  };
}

function handleEvent(ev) {
  if (ev.type === 'run_started') {
    S.runs.set(ev.run.id, { ...ev.run, events: [] });
    S.app.activeRunId = ev.run.id;
    S.app.runs = [ev.run, ...S.app.runs.filter((r) => r.id !== ev.run.id)];
    S.viewRunId = ev.run.id;
    if (currentView() === 'studio') renderStudio();
    return;
  }
  if (ev.type === 'run_finished') {
    const run = S.runs.get(ev.run.id);
    if (run) Object.assign(run, ev.run);
    S.app.activeRunId = null;
    S.app.runs = S.app.runs.map((r) => (r.id === ev.run.id ? ev.run : r));
    S.permissions = S.permissions.filter((p) => p.runId !== ev.run.id);
    renderPermissionModal();
    if (currentView() === 'studio') {
      updateComposerState();
      updateRunHeader();
      setActiveBrain(null);
      refreshDoc();
    }
    if (currentView() === 'historique') renderHistory();
    if (ev.run.status === 'done') toast('La Triade a terminé.');
    else if (ev.run.status === 'error') toast(ev.run.error || 'Erreur', 'error');
    return;
  }
  if (ev.type === 'permission_resolved') {
    S.permissions = S.permissions.filter((p) => p.id !== ev.id);
    renderPermissionModal();
    document.querySelectorAll(`[data-perm="${ev.id}"]`).forEach((n) => n.replaceWith(h('div', { class: 'notice info' }, ev.answer === 'n' ? 'Action refusée.' : 'Action autorisée.')));
    return;
  }
  if (ev.type === 'github_connected') {
    toast(`GitHub : ${ev.info}`);
    closeModal();
    refreshState().then(() => currentView() === 'connexions' && renderConnections());
    return;
  }
  if (ev.type === 'github_error') {
    toast(`GitHub : ${ev.error}`, 'error');
    closeModal();
    return;
  }
  if (!ev.runId) return;

  // Événement d'exécution : on l'ajoute à l'historique local de l'exécution.
  let run = S.runs.get(ev.runId);
  if (!run) {
    run = { id: ev.runId, events: [], status: 'running' };
    S.runs.set(ev.runId, run);
  }
  const last = run.events[run.events.length - 1];
  if (ev.type === 'text_delta' && last?.type === 'text_delta' && last.role === ev.role) last.text += ev.text;
  else run.events.push({ ...ev });

  if (ev.type === 'permission') {
    S.permissions.push(ev);
    renderPermissionModal();
  }
  if (currentView() === 'studio' && S.viewRunId === ev.runId) applyEvent(ev, true);
}

// ============================================================ routeur
const views = { studio: renderStudio, projet: renderProject, cerveaux: renderBrains, connexions: renderConnections, historique: renderHistory };
const currentView = () => (location.hash.replace(/^#\/?/, '') || 'studio').split('/')[0];

function route() {
  const name = views[currentView()] ? currentView() : 'studio';
  document.querySelectorAll('.nav a').forEach((a) => {
    if (a.dataset.view === name) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
  views[name]();
  $('#main').focus({ preventScroll: true });
}

function mount(...nodes) {
  const view = $('#view');
  view.replaceChildren(h('div', { class: 'view' }, ...nodes));
}

function viewHead(title, sub, ...actions) {
  return h('div', { class: 'view-head' }, h('div', {}, h('h1', { class: 'view-title' }, title), sub && h('p', { class: 'view-sub' }, sub)), actions.length ? h('div', { class: 'row' }, ...actions) : null);
}

// ============================================================ STUDIO
const EXAMPLES = [
  'Crée une landing page pour un studio de yoga avec réservation de cours',
  'Ajoute un mode sombre et rends le tableau de bord responsive',
  'Construis une API REST de gestion de tâches avec authentification et tests',
  'Refonds la page de connexion : plus moderne, accessible, avec validation',
];

let tl = null; // références DOM du Studio

function renderStudio() {
  const app = S.app;
  if (!S.viewRunId) S.viewRunId = app.activeRunId || app.runs[0]?.id || null;
  const prefs = store.get('composer', { mode: app.permissionMode, delivery: 'none', planOnly: false, design: true, rounds: app.pipeline.reviewRounds, target: 'team' });

  const textarea = h('textarea', {
    id: 'task',
    rows: 3,
    placeholder: 'Décrivez ce que vous voulez construire… Plus vous donnez de contexte (public, style, contraintes), meilleur sera le résultat.',
    'aria-label': 'Demande',
    onkeydown: (e) => {
      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        submit();
      }
    },
    oninput: (e) => autosize(e.target),
  });

  const sel = (id, label, options, value, iconPaths) =>
    h('label', { class: 'opt', title: label }, icon(iconPaths), h('span', { class: 'sr-only', style: { position: 'absolute', width: '1px', height: '1px', overflow: 'hidden', clip: 'rect(0 0 0 0)' } }, label),
      h('select', { id, onchange: savePrefs }, options.map(([v, t]) => h('option', { value: v, selected: String(v) === String(value) }, t))));

  const toggle = (id, label, checked) =>
    h('label', { class: 'opt toggle' }, h('input', { type: 'checkbox', id, checked, onchange: savePrefs }), label);

  const composer = h('form', { class: 'card composer', onsubmit: (e) => (e.preventDefault(), submit()) },
    textarea,
    h('div', { class: 'composer-bar' },
      h('div', { class: 'composer-opts' },
        sel('target', 'Destinataire', [['team', 'Toute la Triade'], ['architect', 'Architecte seul'], ['designer', 'Designer seul'], ['coder', 'Codeur seul']], prefs.target, I.users),
        sel('mode', 'Permissions', app.modes.map((m) => [m, MODE_LABELS[m]]), prefs.mode, I.shield),
        sel('delivery', 'Livraison', [['none', 'Sans livraison'], ['commit', 'Commit'], ['push', 'Commit + push'], ['pr', 'Pull request']], prefs.delivery, I.git),
        sel('rounds', 'Tours de revue', [[0, 'Sans revue'], [1, '1 tour de revue'], [2, '2 tours de revue'], [3, '3 tours de revue']], prefs.rounds, I.refresh),
        toggle('design', 'Designer', prefs.design),
        toggle('planOnly', 'Plan seul', prefs.planOnly),
      ),
      h('span', { class: 'kbd', title: 'Raccourci' }, 'Ctrl ↵'),
      h('button', { class: 'btn btn-primary btn-lg', id: 'runBtn', type: 'submit' }, icon(I.play), 'Lancer'),
    ),
  );

  const stepper = h('div', { class: 'stepper', id: 'stepper', role: 'list', 'aria-label': 'Étapes' },
    STEPS.map((s, i) => h('div', { class: 'step', role: 'listitem', 'data-step': s.id, style: { '--step-color': s.color } }, h('span', { class: 'step-num' }, i + 1), h('span', { class: 'step-label' }, s.label))));

  const brains = h('div', { class: 'brains' },
    app.roles.map(({ id }) => {
      const b = app.brains[id];
      return h('div', { class: 'brain', 'data-role': id, id: `brain-${id}` },
        h('div', { class: 'brain-head' }, h('div', { class: 'brain-icon' }, icon(ROLE[id].icon)),
          h('div', { style: { minWidth: 0 } }, h('div', { class: 'brain-name' }, ROLE[id].label), h('div', { class: 'brain-model', title: `${b.provider}/${b.model}` }, `${b.provider} · ${b.model}`))),
        h('div', { class: 'brain-status' }, h('span', { class: 'status-dot' }), h('span', { class: 'status-text' }, 'En attente')),
        h('div', { class: 'brain-tokens' }, ''));
    }));

  const timeline = h('section', { class: 'card timeline', 'aria-label': 'Activité des cerveaux' },
    h('div', { class: 'tl-head' }, h('div', { class: 'tl-title', id: 'runTitle' }, 'Activité'), h('div', { class: 'row', id: 'runActions' })),
    h('div', { class: 'tl-body', id: 'tlBody', 'aria-live': 'polite' }));

  const docs = h('aside', { class: 'card docs', 'aria-label': 'Documents' },
    h('div', { class: 'tabs', role: 'tablist' },
      [['plan', 'Plan', 'var(--architect)'], ['design', 'Design', 'var(--designer)'], ['report', 'Rapport', 'var(--coder)'], ['diff', 'Changements', 'var(--system)']].map(([id, label, c]) =>
        h('button', { class: 'tab', role: 'tab', 'data-tab': id, 'aria-selected': String(S.docTab === id), style: { '--c': c }, onclick: () => selectDoc(id) }, label, h('span', { class: 'badge hidden', 'data-badge': id })))),
    h('div', { class: 'doc-body', id: 'docBody', role: 'tabpanel' }));

  mount(h('div', { class: 'studio' }, h('div', { class: 'studio-main' }, composer, stepper, brains, timeline), docs));
  tl = { body: $('#tlBody'), open: {}, tools: {}, visited: new Set(), step: null };
  updateComposerState();
  replayRun();
  refreshDoc();

  function savePrefs() {
    store.set('composer', {
      mode: $('#mode').value,
      delivery: $('#delivery').value,
      rounds: Number($('#rounds').value),
      design: $('#design').checked,
      planOnly: $('#planOnly').checked,
      target: $('#target').value,
    });
  }
}

function autosize(el) {
  el.style.height = 'auto';
  el.style.height = Math.min(el.scrollHeight, 320) + 'px';
}

async function submit() {
  if (S.app.activeRunId) return stopRun();
  const task = $('#task').value.trim();
  if (!task) {
    $('#task').focus();
    return toast('Décrivez d’abord votre demande.', 'error');
  }
  const btn = $('#runBtn');
  btn.disabled = true;
  try {
    const target = $('#target').value;
    if (target !== 'team') await api('POST', '/api/ask', { role: target, question: task });
    else
      await api('POST', '/api/runs', {
        task,
        mode: $('#mode').value,
        delivery: $('#delivery').value,
        rounds: Number($('#rounds').value),
        skipDesign: !$('#design').checked,
        planOnly: $('#planOnly').checked,
      });
    $('#task').value = '';
    autosize($('#task'));
  } catch (err) {
    toast(err.message, 'error');
    if (/clé|Clé|API/.test(err.message)) setTimeout(() => (location.hash = '#/connexions'), 600);
  } finally {
    btn.disabled = false;
  }
}

async function stopRun() {
  try {
    await api('POST', `/api/runs/${S.app.activeRunId}/stop`);
    toast('Arrêt demandé : la tâche s’interrompt après l’étape en cours.');
  } catch (err) {
    toast(err.message, 'error');
  }
}

function updateComposerState() {
  const btn = $('#runBtn');
  if (!btn) return;
  const running = !!S.app.activeRunId;
  btn.className = `btn btn-lg ${running ? 'btn-outline-danger' : 'btn-primary'}`;
  btn.replaceChildren(icon(running ? I.stop : I.play), running ? 'Arrêter' : 'Lancer');
}

function updateRunHeader() {
  const run = S.runs.get(S.viewRunId);
  const title = $('#runTitle');
  const actions = $('#runActions');
  if (!title) return;
  if (!run) {
    title.replaceChildren('Activité');
    actions.replaceChildren();
    return;
  }
  const [label, cls] = STATUS[run.status] || STATUS.running;
  title.replaceChildren(h('span', { class: `pill ${cls}` }, run.status === 'running' ? h('span', { class: 'spinner', style: { width: '9px', height: '9px', borderWidth: '1.5px' } }) : h('span', { class: 'dot' }), label),
    h('span', { style: { fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '46ch' }, title: run.task }, run.task || ''));
  actions.replaceChildren(
    run.mode ? h('span', { class: 'pill', title: 'Permissions' }, icon(I.shield), MODE_LABELS[run.mode]) : null,
    run.status === 'running' ? null : h('button', { class: 'btn btn-sm btn-ghost', onclick: () => { S.viewRunId = null; replayRun(true); } }, 'Nouvelle page'),
  );
}

/** Rejoue tous les événements de l'exécution affichée. */
async function replayRun(blank = false) {
  tl.body.replaceChildren();
  tl.open = {};
  tl.tools = {};
  tl.visited = new Set();
  tl.step = null;
  for (const r of Object.keys(ROLE)) resetBrain(r);
  renderSteps();
  if (blank || !S.viewRunId) {
    S.viewRunId = blank ? null : S.viewRunId;
    tl.body.append(heroEmpty());
    updateRunHeader();
    return;
  }
  let run = S.runs.get(S.viewRunId);
  if (!run || !run.events?.length) run = await loadRun(S.viewRunId).catch(() => null);
  if (!run) {
    tl.body.append(heroEmpty());
    return;
  }
  for (const ev of run.events) applyEvent(ev, false);
  if (run.status !== 'running') setActiveBrain(null);
  updateRunHeader();
  tl.body.scrollTop = tl.body.scrollHeight;
}

function heroEmpty() {
  return h('div', { class: 'hero' },
    h('div', { html: `<svg class="tri" viewBox="0 0 120 104" aria-hidden="true">
      <path d="M60 12 108 92H12Z" fill="none" stroke="var(--border-strong)" stroke-width="1.5" stroke-dasharray="4 5"/>
      <circle class="orbit" cx="60" cy="12" r="9" fill="var(--architect)"/>
      <circle class="orbit" cx="12" cy="92" r="9" fill="var(--designer)"/>
      <circle class="orbit" cx="108" cy="92" r="9" fill="var(--coder)"/></svg>` }),
    h('h2', {}, 'Trois cerveaux, un seul projet'),
    h('p', {}, 'L’Architecte planifie, le Designer conçoit l’expérience, le Codeur construit. Puis ils se relisent mutuellement jusqu’à ce que le résultat soit à la hauteur.'),
    h('div', { class: 'examples' }, EXAMPLES.map((ex) => h('button', { class: 'example', type: 'button', onclick: () => { const t = $('#task'); t.value = ex; autosize(t); t.focus(); } }, ex))));
}

// ---------------------------------------------------------------- cerveaux (cartes)
function resetBrain(role) {
  const el = $(`#brain-${role}`);
  if (!el) return;
  el.classList.remove('is-active');
  $('.status-text', el).textContent = 'En attente';
  $('.brain-tokens', el).textContent = '';
}
function setBrainStatus(role, text) {
  const el = $(`#brain-${role}`);
  if (el) $('.status-text', el).textContent = text;
}
function setActiveBrain(role) {
  document.querySelectorAll('.brain').forEach((b) => b.classList.toggle('is-active', b.dataset.role === role));
  if (!role) document.querySelectorAll('.brain .status-text').forEach((t) => {
    if (!/^(Terminé|En attente)/.test(t.textContent)) t.textContent = 'Terminé';
  });
}

function renderSteps() {
  document.querySelectorAll('#stepper .step').forEach((el) => {
    const id = el.dataset.step;
    el.classList.toggle('active', id === tl.step);
    el.classList.toggle('done', tl.visited.has(id) && id !== tl.step);
    if (id === tl.step) el.setAttribute('aria-current', 'step');
    else el.removeAttribute('aria-current');
  });
}

// ---------------------------------------------------------------- timeline
function nearBottom() {
  const b = tl.body;
  return b.scrollHeight - b.scrollTop - b.clientHeight < 120;
}

function add(node, live) {
  const stick = !live || nearBottom();
  $('.hero', tl.body)?.remove();
  tl.body.append(node);
  if (stick) tl.body.scrollTop = tl.body.scrollHeight;
  return node;
}

/** Texte affiché : le bloc JSON de verdict des revues est masqué (il est présenté en carte). */
function displayText(text) {
  return text.replace(/```(?:json)?\s*\{[^`]*"approved"[^`]*(```|$)/g, '').trim();
}

function paintBubble(entry) {
  const shown = displayText(entry.text);
  entry.bubble.innerHTML = markdown(shown);
  entry.msg.classList.toggle('hidden', !shown);
}

const dirty = new Set();
let renderQueued = null;
function scheduleBubbleRender(entry) {
  dirty.add(entry);
  if (renderQueued) return;
  renderQueued = requestAnimationFrame(() => {
    renderQueued = null;
    const stick = nearBottom();
    for (const e of dirty) paintBubble(e);
    dirty.clear();
    if (stick) tl.body.scrollTop = tl.body.scrollHeight;
  });
}

function closeBubble(role) {
  const entry = tl.open[role];
  if (!entry) return;
  entry.bubble.classList.remove('streaming');
  dirty.delete(entry);
  paintBubble(entry);
  delete tl.open[role];
}

function applyEvent(ev, live) {
  const role = ev.role || 'system';
  const R = roleOf(role);
  switch (ev.type) {
    case 'phase': {
      Object.keys(tl.open).forEach(closeBubble);
      if (ev.step) {
        tl.step = ev.step;
        tl.visited.add(ev.step);
        renderSteps();
      }
      if (ROLE[role] && role !== 'system') setBrainStatus(role, ev.text);
      add(h('div', { class: 'tl-phase', style: roleVars(role) }, h('span', { class: 'who' }, R.label), h('span', {}, '·'), h('span', {}, ev.text)), live);
      break;
    }
    case 'thinking':
      setActiveBrain(role);
      setBrainStatus(role, 'Réfléchit…');
      break;
    case 'text_delta': {
      setActiveBrain(role);
      setBrainStatus(role, 'Écrit…');
      let entry = tl.open[role];
      if (!entry) {
        const bubble = h('div', { class: `bubble md${live ? ' streaming' : ''}` });
        const msg = add(h('div', { class: 'msg', style: roleVars(role) }, h('div', { class: 'avatar' }, icon(R.icon)), h('div', { class: 'msg-body' }, h('div', { class: 'msg-who' }, R.label), bubble)), live);
        entry = tl.open[role] = { role, bubble, msg, text: '' };
      }
      entry.text += ev.text;
      if (live) scheduleBubbleRender(entry);
      else paintBubble(entry);
      break;
    }
    case 'turn_end':
      closeBubble(role);
      break;
    case 'tool_call': {
      closeBubble(role);
      setActiveBrain(role === 'system' || role === 'vérification' ? null : role);
      const label = ev.summary || ev.text || `${ev.name} ${JSON.stringify(ev.input || {}).slice(0, 140)}`;
      if (ROLE[role]) setBrainStatus(role, label);
      const out = h('div', { class: 'tool-out hidden' });
      const row = h('button', { class: 'tool', type: 'button', style: roleVars(role), 'aria-expanded': 'false', onclick: () => {
        const open = out.classList.toggle('hidden');
        row.setAttribute('aria-expanded', String(!open));
      } }, icon(I.tool), h('span', { class: 'tool-text', title: label }, label), h('span', { class: 'tool-state' }, live ? h('span', { class: 'spinner' }) : ''));
      add(h('div', {}, row, out), live);
      tl.tools[role] = { row, out, name: ev.name, role };
      break;
    }
    case 'tool_result': {
      const t = tl.tools[role]?.name === ev.name ? tl.tools[role] : null;
      if (!t) break;
      t.out.textContent = ev.content || ev.text || '';
      $('.tool-state', t.row).replaceChildren(ev.isError ? icon(I.alert) : icon(I.check));
      if (ev.isError) {
        t.row.classList.add('error');
        t.out.classList.remove('hidden');
      }
      break;
    }
    case 'verdict': {
      const v = ev.verdict || { approved: false, issues: [] };
      add(h('div', { class: `verdict ${v.approved ? 'ok' : 'ko'}` },
        h('div', { class: 'verdict-title' }, icon(v.approved ? I.check : I.alert), `${R.label} — ${v.approved ? 'approuve le travail' : `${v.issues.length} point(s) à corriger`}`),
        v.issues.length ? h('ul', {}, v.issues.slice(0, 12).map((i) => h('li', {}, h('span', { class: `sev ${i.severity || ''}` }, i.severity || '?'), i.file ? h('code', {}, i.file) : '', ' ', i.problem || '', i.fix ? h('span', { class: 'muted' }, ` → ${i.fix}`) : ''))) : null), live);
      setBrainStatus(role, v.approved ? 'Approuvé ✓' : 'Corrections demandées');
      break;
    }
    case 'usage_total': {
      const el = $(`#brain-${role} .brain-tokens`);
      if (el && ev.usage && (ev.usage.input || ev.usage.output)) el.textContent = `${fmt(ev.usage.input)} tokens lus · ${fmt(ev.usage.output)} écrits`;
      break;
    }
    case 'warning':
      add(h('div', { class: 'notice warning' }, ev.text), live);
      break;
    case 'info':
      add(h('div', { class: 'notice info' }, ev.text), live);
      break;
    case 'done':
      tl.step = null;
      renderSteps();
      add(h('div', { class: 'notice done' }, ev.text), live);
      break;
    case 'artifact': {
      const tab = { 'plan.md': 'plan', 'design.md': 'design', 'report.md': 'report' }[ev.file];
      if (live && tab) {
        $(`[data-badge="${tab}"]`)?.classList.remove('hidden');
        if (S.docTab === tab || (tab === 'plan' && S.docTab !== 'diff')) selectDoc(tab);
      }
      break;
    }
    case 'permission': {
      const pending = S.permissions.some((p) => p.id === ev.id);
      add(h('div', { class: 'notice permission', 'data-perm': ev.id },
        h('span', {}, icon(I.lock), ` ${roleOf((ev.question.match(/^\[([^\]]+)\]/) || [])[1]).label} demande : `, h('code', {}, ev.question.replace(/^\[[^\]]+\]\s*/, '').replace(/^⚠️\s*/, ''))),
        pending ? h('button', { class: 'btn btn-sm', onclick: renderPermissionModal }, 'Répondre') : h('span', { class: 'muted' }, 'traitée')), live);
      break;
    }
    default:
      break;
  }
}

// ---------------------------------------------------------------- documents
function selectDoc(id) {
  S.docTab = id;
  store.set('docTab', id);
  document.querySelectorAll('.tab').forEach((t) => t.setAttribute('aria-selected', String(t.dataset.tab === id)));
  $(`[data-badge="${id}"]`)?.classList.add('hidden');
  refreshDoc();
}

async function refreshDoc() {
  const body = $('#docBody');
  if (!body) return;
  const tab = S.docTab;
  try {
    if (tab === 'diff') {
      const { diff } = await api('GET', '/api/diff');
      if (S.docTab !== tab) return;
      if (!diff || !diff.trim()) return body.replaceChildren(h('div', { class: 'empty' }, S.app.isGit ? 'Aucune modification non commitée.' : 'Ce projet n’est pas un dépôt Git.'));
      const pre = h('div', { class: 'diff' });
      for (const line of diff.split('\n')) {
        const cls = /^(\+\+\+|---|diff |index )/.test(line) ? 'meta' : line.startsWith('+') ? 'add' : line.startsWith('-') ? 'del' : line.startsWith('@@') ? 'hunk' : '';
        pre.append(cls ? h('span', { class: cls }, line) : document.createTextNode(line + '\n'));
      }
      return body.replaceChildren(pre);
    }
    const name = { plan: 'plan.md', design: 'design.md', report: 'report.md' }[tab];
    const { content } = await api('GET', `/api/artifacts/${name}`);
    if (S.docTab !== tab) return;
    if (!content) {
      const who = { plan: 'L’Architecte rédigera le plan technique ici.', design: 'Le Designer rédigera la spécification de design ici.', report: 'Le rapport final apparaîtra ici.' }[tab];
      return body.replaceChildren(h('div', { class: 'empty' }, who));
    }
    body.replaceChildren(h('div', { class: 'md', html: markdown(content) }));
  } catch (err) {
    body.replaceChildren(h('div', { class: 'empty' }, err.message));
  }
}

// ============================================================ autorisations (modale)
let modalKeyHandler = null;
function closeModal() {
  $('#modalRoot').replaceChildren();
  if (modalKeyHandler) document.removeEventListener('keydown', modalKeyHandler);
  modalKeyHandler = null;
}

function openModal(content, { onKey, label = 'Fenêtre' } = {}) {
  closeModal();
  const overlay = h('div', { class: 'overlay', role: 'dialog', 'aria-modal': 'true', 'aria-label': label }, content);
  $('#modalRoot').append(overlay);
  modalKeyHandler = (e) => onKey?.(e);
  document.addEventListener('keydown', modalKeyHandler);
  setTimeout(() => overlay.querySelector('[data-autofocus]')?.focus(), 30);
  return overlay;
}

function renderPermissionModal() {
  const p = S.permissions[0];
  const isPermModal = $('#modalRoot [data-permission-modal]');
  if (!p) {
    if (isPermModal) closeModal();
    return;
  }
  if (isPermModal?.dataset.permissionModal === p.id) return;
  const m = p.question.match(/^\[([^\]]+)\]\s*(.*)$/s);
  const role = m ? m[1] : 'system';
  const action = (m ? m[2] : p.question).replace(/^⚠️\s*/, '');
  const answer = async (a) => {
    try {
      await api('POST', `/api/permissions/${p.id}`, { answer: a });
    } catch (err) {
      toast(err.message, 'error');
      S.permissions = S.permissions.filter((x) => x.id !== p.id);
      renderPermissionModal();
    }
  };
  openModal(
    h('div', { class: 'modal', style: roleVars(role), 'data-permission-modal': p.id },
      h('div', { class: 'modal-strip' }),
      h('div', { class: 'modal-body' },
        h('h2', {}, icon(p.dangerous ? I.alert : I.lock), p.dangerous ? 'Action sensible' : 'Autorisation requise'),
        h('div', { class: 'who' }, `${roleOf(role).label} souhaite :`),
        h('div', { class: 'modal-action' }, action),
        p.dangerous ? h('div', { class: 'modal-warn' }, icon(I.alert), 'Cette action est difficile à annuler ou visible à l’extérieur. Vérifiez avant d’autoriser.') : null),
      h('div', { class: 'modal-foot' },
        S.permissions.length > 1 ? h('span', { class: 'modal-queue' }, `+${S.permissions.length - 1} en attente`) : null,
        h('button', { class: 'btn btn-ghost', onclick: () => answer('n') }, 'Refuser'),
        p.dangerous ? null : h('button', { class: 'btn', onclick: () => answer('a'), title: 'Ne plus demander pour cet outil pendant cette tâche' }, 'Toujours autoriser'),
        h('button', { class: `btn ${p.dangerous ? 'btn-danger' : 'btn-primary'}`, 'data-autofocus': true, onclick: () => answer('y') }, 'Autoriser'))),
    {
      label: 'Autorisation requise',
      onKey: (e) => {
        if (e.key === 'Escape') answer('n');
      },
    },
  );
}

// ============================================================ PROJET
async function renderProject() {
  const app = S.app;
  const github = app.connectors.find((c) => c.id === 'github');
  const pathInput = h('input', { class: 'input mono', value: app.root, 'aria-label': 'Chemin du dossier', placeholder: '/chemin/vers/mon-projet' });
  const repoBox = h('div', { class: 'card' });
  const search = h('input', { class: 'input', placeholder: 'Filtrer les dépôts…', 'aria-label': 'Filtrer les dépôts', oninput: () => fillRepos() });
  const cloneDir = h('input', { class: 'input mono', value: store.get('cloneDir', '~/triade-projets'), 'aria-label': 'Dossier de clonage', onchange: (e) => store.set('cloneDir', e.target.value) });

  mount(
    viewHead('Projet', 'Le dossier sur lequel travaillent les trois cerveaux. Ouvrez un dossier de votre machine ou clonez un dépôt GitHub.'),
    h('div', { class: 'card card-pad' },
      h('div', { class: 'row', style: { marginBottom: '14px' } }, icon(I.folder), h('strong', {}, 'Projet actuel'),
        app.isGit ? h('span', { class: 'pill pill-success' }, h('span', { class: 'dot' }), 'Dépôt Git') : h('span', { class: 'pill pill-warning' }, h('span', { class: 'dot' }), 'Pas de Git'),
        !app.isGit ? h('button', { class: 'btn btn-sm', onclick: async () => { S.app = await api('POST', '/api/project/init'); toast('Dépôt Git initialisé.'); renderProject(); } }, 'Initialiser Git') : null),
      h('form', { class: 'row', onsubmit: async (e) => {
        e.preventDefault();
        try {
          await api('POST', '/api/project', { path: pathInput.value });
          await refreshState();
          toast('Projet ouvert.');
          renderProject();
        } catch (err) { toast(err.message, 'error'); }
      } }, h('div', { class: 'grow' }, pathInput), h('button', { class: 'btn btn-primary', type: 'submit' }, 'Ouvrir ce dossier'))),

    h('div', { class: 'section-title' }, 'Dépôts GitHub'),
    github.connected
      ? h('div', {},
          h('div', { class: 'row', style: { marginBottom: '12px' } }, h('div', { class: 'grow' }, search), h('label', { class: 'field', style: { flexDirection: 'row', alignItems: 'center', gap: '8px' } }, h('span', {}, 'Cloner dans'), cloneDir),
            h('button', { class: 'btn', onclick: () => { S.repos = null; loadRepos(); } }, icon(I.refresh), 'Actualiser')),
          repoBox,
          h('div', { class: 'section-title' }, 'Publier ce projet sur GitHub'),
          createRepoForm())
      : h('div', { class: 'card card-pad row' }, h('div', { class: 'grow' }, h('strong', {}, 'GitHub n’est pas connecté.'), h('div', { class: 'muted' }, 'Connectez votre compte pour cloner vos dépôts, pousser et ouvrir des pull requests.')),
          h('a', { class: 'btn btn-primary', href: '#/connexions' }, 'Connecter GitHub')),
  );

  if (github.connected) loadRepos();

  async function loadRepos() {
    if (!S.repos) {
      repoBox.replaceChildren(h('div', { class: 'empty row', style: { justifyContent: 'center' } }, h('span', { class: 'spinner' }), 'Chargement des dépôts…'));
      try {
        S.repos = await api('GET', '/api/github/repos');
      } catch (err) {
        return repoBox.replaceChildren(h('div', { class: 'empty' }, err.message));
      }
    }
    fillRepos();
  }
  function fillRepos() {
    if (!S.repos) return;
    const q = search.value.toLowerCase();
    const list = S.repos.filter((r) => !q || r.full_name.toLowerCase().includes(q) || (r.description || '').toLowerCase().includes(q));
    repoBox.replaceChildren(
      list.length
        ? h('div', { class: 'repo-list' }, list.map((r) =>
            h('div', { class: 'repo' },
              icon(I.git),
              h('div', { class: 'grow' }, h('div', { class: 'repo-name' }, r.full_name, ' ', r.private ? h('span', { class: 'pill' }, 'privé') : null), h('div', { class: 'repo-desc' }, r.description || `Mis à jour ${timeAgo(new Date(r.pushed_at).getTime())}`)),
              h('button', { class: 'btn btn-sm', onclick: async (e) => {
                const b = e.currentTarget;
                b.disabled = true;
                b.replaceChildren(h('span', { class: 'spinner' }), 'Clonage…');
                try {
                  await api('POST', '/api/github/clone', { full_name: r.full_name, dir: cloneDir.value });
                  await refreshState();
                  toast(`${r.full_name} prêt.`);
                  location.hash = '#/studio';
                } catch (err) {
                  toast(err.message, 'error');
                  b.disabled = false;
                  b.replaceChildren('Ouvrir');
                }
              } }, 'Ouvrir'))))
        : h('div', { class: 'empty' }, 'Aucun dépôt.'),
    );
  }
  function createRepoForm() {
    const name = h('input', { class: 'input', placeholder: 'nom-du-depot', 'aria-label': 'Nom du dépôt', value: (app.root.split(/[\\/]/).pop() || '').replace(/[^\w.-]/g, '-') });
    const priv = h('input', { type: 'checkbox', checked: true });
    return h('form', { class: 'card card-pad row', onsubmit: async (e) => {
      e.preventDefault();
      try {
        const r = await api('POST', '/api/github/create-repo', { name: name.value, private: priv.checked });
        S.app = r.state;
        toast(`Dépôt créé : ${r.url}`);
      } catch (err) { toast(err.message, 'error'); }
    } }, h('div', { class: 'grow' }, name), h('label', { class: 'switch' }, priv, 'Privé'), h('button', { class: 'btn', type: 'submit' }, 'Créer et relier comme « origin »'));
  }
}

// ============================================================ CERVEAUX
const MODEL_HINTS = {
  anthropic: ['claude-opus-5-5', 'claude-fable-5-2', 'claude-sonnet-5-5', 'claude-haiku-5-5'],
  openai: ['gpt-5'],
  google: ['gemini-2.5-pro', 'gemini-2.5-flash'],
  mistral: ['mistral-large-latest', 'codestral-latest'],
  deepseek: ['deepseek-chat', 'deepseek-reasoner'],
  ollama: ['qwen2.5-coder', 'llama3.1'],
  openrouter: [],
  groq: [],
  xai: [],
  mock: ['mock'],
};
const ROLE_PITCH = {
  architect: 'Raisonnement, vision d’ensemble, sécurité. Choisissez votre modèle le plus fort en réflexion.',
  designer: 'Sens visuel, UX, accessibilité, finition. Un modèle différent apporte un autre regard.',
  coder: 'Implémentation rapide et fiable, tests, débogage. Privilégiez un modèle excellent en code.',
};

function renderBrains() {
  const app = S.app;
  const forms = {};
  const keyFor = (p) => app.connectors.find((c) => c.id === (p === 'gemini' ? 'google' : p));

  const card = (role) => {
    const b = app.brains[role];
    const provider = h('select', { class: 'select', 'aria-label': 'Fournisseur' }, [...app.providers, 'custom'].map((p) => h('option', { value: p, selected: p === b.provider || (p === 'custom' && !app.providers.includes(b.provider)) }, p === 'custom' ? 'Autre (compatible OpenAI)' : p)));
    const listId = `models-${role}`;
    const datalist = h('datalist', { id: listId });
    const model = h('input', { class: 'input mono', value: b.model || '', list: listId, 'aria-label': 'Modèle', placeholder: 'nom-du-modèle' });
    const effort = h('select', { class: 'select', 'aria-label': 'Effort' }, ['low', 'medium', 'high', 'xhigh', 'max'].map((e) => h('option', { value: e, selected: e === (b.effort || 'high') }, e)));
    const baseURL = h('input', { class: 'input mono', value: b.baseURL || '', placeholder: 'https://…/v1', 'aria-label': 'URL de l’API' });
    const effortField = h('label', { class: 'field' }, h('span', {}, 'Effort de réflexion'), effort, h('small', {}, 'Plus d’effort = meilleure qualité, plus lent et plus coûteux.'));
    const urlField = h('label', { class: 'field' }, h('span', {}, 'URL de l’API'), baseURL);
    const keyLine = h('div', { class: 'key-line' });
    const sync = () => {
      const p = provider.value;
      datalist.replaceChildren(...(MODEL_HINTS[p] || []).map((m) => h('option', { value: m })));
      effortField.classList.toggle('hidden', p !== 'anthropic');
      urlField.classList.toggle('hidden', !(p === 'custom' || p === 'ollama'));
      const k = keyFor(p);
      keyLine.replaceChildren(
        p === 'mock' || p === 'ollama' ? h('span', { class: 'muted' }, 'Aucune clé nécessaire.')
        : !k ? h('span', { class: 'muted' }, 'Clé via la variable définie pour ce service.')
        : k.connected ? h('span', { class: 'pill pill-success' }, h('span', { class: 'dot' }), `Clé ${k.name} connectée`)
        : h('span', { class: 'row' }, h('span', { class: 'pill pill-warning' }, h('span', { class: 'dot' }), `Clé ${k.name} manquante`), h('a', { href: '#/connexions' }, 'Ajouter')),
      );
    };
    provider.addEventListener('change', () => {
      if (MODEL_HINTS[provider.value]?.[0]) model.value = MODEL_HINTS[provider.value][0];
      sync();
    });
    sync();
    forms[role] = () => ({
      provider: provider.value === 'custom' ? 'openai' : provider.value,
      model: model.value.trim(),
      ...(provider.value === 'anthropic' ? { effort: effort.value } : {}),
      ...(baseURL.value.trim() && (provider.value === 'custom' || provider.value === 'ollama') ? { baseURL: baseURL.value.trim() } : {}),
    });
    return h('div', { class: 'card card-pad brain-config', 'data-role': role },
      h('div', { class: 'brain-head' }, h('div', { class: 'brain-icon', style: roleVars(role) }, icon(ROLE[role].icon)), h('div', {}, h('div', { class: 'brain-name' }, ROLE[role].label))),
      h('p', {}, ROLE_PITCH[role]),
      h('label', { class: 'field' }, h('span', {}, 'Fournisseur'), provider),
      h('label', { class: 'field' }, h('span', {}, 'Modèle'), model, datalist, h('small', {}, 'Vérifiez le nom exact du dernier modèle chez le fournisseur.')),
      effortField, urlField, keyLine);
  };

  const rounds = h('select', { class: 'select' }, [0, 1, 2, 3, 4, 5].map((n) => h('option', { value: n, selected: n === app.pipeline.reviewRounds }, n === 0 ? 'Aucune revue' : `${n} tour${n > 1 ? 's' : ''}`)));
  const maxTurns = h('input', { class: 'input', type: 'number', min: 5, max: 300, value: app.pipeline.coderMaxTurns });
  const verify = h('input', { type: 'checkbox', checked: app.pipeline.verify });
  const mode = h('select', { class: 'select' }, app.modes.map((m) => h('option', { value: m, selected: m === app.permissionMode }, MODE_LABELS[m])));

  mount(
    viewHead('Cerveaux', 'Choisissez un modèle spécialiste pour chaque rôle. Des fournisseurs différents se complètent : chacun repère ce que les autres manquent.'),
    app.projectBrains ? h('div', { class: 'notice warning', style: { margin: '0 0 16px' } }, 'Ce projet définit ses propres cerveaux dans .triade/config.json : ils ont priorité sur les réglages enregistrés ici.') : null,
    h('div', { class: 'grid-3' }, app.roles.map(({ id }) => card(id))),
    h('div', { class: 'section-title' }, 'Fonctionnement'),
    h('div', { class: 'card card-pad grid-auto' },
      h('label', { class: 'field' }, h('span', {}, 'Revue croisée'), rounds, h('small', {}, 'Architecte et Designer relisent, le Codeur corrige.')),
      h('label', { class: 'field' }, h('span', {}, 'Tours max. du Codeur'), maxTurns, h('small', {}, 'Limite d’actions par phase de codage.')),
      h('label', { class: 'field' }, h('span', {}, 'Permissions par défaut'), mode, h('small', {}, 'Les actions sensibles demandent toujours.')),
      h('div', { class: 'field' }, h('span', {}, 'Vérification automatique'), h('label', { class: 'switch' }, verify, 'Lancer install, lint, tests et build'))),
    h('div', { class: 'savebar' }, h('button', { class: 'btn btn-primary', onclick: async () => {
      try {
        S.app = await api('PUT', '/api/config', {
          brains: Object.fromEntries(Object.entries(forms).map(([r, f]) => [r, f()])),
          pipeline: { reviewRounds: Number(rounds.value), coderMaxTurns: Number(maxTurns.value), verify: verify.checked },
          permissionMode: mode.value,
        });
        toast('Configuration enregistrée.');
      } catch (err) { toast(err.message, 'error'); }
    } }, icon(I.check), 'Enregistrer')),
  );
}

// ============================================================ CONNEXIONS
const LOGOS = {
  github: ['#24292f', 'GH'], vercel: ['#000000', '▲'], netlify: ['#05bdba', 'N'], supabase: ['#3ecf8e', 'S'], cloudflare: ['#f38020', 'CF'], npm: ['#cb3837', 'n'],
  anthropic: ['#d97757', 'A'], openai: ['#10a37f', 'O'], google: ['#4285f4', 'G'], openrouter: ['#6467f2', 'OR'], mistral: ['#fa520f', 'M'], deepseek: ['#4d6bfe', 'D'], groq: ['#f55036', 'Gq'], xai: ['#1d1d1f', 'x'],
};

function renderConnections() {
  const app = S.app;
  const card = (c) => {
    const [bg, letter] = LOGOS[c.id] || ['#555', c.name[0]];
    const input = h('input', { class: 'input mono', type: 'password', placeholder: c.model ? 'Clé API' : 'Jeton d’accès', autocomplete: 'off', 'aria-label': `Jeton ${c.name}` });
    const status = c.connected
      ? h('span', { class: 'pill pill-success' }, h('span', { class: 'dot' }), c.fromEnv ? 'Variable d’environnement' : 'Connecté')
      : h('span', { class: 'pill' }, 'Non connecté');
    const connectForm = h('form', { class: 'conn-form', onsubmit: async (e) => {
      e.preventDefault();
      const btn = e.currentTarget.querySelector('button');
      btn.disabled = true;
      btn.replaceChildren(h('span', { class: 'spinner' }));
      try {
        const r = await api('POST', `/api/connectors/${c.id}`, { token: input.value });
        S.app = r.state;
        S.repos = null;
        toast(`${c.name} : ${r.info}`);
        renderConnections();
      } catch (err) {
        toast(err.message, 'error');
        btn.disabled = false;
        btn.replaceChildren('Connecter');
      }
    } }, h('div', { class: 'grow' }, input), h('button', { class: 'btn btn-primary', type: 'submit' }, c.connected ? 'Remplacer' : 'Connecter'));

    const extras = [];
    if (c.id === 'github' && !c.connected) {
      if (app.ghCli) extras.push(h('button', { class: 'btn', onclick: async () => {
        try {
          const r = await api('POST', '/api/github/import-gh');
          S.app = r.state;
          toast(`GitHub : ${r.info}`);
          renderConnections();
        } catch (err) { toast(err.message, 'error'); }
      } }, 'Importer depuis le CLI gh'));
      if (app.githubClientId) extras.push(h('button', { class: 'btn btn-primary', onclick: githubDeviceFlow }, 'Se connecter avec GitHub'));
    }

    const help = c.help.replace(/^(Jeton|Clé)\s*:\s*/, '');
    const url = help.match(/https?:\/\/\S+/)?.[0];
    return h('div', { class: 'card card-pad conn' },
      h('div', { class: 'conn-head' }, h('div', { class: 'logo', style: { background: bg } }, letter), h('div', { class: 'grow' }, h('div', { class: 'conn-name' }, c.name), c.masked ? h('div', { class: 'conn-tools' }, c.masked) : null), status),
      h('div', { class: 'conn-help' }, url ? h('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }, 'Obtenir un jeton ', icon(I.external)) : null, url ? ' ' + help.replace(url, '').replace(/^[\s—-]+/, '') : help),
      c.tools.length ? h('div', { class: 'conn-tools' }, 'Outils : ', c.tools.join(', ')) : null,
      extras.length ? h('div', { class: 'row' }, ...extras) : null,
      c.fromEnv ? h('div', { class: 'muted', style: { fontSize: '12px' } }, 'Défini par une variable d’environnement du serveur.') : connectForm,
      c.connected && !c.fromEnv ? h('button', { class: 'btn btn-ghost btn-sm', style: { alignSelf: 'flex-start' }, onclick: async () => {
        S.app = await api('DELETE', `/api/connectors/${c.id}`);
        toast(`${c.name} déconnecté.`);
        renderConnections();
      } }, 'Déconnecter') : null);
  };

  const mcpText = h('textarea', { class: 'textarea', rows: 12, spellcheck: 'false', 'aria-label': 'Configuration des serveurs MCP' }, JSON.stringify(app.mcpServers || {}, null, 2));
  mount(
    viewHead('Connexions', 'Donnez aux cerveaux l’accès à vos outils. Les jetons restent sur cette machine (fichier protégé), jamais dans votre dépôt.'),
    h('div', { class: 'section-title' }, 'Outils de développement'),
    h('div', { class: 'grid-auto' }, app.connectors.filter((c) => !c.model).map(card)),
    h('div', { class: 'section-title' }, 'Fournisseurs de modèles'),
    h('div', { class: 'grid-auto' }, app.connectors.filter((c) => c.model).map(card)),
    h('div', { class: 'section-title' }, 'Serveurs MCP — tout autre outil'),
    h('div', { class: 'card card-pad', style: { display: 'flex', flexDirection: 'column', gap: '12px' } },
      h('p', { class: 'muted', style: { margin: 0 } }, 'Base de données, Linear, Jira, Figma, Sentry, Stripe… Tout serveur MCP devient utilisable par les trois cerveaux. Même format que le .mcp.json de Claude Code ; utilisez ${VARIABLE} pour les secrets.'),
      mcpText,
      h('div', { class: 'row' },
        h('button', { class: 'btn', onclick: () => {
          mcpText.value = JSON.stringify({ postgres: { command: 'npx', args: ['-y', '@modelcontextprotocol/server-postgres', '${DATABASE_URL}'] }, linear: { type: 'http', url: 'https://mcp.linear.app/mcp', headers: { Authorization: 'Bearer ${LINEAR_TOKEN}' } } }, null, 2);
        } }, 'Insérer un exemple'),
        h('span', { class: 'grow' }),
        h('button', { class: 'btn btn-primary', onclick: async () => {
          let parsed;
          try { parsed = JSON.parse(mcpText.value || '{}'); } catch (err) { return toast(`JSON invalide : ${err.message}`, 'error'); }
          try { S.app = await api('PUT', '/api/config', { mcpServers: parsed }); toast('Serveurs MCP enregistrés (actifs à la prochaine tâche).'); } catch (err) { toast(err.message, 'error'); }
        } }, 'Enregistrer'))),
  );
}

async function githubDeviceFlow() {
  try {
    const { code, url } = await api('POST', '/api/github/device');
    openModal(
      h('div', { class: 'modal' }, h('div', { class: 'modal-strip', style: { background: 'var(--text)' } }),
        h('div', { class: 'modal-body', style: { textAlign: 'center' } },
          h('h2', { style: { justifyContent: 'center' } }, 'Connexion à GitHub'),
          h('p', { class: 'muted' }, 'Ouvrez la page GitHub et saisissez ce code :'),
          h('div', { class: 'code-box', style: { margin: '10px 0 16px' } }, code),
          h('div', {}, h('a', { class: 'btn btn-primary', href: url, target: '_blank', rel: 'noopener noreferrer', 'data-autofocus': true }, 'Ouvrir GitHub ', icon(I.external))),
          h('p', { class: 'muted row', style: { justifyContent: 'center', marginTop: '16px' } }, h('span', { class: 'spinner' }), 'En attente de votre validation…')),
        h('div', { class: 'modal-foot' }, h('button', { class: 'btn btn-ghost', onclick: closeModal }, 'Fermer'))),
      { label: 'Connexion GitHub', onKey: (e) => e.key === 'Escape' && closeModal() },
    );
    navigator.clipboard?.writeText(code).catch(() => {});
  } catch (err) {
    toast(err.message, 'error');
  }
}

// ============================================================ HISTORIQUE
function renderHistory() {
  const runs = S.app.runs;
  mount(
    viewHead('Historique', 'Les tâches de cette session. Cliquez pour revoir le déroulé complet.'),
    runs.length
      ? h('div', { class: 'card runs' }, runs.map((r) => {
          const [label, cls] = STATUS[r.status] || STATUS.running;
          const dur = r.endedAt ? Math.round((r.endedAt - r.startedAt) / 1000) : null;
          return h('button', { class: 'run-row', type: 'button', onclick: () => { S.viewRunId = r.id; location.hash = '#/studio'; } },
            h('span', { class: `pill ${cls}` }, h('span', { class: 'dot' }), label),
            h('span', { class: 'run-task', title: r.task }, r.kind === 'ask' ? '💬 ' : '', r.task),
            h('span', { class: 'run-meta' }, dur != null ? `${dur} s` : '…'),
            h('span', { class: 'run-meta' }, timeAgo(r.startedAt)));
        }))
      : h('div', { class: 'card empty' }, 'Aucune tâche pour le moment. Lancez-en une depuis le Studio.'),
  );
}

// ============================================================ thème & démarrage
function applyTheme(t) {
  if (t) document.documentElement.dataset.theme = t;
  else delete document.documentElement.dataset.theme;
  const dark = t ? t === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
  $('#themeToggle').replaceChildren(icon(dark ? I.sun : I.moon));
}

async function boot() {
  applyTheme(store.get('theme', null));
  $('#themeToggle').addEventListener('click', () => {
    const cur = document.documentElement.dataset.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
    const next = cur === 'dark' ? 'light' : 'dark';
    store.set('theme', next);
    applyTheme(next);
  });
  $('#projectChip').addEventListener('click', () => (location.hash = '#/projet'));
  try {
    await refreshState();
  } catch (err) {
    $('#view').replaceChildren(h('div', { class: 'view' }, h('div', { class: 'card hero' },
      h('h2', {}, err.status === 401 ? 'Accès protégé' : 'Serveur injoignable'),
      h('p', {}, err.status === 401 ? 'Pour votre sécurité, ouvrez l’adresse complète affichée dans le terminal au lancement de « triade web » (elle contient un jeton secret).' : err.message))));
    return;
  }
  connectStream();
  window.addEventListener('hashchange', route);
  route();
}

boot();
