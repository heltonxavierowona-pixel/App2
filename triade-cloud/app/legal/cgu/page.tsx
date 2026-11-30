export const metadata = { title: 'Conditions d’utilisation' };

// MODÈLE À FAIRE RELIRE PAR UN JURISTE avant l'ouverture au public.
export default function CGU() {
  return (
    <>
      <h1>Conditions générales d’utilisation</h1>
      <p><em>Version provisoire — à compléter (raison sociale, adresse, SIREN, contact) et à faire valider juridiquement.</em></p>
      <h2>1. Le service</h2>
      <p>Triade est un service en ligne d’assistance à la programmation qui fait travailler plusieurs modèles d’intelligence artificielle (« cerveaux ») sur les projets logiciels de l’utilisateur.</p>
      <h2>2. Compte</h2>
      <p>L’utilisateur est responsable de la confidentialité de ses identifiants et des actions réalisées depuis son compte. Il doit avoir au moins 16 ans.</p>
      <h2>3. Clés API et services tiers</h2>
      <p>L’utilisateur peut connecter ses propres clés API (Anthropic, OpenAI, Google…) et son compte GitHub. Les coûts facturés par ces fournisseurs restent à sa charge. Triade chiffre ces clés et ne les utilise que pour exécuter les tâches demandées.</p>
      <h2>4. Code produit</h2>
      <p>Le code généré appartient à l’utilisateur. Il est fourni sans garantie : l’utilisateur doit le relire et le tester avant toute mise en production. Les actions sensibles (écriture, commandes, publication) peuvent être soumises à son autorisation.</p>
      <h2>5. Usages interdits</h2>
      <p>Il est interdit d’utiliser Triade pour produire des logiciels malveillants, porter atteinte à des systèmes tiers, contourner des mesures de sécurité ou enfreindre la loi. Le compte peut être suspendu en cas d’abus.</p>
      <h2>6. Disponibilité et limites</h2>
      <p>Le service est fourni « en l’état ». Des limites d’usage (nombre de tâches, durée) s’appliquent pour garantir un service équitable.</p>
      <h2>7. Droit applicable</h2>
      <p>Les présentes conditions sont soumises au droit français.</p>
    </>
  );
}
