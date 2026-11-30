'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { supabaseBrowser } from '@/lib/supabase/client';
import { Icon, api, useToast } from '@/components/ui';

type Secret = { provider: string; masked: string; updated_at: string };

const DEV = [{ id: 'github', name: 'GitHub', logo: ['#24292f', 'GH'], url: 'https://github.com/settings/tokens', help: 'Jeton « fine-grained » avec accès Contents, Pull requests et Metadata en lecture/écriture.' }];
const MODELS = [
  { id: 'anthropic', name: 'Anthropic (Claude)', logo: ['#d97757', 'A'], url: 'https://platform.claude.com/settings/keys' },
  { id: 'openai', name: 'OpenAI', logo: ['#10a37f', 'O'], url: 'https://platform.openai.com/api-keys' },
  { id: 'google', name: 'Google Gemini', logo: ['#4285f4', 'G'], url: 'https://aistudio.google.com/apikey' },
  { id: 'mistral', name: 'Mistral', logo: ['#fa520f', 'M'], url: 'https://console.mistral.ai/api-keys' },
  { id: 'deepseek', name: 'DeepSeek', logo: ['#4d6bfe', 'D'], url: 'https://platform.deepseek.com/api_keys' },
  { id: 'openrouter', name: 'OpenRouter', logo: ['#6467f2', 'OR'], url: 'https://openrouter.ai/keys' },
  { id: 'groq', name: 'Groq', logo: ['#f55036', 'Gq'], url: 'https://console.groq.com/keys' },
  { id: 'xai', name: 'xAI (Grok)', logo: ['#1d1d1f', 'x'], url: 'https://console.x.ai' },
];

export default function ConnectionsClient({ secrets, githubLogin }: { secrets: Secret[]; githubLogin: boolean }) {
  const byId = Object.fromEntries(secrets.map((s) => [s.provider, s]));
  return (
    <div className="view">
      <div className="view-head">
        <div>
          <h1 className="view-title">Connexions</h1>
          <p className="view-sub">Vos clés et jetons sont chiffrés (AES-256) avant d’être enregistrés, et ne sont jamais renvoyés à votre navigateur. Seule une version masquée est affichée.</p>
        </div>
      </div>
      <div className="section-title">Outils de développement</div>
      <div className="grid-auto">
        {DEV.map((c) => <Card key={c.id} c={c} secret={byId[c.id]} githubLogin={githubLogin} />)}
      </div>
      <div className="section-title">Fournisseurs de modèles — vos propres clés</div>
      <p className="muted" style={{ marginTop: -4 }}>Avec vos clés, vous payez directement chaque fournisseur. Sans clé, un abonnement Triade permet d’utiliser les nôtres.</p>
      <div className="grid-auto">
        {MODELS.map((c) => <Card key={c.id} c={c} secret={byId[c.id]} />)}
      </div>
    </div>
  );
}

function Card({ c, secret, githubLogin }: { c: { id: string; name: string; logo: string[]; url: string; help?: string }; secret?: Secret; githubLogin?: boolean }) {
  const toast = useToast();
  const router = useRouter();
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await api<{ info: string }>('POST', '/api/secrets', { provider: c.id, value });
      toast(`${c.name} : ${r.info}`);
      setValue('');
      router.refresh();
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  }
  async function remove() {
    await api('DELETE', `/api/secrets?provider=${c.id}`);
    toast(`${c.name} déconnecté.`);
    router.refresh();
  }
  async function githubOAuth() {
    const sb = supabaseBrowser();
    const options = { redirectTo: `${location.origin}/auth/callback?next=/connexions`, scopes: 'repo read:user user:email' };
    // Compte déjà lié à GitHub : on se reconnecte pour obtenir un nouveau jeton.
    if (githubLogin) {
      const { error } = await sb.auth.signInWithOAuth({ provider: 'github', options });
      if (error) toast(error.message, 'error');
      return;
    }
    // Compte créé par e-mail : on relie GitHub au même compte (sans en créer un second).
    const { error } = await sb.auth.linkIdentity({ provider: 'github', options });
    if (error) {
      toast(
        /manual linking/i.test(error.message)
          ? 'La liaison de compte GitHub n’est pas activée sur ce site. Collez plutôt un jeton GitHub ci-dessous.'
          : error.message,
        'error',
      );
    }
  }

  return (
    <div className="card card-pad conn">
      <div className="conn-head">
        <div className="logo" style={{ background: c.logo[0] }}>{c.logo[1]}</div>
        <div className="grow">
          <div className="conn-name">{c.name}</div>
          {secret && <div className="conn-tools">{secret.masked}</div>}
        </div>
        {secret ? <span className="pill pill-success"><span className="dot" />Connecté</span> : <span className="pill">Non connecté</span>}
      </div>
      <div className="conn-help">
        <a href={c.url} target="_blank" rel="noopener noreferrer">Obtenir {c.id === 'github' ? 'un jeton' : 'une clé'} <Icon name="external" /></a>
        {c.help ? ` ${c.help}` : ''}
      </div>
      {c.id === 'github' && !secret && (
        <button className="btn btn-github" onClick={githubOAuth} type="button">{githubLogin ? 'Reconnecter GitHub' : 'Se connecter avec GitHub'}</button>
      )}
      <form className="conn-form" onSubmit={save}>
        <input className="input mono grow" type="password" autoComplete="off" placeholder={c.id === 'github' ? 'Ou collez un jeton' : 'Clé API'} aria-label={`Clé ${c.name}`} value={value} onChange={(e) => setValue(e.target.value)} />
        <button className="btn btn-primary" type="submit" disabled={busy || !value}>{busy ? <span className="spinner" /> : secret ? 'Remplacer' : 'Connecter'}</button>
      </form>
      {secret && <button className="btn btn-ghost btn-sm" style={{ alignSelf: 'flex-start' }} onClick={remove}>Déconnecter</button>}
    </div>
  );
}
