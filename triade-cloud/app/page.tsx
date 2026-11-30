import Link from 'next/link';
import { TriadeMark } from '@/components/ui';

const FEATURES = [
  {
    color: 'var(--architect)',
    soft: 'var(--architect-soft)',
    title: 'L’Architecte',
    text: 'Comprend votre demande, choisit la stack, découpe le travail et veille à la sécurité. Il relit le code avant livraison.',
  },
  {
    color: 'var(--designer)',
    soft: 'var(--designer-soft)',
    title: 'Le Designer',
    text: 'Définit le design system, les écrans, les états des composants et l’accessibilité. Il vérifie que le rendu est à la hauteur.',
  },
  {
    color: 'var(--coder)',
    soft: 'var(--coder-soft)',
    title: 'Le Codeur',
    text: 'Implémente, écrit les tests et corrige jusqu’à ce que tout passe, dans une machine virtuelle isolée.',
  },
];

export default function Landing() {
  return (
    <div className="landing">
      <nav className="landing-nav">
        <div className="brand">
          <TriadeMark />
          <div className="brand-name">Triade</div>
        </div>
        <div className="row">
          <Link className="btn btn-ghost" href="/login">Se connecter</Link>
          <Link className="btn btn-primary" href="/login?mode=signup">Créer un compte</Link>
        </div>
      </nav>

      <main className="landing-hero">
        <span className="pill"><span className="dot" style={{ color: 'var(--coder)' }} />Trois modèles d’IA, une seule équipe</span>
        <h1>
          Votre projet, construit par <span className="grad">trois cerveaux</span> qui se complètent.
        </h1>
        <p>
          Triade fait travailler ensemble un Architecte, un Designer et un Codeur, chacun propulsé par le modèle de votre choix
          (Claude, GPT, Gemini, Mistral…). Ils planifient, conçoivent, codent, puis se relisent mutuellement avant de livrer sur votre GitHub.
        </p>
        <div className="row" style={{ justifyContent: 'center' }}>
          <Link className="btn btn-primary btn-lg" href="/login?mode=signup">Commencer gratuitement</Link>
          <Link className="btn btn-lg" href="/login">J’ai déjà un compte</Link>
        </div>
      </main>

      <section className="landing-grid" aria-label="Les trois cerveaux">
        {FEATURES.map((f) => (
          <div key={f.title} className="card feature">
            <div className="brain-icon" style={{ background: f.soft, color: f.color }}>
              <span style={{ width: 12, height: 12, borderRadius: '50%', background: f.color, display: 'block' }} />
            </div>
            <h3>{f.title}</h3>
            <p>{f.text}</p>
          </div>
        ))}
      </section>

      <section className="landing-steps">
        <div className="section-title" style={{ textAlign: 'center' }}>Comment ça marche</div>
        <div className="card card-pad md">
          <ol>
            <li><strong>Connectez GitHub</strong> et choisissez un dépôt (ou partez de zéro).</li>
            <li><strong>Choisissez vos trois modèles</strong> : vos propres clés API, ou un abonnement Triade.</li>
            <li><strong>Décrivez ce que vous voulez</strong> et suivez les trois cerveaux en direct ; validez leurs actions d’un clic.</li>
            <li><strong>Recevez une pull request</strong> relue par l’Architecte et le Designer, tests à l’appui.</li>
          </ol>
        </div>
      </section>

      <footer className="landing-foot">
        <span>© {new Date().getFullYear()} Triade</span>
        <span className="row">
          <Link href="/legal/cgu">Conditions d’utilisation</Link>
          <Link href="/legal/confidentialite">Confidentialité</Link>
        </span>
      </footer>
    </div>
  );
}
