# ▲ Triade Cloud

La version **en ligne** de Triade : on crée un compte, on se connecte, et trois cerveaux (Architecte, Designer, Codeur) travaillent sur vos dépôts GitHub depuis le navigateur.

> La version **locale** (à installer sur votre ordinateur) reste dans le dossier [`../triade`](../triade).

## Architecture

| Élément | Technologie |
|---|---|
| Site et interface | Next.js 16 (App Router) sur Vercel |
| Comptes | Supabase Auth : GitHub OAuth ou e-mail + mot de passe |
| Base de données | Supabase Postgres (région Paris) avec RLS sur chaque table |
| Temps réel | Supabase Realtime : le Studio reçoit les événements en direct |
| Orchestration | Vercel Workflow : chaque tâche est un workflow durable (`workflows/triade.ts`) |
| Exécution du code | Vercel Sandbox : une machine virtuelle isolée par tâche, supprimée à la fin |
| Clés API | Chiffrées en AES-256-GCM (`lib/crypto.ts`), jamais renvoyées au navigateur |
| Autorisations | Pause du workflow (hook) jusqu’au clic « Autoriser » dans le Studio |

```
Navigateur ──► /api/runs ──► start(triadeRun)
                               │
   ┌───────────────────────────┴──────────────────────────────┐
   │ Workflow durable                                         │
   │  setupRun → Sandbox (clone du dépôt)                     │
   │  Architecte (plan) → Designer (design) → Codeur (code)   │
   │  vérification → revue croisée ×N → livraison (PR)        │
   │  chaque tour de modèle / outil = une étape rejouable     │
   └───────────┬──────────────────────────────────────────────┘
               │ événements (run_events)
               ▼
   Supabase Realtime ──► Studio (fil en direct, autorisations)
```

Les clés de la plateforme (abonnés) ne sont jamais copiées dans la sandbox : les modèles sont appelés depuis les étapes serveur, et seuls les outils (fichiers, commandes) s’exécutent dans la machine virtuelle.

## Mise en ligne

1. **Supabase** (projet `triade`, déjà créé avec son schéma) :
   - *Authentication → URL Configuration* : mettez l’adresse du site dans **Site URL** et ajoutez `https://<votre-domaine>/auth/callback` dans **Redirect URLs**.
   - *Authentication → Providers → GitHub* : activez-le avec l’identifiant et le secret d’une **OAuth App GitHub**, créée sur GitHub (Settings → Developer settings → OAuth Apps) avec `https://krdsdgkfypqicpgwfvyc.supabase.co/auth/v1/callback` comme *Authorization callback URL*.
   - *Project Settings → API Keys* : copiez la **clé secrète** (`sb_secret_…`).
2. **Vercel** : variables d’environnement (voir `.env.example`). `SUPABASE_SECRET_KEY` est à coller vous-même.
3. **Déployer** : chaque push sur la branche de production redéploie le site.

## Développement

```bash
cp .env.example .env.local   # puis remplissez les valeurs
npm install
npm run dev
```

Vercel Sandbox nécessite des identifiants Vercel en local (`vercel link` puis `vercel env pull`).

## Feuille de route

- [x] Étape 1 : comptes, projets GitHub, trois cerveaux en sandbox, Studio en temps réel, autorisations, clés chiffrées
- [ ] Étape 2 : abonnement Stripe et crédits, quotas avancés, vérification anti-abus, CGU validées juridiquement
- [ ] Étape 3 : équipes, déploiement automatique des projets des utilisateurs
