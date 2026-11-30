'use client';
import { useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { supabaseBrowser } from '@/lib/supabase/client';
import { TriadeMark } from '@/components/ui';

export default function LoginForm() {
  const params = useSearchParams();
  const router = useRouter();
  const [mode, setMode] = useState<'signin' | 'signup'>(params.get('mode') === 'signup' ? 'signup' : 'signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(params.get('error') ? 'La connexion a échoué, réessayez.' : '');
  const [info, setInfo] = useState('');
  const next = params.get('next') || '/studio';
  const callback = () => `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}`;

  async function github() {
    setBusy(true);
    setError('');
    const { error } = await supabaseBrowser().auth.signInWithOAuth({
      provider: 'github',
      // « repo » : cloner, pousser et ouvrir des pull requests sur vos dépôts.
      options: { redirectTo: callback(), scopes: 'repo read:user user:email' },
    });
    if (error) {
      setError(error.message);
      setBusy(false);
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    setInfo('');
    const sb = supabaseBrowser();
    if (mode === 'signup') {
      const { data, error } = await sb.auth.signUp({ email, password, options: { emailRedirectTo: callback() } });
      if (error) setError(traduire(error.message));
      else if (!data.session) setInfo('Compte créé ! Confirmez votre adresse grâce au lien reçu par e-mail, puis connectez-vous.');
      else router.replace(next);
    } else {
      const { error } = await sb.auth.signInWithPassword({ email, password });
      if (error) setError(traduire(error.message));
      else router.replace(next);
    }
    setBusy(false);
  }

  return (
    <div className="card auth-card">
      <Link href="/" className="brand" style={{ padding: 0, textDecoration: 'none', color: 'inherit' }}>
        <TriadeMark />
        <div className="brand-name">Triade</div>
      </Link>
      <div>
        <h1>{mode === 'signup' ? 'Créer votre compte' : 'Bon retour'}</h1>
        <p>{mode === 'signup' ? 'Trois cerveaux vous attendent.' : 'Connectez-vous pour retrouver vos projets.'}</p>
      </div>

      <button className="btn btn-github btn-lg btn-block" onClick={github} disabled={busy} type="button">
        <svg viewBox="0 0 24 24" style={{ fill: 'currentColor', stroke: 'none' }} aria-hidden="true">
          <path d="M12 .5a11.5 11.5 0 0 0-3.64 22.41c.58.1.79-.25.79-.56v-2c-3.2.7-3.88-1.37-3.88-1.37-.53-1.33-1.28-1.69-1.28-1.69-1.05-.71.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.71 1.26 3.37.96.1-.75.4-1.26.73-1.55-2.55-.29-5.24-1.28-5.24-5.68 0-1.26.45-2.28 1.19-3.09-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.77 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.83 1.19 3.09 0 4.41-2.69 5.39-5.25 5.67.41.36.78 1.06.78 2.14v3.17c0 .31.21.67.8.56A11.5 11.5 0 0 0 12 .5Z" />
        </svg>
        Continuer avec GitHub
      </button>
      <div className="divider">ou avec votre e-mail</div>

      <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <label className="field">
          <span>Adresse e-mail</span>
          <input className="input" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label className="field">
          <span>Mot de passe</span>
          <input className="input" type="password" autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} />
          {mode === 'signup' && <small>8 caractères minimum.</small>}
        </label>
        {error && <div className="form-error" role="alert">{error}</div>}
        {info && <div className="form-ok" role="status">{info}</div>}
        <button className="btn btn-primary btn-lg btn-block" disabled={busy} type="submit">
          {busy ? <span className="spinner" /> : mode === 'signup' ? 'Créer mon compte' : 'Se connecter'}
        </button>
      </form>

      <p style={{ textAlign: 'center', fontSize: 13 }}>
        {mode === 'signup' ? 'Déjà un compte ? ' : 'Pas encore de compte ? '}
        <button className="link-btn" type="button" onClick={() => { setMode(mode === 'signup' ? 'signin' : 'signup'); setError(''); setInfo(''); }}>
          {mode === 'signup' ? 'Se connecter' : 'Créer un compte'}
        </button>
      </p>
      {mode === 'signup' && (
        <p style={{ fontSize: 12, textAlign: 'center' }}>
          En créant un compte, vous acceptez les <Link href="/legal/cgu">conditions d’utilisation</Link> et la <Link href="/legal/confidentialite">politique de confidentialité</Link>.
        </p>
      )}
    </div>
  );
}

function traduire(msg: string) {
  if (/Invalid login credentials/i.test(msg)) return 'E-mail ou mot de passe incorrect.';
  if (/already registered/i.test(msg)) return 'Un compte existe déjà avec cette adresse.';
  if (/Email not confirmed/i.test(msg)) return 'Confirmez d’abord votre adresse e-mail (lien reçu par e-mail).';
  if (/Password should be/i.test(msg)) return 'Mot de passe trop faible (8 caractères minimum).';
  return msg;
}
