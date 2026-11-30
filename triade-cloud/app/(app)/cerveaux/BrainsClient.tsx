'use client';
import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { supabaseBrowser } from '@/lib/supabase/client';
import { Icon, roleMeta, roleVars, useToast } from '@/components/ui';

type Brain = { provider: string; model: string; effort?: string };
type Profile = { brains: Record<string, Brain>; pipeline: { reviewRounds?: number; coderMaxTurns?: number; verify?: boolean }; permission_mode: string; plan: string };

const PROVIDERS: [string, string][] = [
  ['anthropic', 'Anthropic (Claude)'], ['google', 'Google (Gemini)'], ['openai', 'OpenAI'], ['mistral', 'Mistral'],
  ['deepseek', 'DeepSeek'], ['openrouter', 'OpenRouter'], ['groq', 'Groq'], ['xai', 'xAI (Grok)'],
];
const HINTS: Record<string, string[]> = {
  anthropic: ['claude-opus-5-5', 'claude-fable-5-2', 'claude-sonnet-5-5', 'claude-haiku-5-5'],
  openai: ['gpt-5'],
  google: ['gemini-2.5-pro', 'gemini-2.5-flash'],
  mistral: ['mistral-large-latest', 'codestral-latest'],
  deepseek: ['deepseek-chat', 'deepseek-reasoner'],
  openrouter: [], groq: [], xai: [],
};
const PITCH: Record<string, string> = {
  architect: 'Raisonnement, vision d’ensemble, sécurité. Choisissez votre modèle le plus fort en réflexion.',
  designer: 'Sens visuel, UX, accessibilité, finition. Un modèle différent apporte un autre regard.',
  coder: 'Implémentation rapide et fiable, tests, débogage. Privilégiez un modèle excellent en code.',
};
const ROLES = ['architect', 'designer', 'coder'] as const;

