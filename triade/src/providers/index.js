import { AnthropicProvider } from './anthropic.js';
import { OpenAIProvider, OPENAI_COMPATIBLE } from './openai.js';
import { GeminiProvider } from './gemini.js';
import { MockProvider } from './mock.js';

export const PROVIDERS = ['anthropic', 'google', ...Object.keys(OPENAI_COMPATIBLE), 'mock'];

/** Crée le client d'un cerveau à partir de sa config {provider, model, ...}. */
export function createProvider(brainCfg) {
  const p = brainCfg.provider;
  if (p === 'anthropic') return new AnthropicProvider(brainCfg);
  if (p === 'google' || p === 'gemini') return new GeminiProvider(brainCfg);
  if (p === 'mock') return new MockProvider(brainCfg);
  if (OPENAI_COMPATIBLE[p] || brainCfg.baseURL) return new OpenAIProvider(brainCfg);
  throw new Error(`Fournisseur inconnu : « ${p} ». Disponibles : ${PROVIDERS.join(', ')}`);
}
