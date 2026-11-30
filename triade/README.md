# ▲ Triade

**Un agent de codage à trois cerveaux.** Triade fonctionne comme Claude Code (dans votre terminal, sur votre dépôt, avec vos outils), mais au lieu d'un seul modèle, il fait travailler **trois modèles spécialisés** ensemble :

| Cerveau | Rôle | Exemple de modèle |
|---|---|---|
| 🏛 **Architecte** | comprend la demande, choisit la stack, découpe le travail, vérifie la sécurité et la structure | Claude Opus 5.5 |
| 🎨 **Designer** | design system, écrans, états des composants, accessibilité, finition | Gemini, Claude… |
| ⌨️ **Codeur** | implémente, écrit les tests, lance les vérifications, corrige | GPT, Mistral, DeepSeek… |

Chaque cerveau peut être **un fournisseur différent**, et chacun peut **consulter les deux autres** à tout moment (outils `ask_architect`, `ask_designer`, `ask_coder`). C'est ce qui permet à l'un de combler les lacunes de l'autre.

## Comment ils travaillent ensemble

```
 demande du client
        │
        ▼
 🏛 Architecte ── plan technique ──────────────► .triade/plan.md
        │            ▲ consulte le Designer
        ▼
 🎨 Designer ──── spécification de design ─────► .triade/design.md
        │            ▲ consulte l'Architecte
        ▼
 ⌨️ Codeur ────── implémentation + tests
        │
        ▼
 ⚙️ Vérification automatique (install, lint, tests, build) ─► échec ? le Codeur corrige
        │
        ▼
 🏛 + 🎨 Revue croisée en parallèle ─► problèmes ? le Codeur corrige, on recommence
        │                                (jusqu'à approbation des deux, ou N tours)
        ▼
 Rapport (.triade/report.md) ─► commit · push · pull request GitHub · déploiement
```

## Installation

```bash
cd triade
npm install
npm link            # rend la commande « triade » disponible partout
```

Node.js 20 ou plus récent est requis.

## Démarrage rapide — interface web (Triade Studio)

```bash
cd mon-projet
triade web --open
```

Le terminal affiche une adresse du type `http://127.0.0.1:4317/?token=…` ; elle s'ouvre dans votre navigateur. Ensuite, tout se fait à la souris :

1. **Cerveaux** — choisissez le fournisseur et le modèle de l'Architecte, du Designer et du Codeur.
2. **Connexions** — collez vos clés API et connectez GitHub, Vercel, Netlify, Supabase… ; ajoutez des serveurs MCP.
3. **Projet** — ouvrez un dossier, ou choisissez un de vos dépôts GitHub : Triade le clone pour vous.
4. **Studio** — décrivez ce que vous voulez construire et cliquez sur **Lancer**. Vous suivez en direct les trois cerveaux, les étapes (Plan → Design → Code → Tests → Revue → Livraison), le plan, la spécification de design et les modifications du code. Quand un cerveau veut écrire un fichier ou lancer une commande, une fenêtre vous demande **Autoriser / Toujours autoriser / Refuser**.
5. **Historique** — revoyez le déroulé complet des tâches précédentes.

Le Studio fonctionne aussi sur mobile, en thème clair ou sombre.

**Sécurité du Studio** : il écoute uniquement sur votre machine (127.0.0.1) et exige le jeton secret de l'adresse affichée (échangé contre un cookie protégé). Pour l'utiliser depuis un autre appareil, lancez `triade web --host 0.0.0.0`, ajoutez votre nom de domaine à `TRIADE_WEB_ALLOWED_HOSTS` et placez le serveur derrière HTTPS : toute personne qui a le lien peut agir sur la machine.

## Démarrage rapide — terminal

```bash
triade init                 # choisir les 3 modèles et saisir les clés API
triade connect github       # connecter GitHub
cd mon-projet
triade                      # session interactive
```

Puis tapez simplement votre demande :

```
▲ Crée une landing page pour mon application de réservation de cours de yoga, avec formulaire d'inscription
```

Ou en une seule commande :

```bash
triade run "Ajoute un mode sombre au tableau de bord" --mode auto-edit --pr
```

## Choisir les trois modèles

`triade init` pose les questions une par une. Vous pouvez aussi éditer `~/.triade/config.json` (ou `.triade/config.json` dans un projet) :

```json
{
  "brains": {
    "architect": { "provider": "anthropic", "model": "claude-opus-5-5", "effort": "high" },
    "designer":  { "provider": "google",    "model": "gemini-2.5-pro" },
    "coder":     { "provider": "openai",    "model": "gpt-5" }
  },
  "permissionMode": "ask",
  "pipeline": { "reviewRounds": 2, "coderMaxTurns": 80, "verify": true }
}
```

Fournisseurs pris en charge : `anthropic`, `google`, `openai`, `openrouter`, `mistral`, `deepseek`, `groq`, `xai`, `ollama` (modèles locaux), ou **n'importe quelle API compatible OpenAI** via `"baseURL"`. Vérifiez le nom du dernier modèle de chaque fournisseur : les valeurs ci-dessus ne sont que des exemples.