export default function BrainsClient({ profile, secrets }: { profile: Profile; secrets: string[] }) {
  const toast = useToast();
  const router = useRouter();
  const [brains, setBrains] = useState<Record<string, Brain>>(profile.brains);
  const [pipeline, setPipeline] = useState({ reviewRounds: 2, coderMaxTurns: 80, verify: true, ...profile.pipeline });
  const [mode, setMode] = useState(profile.permission_mode);
  const [saving, setSaving] = useState(false);

  const update = (role: string, patch: Partial<Brain>) => setBrains((b) => ({ ...b, [role]: { ...b[role], ...patch } }));

  async function save() {
    for (const r of ROLES) if (!brains[r].model.trim()) return toast(`${roleMeta(r).label} : indiquez un modèle.`, 'error');
    setSaving(true);
    const clean = Object.fromEntries(ROLES.map((r) => [r, { provider: brains[r].provider, model: brains[r].model.trim(), ...(brains[r].provider === 'anthropic' ? { effort: brains[r].effort || 'high' } : {}) }]));
    const { data: auth } = await supabaseBrowser().auth.getUser();
    const { error } = await supabaseBrowser()
      .from('profiles')
      .update({ brains: clean, pipeline: { reviewRounds: Number(pipeline.reviewRounds), coderMaxTurns: Math.max(5, Math.min(150, Number(pipeline.coderMaxTurns))), verify: !!pipeline.verify }, permission_mode: mode })
      .eq('id', auth.user!.id);
    setSaving(false);
    if (error) return toast(error.message, 'error');
    toast('Configuration enregistrée.');
    router.refresh();
  }

  return (
    <div className="view">
      <div className="view-head">
        <div>
          <h1 className="view-title">Cerveaux</h1>
          <p className="view-sub">Choisissez un modèle spécialiste pour chaque rôle. Des fournisseurs différents se complètent : chacun repère ce que les autres manquent.</p>
        </div>
      </div>

      <div className="grid-3">
        {ROLES.map((role) => {
          const b = brains[role];
          const keyName = b.provider === 'gemini' ? 'google' : b.provider;
          const hasKey = secrets.includes(keyName);
          return (
            <div key={role} className="card card-pad brain-config" data-role={role}>
              <div className="brain-head">
                <div className="brain-icon" style={roleVars(role)}><Icon name={role} /></div>
                <div className="brain-name">{roleMeta(role).label}</div>
              </div>
              <p>{PITCH[role]}</p>
              <label className="field">
                <span>Fournisseur</span>
                <select className="select" value={b.provider} onChange={(e) => update(role, { provider: e.target.value, model: HINTS[e.target.value]?.[0] || '' })}>
                  {PROVIDERS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
              </label>
              <label className="field">
                <span>Modèle</span>
                <input className="input mono" list={`m-${role}`} value={b.model} onChange={(e) => update(role, { model: e.target.value })} placeholder="nom-du-modèle" />
                <datalist id={`m-${role}`}>{(HINTS[b.provider] || []).map((m) => <option key={m} value={m} />)}</datalist>
                <small>Vérifiez le nom exact du dernier modèle chez le fournisseur.</small>
              </label>
              {b.provider === 'anthropic' && (
                <label className="field">
                  <span>Effort de réflexion</span>
                  <select className="select" value={b.effort || 'high'} onChange={(e) => update(role, { effort: e.target.value })}>
                    {['low', 'medium', 'high', 'xhigh', 'max'].map((x) => <option key={x} value={x}>{x}</option>)}
                  </select>
                  <small>Plus d’effort = meilleure qualité, plus lent et plus coûteux.</small>
                </label>
              )}
              <div className="key-line">
                {hasKey ? (
                  <span className="pill pill-success"><span className="dot" />Votre clé est connectée</span>
                ) : profile.plan !== 'byok' ? (
                  <span className="pill pill-running"><span className="dot" />Inclus dans votre abonnement</span>
                ) : (
                  <span className="row"><span className="pill pill-warning"><span className="dot" />Clé manquante</span><Link href="/connexions">Ajouter</Link></span>
                )}
              </div>
            </div>
          );
        })}
      </div>

      <div className="section-title">Fonctionnement</div>
      <div className="card card-pad grid-auto">
        <label className="field">
          <span>Revue croisée</span>
          <select className="select" value={pipeline.reviewRounds} onChange={(e) => setPipeline({ ...pipeline, reviewRounds: Number(e.target.value) })}>
            {[0, 1, 2, 3].map((n) => <option key={n} value={n}>{n === 0 ? 'Aucune revue' : `${n} tour${n > 1 ? 's' : ''}`}</option>)}
          </select>
          <small>Architecte et Designer relisent, le Codeur corrige.</small>
        </label>
        <label className="field">
          <span>Tours max. du Codeur</span>
          <input className="input" type="number" min={5} max={150} value={pipeline.coderMaxTurns} onChange={(e) => setPipeline({ ...pipeline, coderMaxTurns: Number(e.target.value) })} />
          <small>Limite d’actions par phase de codage.</small>
        </label>
        <label className="field">
          <span>Permissions par défaut</span>
          <select className="select" value={mode} onChange={(e) => setMode(e.target.value)}>
            <option value="ask">Demander</option>
            <option value="auto-edit">Auto-édition</option>
            <option value="auto">Automatique</option>
          </select>
          <small>Les actions sensibles demandent toujours.</small>
        </label>
        <div className="field">
          <span>Vérification automatique</span>
          <label className="switch"><input type="checkbox" checked={pipeline.verify} onChange={(e) => setPipeline({ ...pipeline, verify: e.target.checked })} />Lancer install, lint, tests et build</label>
        </div>
      </div>
      <div className="savebar">
        <button className="btn btn-primary" onClick={save} disabled={saving}>{saving ? <span className="spinner" /> : <Icon name="check" />}Enregistrer</button>
      </div>
    </div>
  );
}
