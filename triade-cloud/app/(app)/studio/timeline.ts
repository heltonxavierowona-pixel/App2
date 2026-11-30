// Transforme le flux d'événements d'une exécution en éléments affichables.
import type { Verdict } from '@/lib/engine/prompts';

export type RunEvent = { id: number; type: string; role: string | null; payload: Record<string, unknown>; created_at?: string };

export type Item =
  | { k: 'phase'; key: string; role: string; text: string }
  | { k: 'msg'; key: string; role: string; text: string; open: boolean }
  | { k: 'tool'; key: string; role: string; summary: string; name: string; done: boolean; isError?: boolean; content?: string }
  | { k: 'verdict'; key: string; role: string; verdict: Verdict }
  | { k: 'notice'; key: string; level: 'warning' | 'info' | 'done'; text: string }
  | { k: 'perm'; key: string; role: string; permId: string; summary: string; dangerous: boolean };

export type BrainState = { status: string; active: boolean; usage?: { input: number; output: number } };

export type TimelineState = {
  items: Item[];
  open: Record<string, number>;
  tools: Record<string, number>;
  step: string | null;
  visited: string[];
  brains: Record<string, BrainState>;
  artifacts: { plan?: string; design?: string; report?: string };
  diff?: string;
  seen: Set<number>;
};

export const initialTimeline = (): TimelineState => ({
  items: [],
  open: {},
  tools: {},
  step: null,
  visited: [],
  brains: { architect: { status: 'En attente', active: false }, designer: { status: 'En attente', active: false }, coder: { status: 'En attente', active: false } },
  artifacts: {},
  seen: new Set(),
});

const BRAINS = ['architect', 'designer', 'coder'];

function setBrain(s: TimelineState, role: string | null, patch: Partial<BrainState>, exclusive = false) {
  if (!role || !BRAINS.includes(role)) return;
  const brains = { ...s.brains };
  if (exclusive) for (const r of BRAINS) if (r !== role && brains[r].active) brains[r] = { ...brains[r], active: false };
  brains[role] = { ...brains[role], ...patch };
  s.brains = brains;
}

/** Applique un événement (renvoie un nouvel état ; les événements déjà vus sont ignorés). */
export function applyEvent(prev: TimelineState, ev: RunEvent): TimelineState {
  if (prev.seen.has(ev.id)) return prev;
  const s: TimelineState = { ...prev, items: prev.items.slice(), open: { ...prev.open }, tools: { ...prev.tools } };
  s.seen = new Set(prev.seen).add(ev.id);
  const role = ev.role || 'system';
  const p = ev.payload || {};
  const key = String(ev.id);
  const closeMsg = (r: string) => {
    const i = s.open[r];
    if (i !== undefined) {
      const it = s.items[i] as Extract<Item, { k: 'msg' }>;
      s.items[i] = { ...it, open: false };
      delete s.open[r];
    }
  };

  switch (ev.type) {
    case 'phase': {
      for (const r of Object.keys(s.open)) closeMsg(r);
      if (p.step && p.step !== 'setup') {
        s.step = String(p.step);
        if (!s.visited.includes(s.step)) s.visited = [...s.visited, s.step];
      }
      setBrain(s, role, { status: String(p.text) });
      s.items.push({ k: 'phase', key, role, text: String(p.text) });
      break;
    }
    case 'thinking':
      setBrain(s, role, { status: 'Réfléchit…', active: true }, true);
      break;
    case 'text_delta': {
      setBrain(s, role, { status: 'Écrit…', active: true });
      const i = s.open[role];
      if (i === undefined) {
        s.open[role] = s.items.length;
        s.items.push({ k: 'msg', key, role, text: String(p.text || ''), open: true });
      } else {
        const it = s.items[i] as Extract<Item, { k: 'msg' }>;
        s.items[i] = { ...it, text: it.text + String(p.text || '') };
      }
      break;
    }
    case 'turn_end':
      closeMsg(role);
      break;
    case 'tool_call': {
      closeMsg(role);
      const summary = String(p.summary || p.name);
      setBrain(s, role, { status: summary, active: true });
      s.tools[role] = s.items.length;
      s.items.push({ k: 'tool', key, role, summary, name: String(p.name), done: false });
      break;
    }
    case 'tool_result': {
      const i = s.tools[role];
      if (i !== undefined) {
        const it = s.items[i] as Extract<Item, { k: 'tool' }>;
        if (it.name === p.name) s.items[i] = { ...it, done: true, isError: !!p.isError, content: String(p.content || '') };
      }
      break;
    }
    case 'verdict': {
      const verdict = p.verdict as Verdict;
      s.items.push({ k: 'verdict', key, role, verdict });
      setBrain(s, role, { status: verdict?.approved ? 'Approuvé ✓' : 'Corrections demandées' });
      break;
    }
    case 'usage_total':
      setBrain(s, role, { usage: p.usage as BrainState['usage'] });
      break;
    case 'artifact': {
      const name = String(p.file).replace('.md', '') as 'plan' | 'design' | 'report';
      s.artifacts = { ...s.artifacts, [name]: String(p.content || '') };
      break;
    }
    case 'diff':
      s.diff = String(p.diff || '');
      break;
    case 'permission':
      s.items.push({ k: 'perm', key, role, permId: String(p.id), summary: String(p.summary), dangerous: !!p.dangerous });
      break;
    case 'warning':
    case 'info':
      s.items.push({ k: 'notice', key, level: ev.type, text: String(p.text) });
      break;
    case 'done':
      for (const r of Object.keys(s.open)) closeMsg(r);
      s.step = null;
      for (const r of BRAINS) setBrain(s, r, { active: false, status: s.brains[r].status === 'En attente' ? 'En attente' : 'Terminé' });
      s.items.push({ k: 'notice', key, level: p.status === 'done' ? 'done' : 'warning', text: String(p.text) });
      break;
    default:
      break;
  }
  return s;
}

/** Masque le bloc JSON de verdict des revues (présenté sous forme de carte). */
export function displayText(text: string) {
  return text.replace(/```(?:json)?\s*\{[^`]*"approved"[^`]*(```|$)/g, '').trim();
}
