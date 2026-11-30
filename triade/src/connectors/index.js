// Registre des connecteurs : outils de l'utilisateur (GitHub, déploiement, BDD…)
// et clés des fournisseurs de modèles. Chaque connecteur stocke un jeton,
// sait le tester, l'injecte en variable d'environnement pour les CLI,
// et peut apporter ses propres outils aux cerveaux.
import { getSecret } from '../credentials.js';
import { githubConnector } from './github.js';

async function getJson(url, token, headers = {}) {
  const res = await fetch(url, { headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), Accept: 'application/json', ...headers } });
  const text = await res.text();
  if (!res.ok) throw new Error(`${res.status} ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : {};
}

const deployVercel = {
  name: 'deploy_vercel',
  kind: 'deploy',
  description: 'Déploie le projet sur Vercel (aperçu par défaut, production si prod=true). Utilise le CLI Vercel via npx.',
  parameters: {
    type: 'object',
    properties: { prod: { type: 'boolean', description: 'Déployer en production' }, dir: { type: 'string', description: 'Dossier (défaut : racine)' } },
    required: [],
  },
  summarize: (i) => `déployer sur Vercel${i.prod ? ' en PRODUCTION' : ' (aperçu)'}`,
  dangerous: (i) => !!i.prod,
  async run(input, ctx) {
    const cmd = `npx --yes vercel deploy ${input.dir ? JSON.stringify(input.dir) : ''} --yes ${input.prod ? '--prod' : ''} --token "$VERCEL_TOKEN"`;
    return ctx.exec(cmd, 900_000);
  },
};

const deployNetlify = {
  name: 'deploy_netlify',
  kind: 'deploy',
  description: 'Déploie un dossier construit sur Netlify (brouillon par défaut, production si prod=true). Site : NETLIFY_SITE_ID ou paramètre site.',
  parameters: {
    type: 'object',
    properties: {
      dir: { type: 'string', description: 'Dossier à publier, ex. dist' },
      prod: { type: 'boolean' },
      site: { type: 'string', description: 'ID ou nom du site Netlify' },
    },
    required: ['dir'],
  },
  summarize: (i) => `déployer ${i.dir} sur Netlify${i.prod ? ' en PRODUCTION' : ' (brouillon)'}`,
  dangerous: (i) => !!i.prod,
  async run(input, ctx) {
    const cmd = `npx --yes netlify-cli deploy --dir ${JSON.stringify(input.dir)} ${input.prod ? '--prod' : ''} ${input.site ? `--site ${JSON.stringify(input.site)}` : ''}`;
    return ctx.exec(cmd, 900_000);
  },
};

export const CONNECTORS = [
  githubConnector,
  {
    id: 'vercel',
    name: 'Vercel',
    secret: 'VERCEL_TOKEN',
    help: 'Jeton : https://vercel.com/account/tokens',
    test: async (t) => `connecté en tant que ${(await getJson('https://api.vercel.com/v2/user', t)).user?.username}`,
    env: (t) => ({ VERCEL_TOKEN: t }),
    tools: [deployVercel],
  },
  {
    id: 'netlify',
    name: 'Netlify',
    secret: 'NETLIFY_AUTH_TOKEN',
    help: 'Jeton : https://app.netlify.com/user/applications#personal-access-tokens',
    test: async (t) => `connecté en tant que ${(await getJson('https://api.netlify.com/api/v1/user', t)).email || 'ok'}`,
    env: (t) => ({ NETLIFY_AUTH_TOKEN: t }),
    tools: [deployNetlify],
  },
  {
    id: 'supabase',
    name: 'Supabase',
    secret: 'SUPABASE_ACCESS_TOKEN',
    help: 'Jeton : https://supabase.com/dashboard/account/tokens (utilisé par « npx supabase … »)',
    test: async (t) => `${(await getJson('https://api.supabase.com/v1/projects', t)).length} projet(s) accessibles`,
    env: (t) => ({ SUPABASE_ACCESS_TOKEN: t }),
    tools: [],
  },
  {
    id: 'cloudflare',
    name: 'Cloudflare',
    secret: 'CLOUDFLARE_API_TOKEN',
    help: 'Jeton : https://dash.cloudflare.com/profile/api-tokens (utilisé par « npx wrangler … »)',
    test: async (t) => `jeton ${(await getJson('https://api.cloudflare.com/client/v4/user/tokens/verify', t)).result?.status}`,
    env: (t) => ({ CLOUDFLARE_API_TOKEN: t }),
    tools: [],
  },
  {
    id: 'npm',
    name: 'npm',
    secret: 'NPM_TOKEN',
    help: 'Jeton : https://www.npmjs.com/settings/~/tokens',
    test: async (t) => `connecté en tant que ${(await getJson('https://registry.npmjs.org/-/whoami', t)).username}`,
    env: (t) => ({ NPM_TOKEN: t }),
    tools: [],
  },
  // Fournisseurs de modèles (clés API des cerveaux)
  { id: 'anthropic', name: 'Anthropic (Claude)', secret: 'ANTHROPIC_API_KEY', help: 'Clé : https://platform.claude.com/settings/keys', model: true,
    test: async (t) => `${(await getJson('https://api.anthropic.com/v1/models', '', { 'x-api-key': t, 'anthropic-version': '2023-06-01' })).data?.length ?? 0} modèles` },
  { id: 'openai', name: 'OpenAI', secret: 'OPENAI_API_KEY', help: 'Clé : https://platform.openai.com/api-keys', model: true,
    test: async (t) => `${(await getJson('https://api.openai.com/v1/models', t)).data?.length ?? 0} modèles` },
  { id: 'google', name: 'Google Gemini', secret: 'GEMINI_API_KEY', help: 'Clé : https://aistudio.google.com/apikey', model: true,
    test: async (t) => `${(await getJson(`https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(t)}`, '')).models?.length ?? 0} modèles` },
  { id: 'openrouter', name: 'OpenRouter', secret: 'OPENROUTER_API_KEY', help: 'Clé : https://openrouter.ai/keys', model: true },
  { id: 'mistral', name: 'Mistral', secret: 'MISTRAL_API_KEY', help: 'Clé : https://console.mistral.ai/api-keys', model: true },
  { id: 'deepseek', name: 'DeepSeek', secret: 'DEEPSEEK_API_KEY', help: 'Clé : https://platform.deepseek.com/api_keys', model: true },
  { id: 'groq', name: 'Groq', secret: 'GROQ_API_KEY', help: 'Clé : https://console.groq.com/keys', model: true },
  { id: 'xai', name: 'xAI (Grok)', secret: 'XAI_API_KEY', help: 'Clé : https://console.x.ai', model: true },
];

export function getConnector(id) {
  return CONNECTORS.find((c) => c.id === id);
}

/** Connecteurs dont le jeton est disponible (env ou fichier). */
export function activeConnectors() {
  return CONNECTORS.filter((c) => getSecret(c.secret));
}

/** Variables d'environnement à injecter dans les commandes (git, vercel, supabase…). */
export function connectorEnv() {
  const env = {};
  for (const c of activeConnectors()) if (c.env) Object.assign(env, c.env(getSecret(c.secret)));
  return env;
}

/** Outils apportés par les connecteurs actifs. */
export function connectorTools() {
  return activeConnectors().flatMap((c) => c.tools || []);
}