Variables d'environnement équivalentes : `TRIADE_ARCHITECT_MODEL`, `TRIADE_CODER_PROVIDER`, `TRIADE_DESIGNER_BASE_URL`…

## Connecter vos outils

```bash
triade connect github       # gh CLI, OAuth navigateur ou jeton personnel
triade connect vercel       # outil deploy_vercel
triade connect netlify      # outil deploy_netlify
triade connect supabase     # SUPABASE_ACCESS_TOKEN pour « npx supabase »
triade connect cloudflare   # CLOUDFLARE_API_TOKEN pour « npx wrangler »
triade connect npm
triade connectors           # état de toutes les connexions
```

Ce que chaque connexion apporte :

- **GitHub** — `git push` / `pull` en HTTPS fonctionnent sans configuration (le jeton passe par `GIT_ASKPASS`, jamais dans l'URL) ; outils pour lire les issues, commenter, créer un dépôt, ouvrir une pull request ; option `--pr` pour livrer automatiquement.
- **Vercel / Netlify** — déploiement en aperçu ; la production demande toujours votre accord.
- **Supabase, Cloudflare, npm** — le jeton est injecté dans les commandes, donc les CLI officiels fonctionnent directement.

Les jetons sont stockés dans `~/.triade/credentials.json` (mode 600), jamais dans le dépôt. Une variable d'environnement (`GITHUB_TOKEN`, `VERCEL_TOKEN`…) a toujours priorité.

Pour la connexion GitHub dans le navigateur (OAuth), créez une OAuth App (GitHub → Settings → Developer settings → OAuth Apps, cochez « Enable Device Flow ») et exportez son identifiant dans `TRIADE_GITHUB_CLIENT_ID`.

### N'importe quel autre outil : serveurs MCP

Triade parle le **Model Context Protocol**, comme Claude Code. Tout serveur MCP (base de données, Linear, Jira, Figma, Sentry, Stripe, navigateur…) devient disponible pour les trois cerveaux. Le format est le même que le `.mcp.json` de Claude Code — un `.mcp.json` existant dans votre projet est repris automatiquement :

```json
{
  "mcpServers": {
    "postgres": {
      "command": "npx",
      "args": ["-y", "@modelcontextprotocol/server-postgres", "${DATABASE_URL}"]
    },
    "linear": {
      "type": "http",
      "url": "https://mcp.linear.app/mcp",
      "headers": { "Authorization": "Bearer ${LINEAR_TOKEN}" }
    }
  }
}
```

## Permissions

Comme Claude Code, Triade demande avant d'agir :

| Mode | Lecture | Écriture de fichiers | Commandes, réseau, déploiement |
|---|---|---|---|
| `ask` (défaut) | libre | demande | demande |
| `auto-edit` | libre | libre | demande |
| `auto` | libre | libre | libre |

Dans tous les modes, les actions dangereuses demandent **toujours** confirmation : `git push --force`, `rm -rf`, `git reset --hard`, publication npm, déploiement en production, `DROP TABLE`… À chaque question, répondez `o` (oui), `t` (toujours pour cet outil pendant la session) ou `n` (non).

Les cerveaux ne peuvent lire et écrire qu'à l'intérieur du dossier du projet.

## Commandes de la session interactive

| Commande | Effet |
|---|---|
| `<votre demande>` | les trois cerveaux réalisent la demande |
| `/plan <demande>` | plan + design seulement, sans coder |
| `/ask designer <question>` | consulter un seul cerveau |
| `/mode auto-edit` | changer les permissions |
| `/livraison pr` | après chaque demande : `commit`, `push` ou `pr` |
| `/connect vercel` | connecter un outil |
| `/brains`, `/connectors`, `/init`, `/doctor`, `/quitter` | |

## Options de `triade run`

| Option | Effet |
|---|---|
| `--mode <ask\|auto-edit\|auto>` | permissions |
| `--plan` | plan + design seulement |
| `--no-design` | sauter la phase Designer (back-end pur) |
| `--rounds <n>` | tours de revue croisée (défaut 2, `0` pour désactiver) |
| `--commit`, `--push`, `--pr` | livraison Git (branche `triade/<sujet>` si vous êtes sur `main`) |
| `--branch <nom>` | branche de livraison |
| `-v` | afficher le résultat des outils |

## Développement

```bash
npm test     # tests avec des cerveaux factices (provider "mock"), sans réseau ni clé API
npm run web  # lance le Studio
```

Structure :

```
bin/triade.js            CLI et session interactive
src/web/server.js        serveur du Studio : API, flux en direct (SSE), sécurité
src/web/public/          interface web (HTML, CSS, JavaScript natif, sans build)
src/orchestrator.js      pipeline à trois cerveaux, consultations, revue croisée
src/agent.js             boucle d'agent commune à tous les fournisseurs
src/brains/prompts.js    rôle et consignes de chaque cerveau
src/providers/           Anthropic, OpenAI (et compatibles), Google Gemini, mock
src/tools/               fichiers (confinés au projet) et commandes
src/connectors/          GitHub, Vercel, Netlify, Supabase…, client MCP
src/permissions.js       modes ask / auto-edit / auto
src/git.js               branche, commit, push, pull request
src/verify.js            détection des commandes de test / lint / build
```
