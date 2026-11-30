export const metadata = { title: 'Confidentialité' };

// MODÈLE À FAIRE RELIRE PAR UN JURISTE (RGPD) avant l'ouverture au public.
export default function Privacy() {
  return (
    <>
      <h1>Politique de confidentialité</h1>
      <p><em>Version provisoire — à compléter (responsable de traitement, contact DPO) et à faire valider juridiquement.</em></p>
      <h2>Données collectées</h2>
      <ul>
        <li>Compte : adresse e-mail, nom d’utilisateur et avatar GitHub.</li>
        <li>Clés API et jeton GitHub : stockés chiffrés (AES-256-GCM).</li>
        <li>Tâches : demandes, échanges entre cerveaux, fichiers modifiés, journaux d’exécution.</li>
      </ul>
      <h2>Finalités</h2>
      <p>Fournir le service (exécuter vos tâches, afficher l’historique), le sécuriser et prévenir les abus.</p>
      <h2>Sous-traitants</h2>
      <p>Hébergement : Vercel (application et machines virtuelles d’exécution), Supabase (base de données, région Paris). Fournisseurs de modèles choisis par l’utilisateur (Anthropic, OpenAI, Google…), qui reçoivent le contenu nécessaire à chaque tâche.</p>
      <h2>Conservation</h2>
      <p>Les machines virtuelles sont supprimées à la fin de chaque tâche. L’historique est conservé tant que le compte existe ; la suppression du compte efface les données associées.</p>
      <h2>Vos droits</h2>
      <p>Accès, rectification, effacement, portabilité, opposition : contactez-nous à l’adresse indiquée ci-dessus. Vous pouvez saisir la CNIL.</p>
    </>
  );
}
