import { getUser } from '@/lib/supabase/server';

export const metadata = { title: 'Compte' };

export default async function AccountPage() {
  const { supabase, user } = await getUser();
  const { data: profile } = await supabase.from('profiles').select('display_name, plan, credits_cents, created_at').eq('id', user!.id).single();
  const { count } = await supabase.from('runs').select('id', { count: 'exact', head: true });
  return (
    <div className="view">
      <div className="view-head">
        <div>
          <h1 className="view-title">Compte</h1>
          <p className="view-sub">Votre profil, votre formule et votre consommation.</p>
        </div>
      </div>
      <div className="grid-auto">
        <div className="card card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <strong>Profil</strong>
          <div className="muted">{profile?.display_name}</div>
          <div className="mono">{user!.email}</div>
          <div className="muted">Membre depuis le {new Date(profile?.created_at || Date.now()).toLocaleDateString('fr-FR')} · {count ?? 0} tâche(s)</div>
          <form action="/auth/signout" method="post">
            <button className="btn" type="submit">Se déconnecter</button>
          </form>
        </div>
        <div className="card card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <strong>Formule</strong>
          {profile?.plan === 'byok' ? (
            <>
              <div><span className="pill">Vos propres clés</span></div>
              <p className="muted" style={{ margin: 0 }}>Vous utilisez vos clés API : chaque fournisseur vous facture directement. Triade est gratuit dans cette formule.</p>
            </>
          ) : (
            <>
              <div><span className="pill pill-running">Abonnement {profile?.plan}</span></div>
              <p className="muted" style={{ margin: 0 }}>Crédits restants : <strong>{((profile?.credits_cents ?? 0) / 100).toFixed(2)} €</strong></p>
            </>
          )}
          <div className="notice info" style={{ margin: 0, padding: '8px 0' }}>L’abonnement avec crédits (sans clé API) arrive bientôt.</div>
        </div>
      </div>
    </div>
  );
}
