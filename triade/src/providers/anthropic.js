// Fournisseur Anthropic (Claude) via le SDK officiel @anthropic-ai/sdk.
import Anthropic from '@anthropic-ai/sdk';
import { getSecret } from '../credentials.js';

// Modèles qui acceptent le paramètre serveur `fallbacks` (repli automatique en cas de refus).
const FALLBACK_MODELS = new Set([
  'claude-fable-5-2',
  'claude-fable-5-1',
  'claude-opus-5-5',
  'claude-opus-5',
  'claude-sonnet-5-5',
]);
const FALLBACK_BETA = 'server-side-fallback-2026-07-01';

export class AnthropicProvider {
  constructor(cfg) {
    this.cfg = cfg;
    this.model = cfg.model || 'claude-opus-5-5';
    const apiKey = getSecret(cfg.apiKeyEnv || 'ANTHROPIC_API_KEY') || undefined;
    // Sans clé explicite, le SDK résout lui-même ANTHROPIC_AUTH_TOKEN ou un profil `ant auth login`.
    this.client = new Anthropic({ ...(apiKey ? { apiKey } : {}), ...(cfg.baseURL ? { baseURL: cfg.baseURL } : {}) });
  }

  get label() {
    return `anthropic/${this.model}`;
  }

  toApiMessages(messages) {
    return messages.map((m) => {
      // Les réponses de l'assistant sont renvoyées telles quelles (blocs de réflexion compris).
      if (m.role === 'assistant' && m.raw) return { role: 'assistant', content: m.raw };
      return {
        role: m.role,
        content: m.content.map((b) => {
          if (b.type === 'text') return { type: 'text', text: b.text };
          if (b.type === 'tool_call') return { type: 'tool_use', id: b.id, name: b.name, input: b.input };
          if (b.type === 'tool_result')
            return { type: 'tool_result', tool_use_id: b.id, content: b.content, is_error: !!b.isError };
          throw new Error(`Bloc inconnu : ${b.type}`);
        }),
      };
    });
  }

  async chat({ system, messages, tools = [], onText }) {
    const params = {
      model: this.model,
      max_tokens: this.cfg.maxTokens || 64000,
      system,
      messages: this.toApiMessages(messages),
      thinking: { type: 'adaptive' },
      output_config: { effort: this.cfg.effort || 'high' },
      cache_control: { type: 'ephemeral' },
      ...(tools.length
        ? {
            tools: tools.map((t) => ({
              name: t.name,
              description: t.description,
              input_schema: t.parameters,
              eager_input_streaming: true,
            })),
          }
        : {}),
    };
    const useFallback = !this.cfg.baseURL && this.cfg.fallbacks !== false && FALLBACK_MODELS.has(this.model);
    if (useFallback) {
      params.betas = [FALLBACK_BETA];
      params.fallbacks = 'default';
    }

    let message;
    for (let attempt = 0; ; attempt++) {
      try {
        const stream = this.client.beta.messages.stream(params);
        if (onText) stream.on('text', (delta) => onText(delta));
        message = await stream.finalMessage();
        break;
      } catch (err) {
        // Avec eager_input_streaming, un JSON d'outil illisible lève une AnthropicError
        // (pas une APIError) : on relance. Les erreurs d'API (auth, quota…) remontent.
        const isJsonError = err instanceof Anthropic.AnthropicError && !(err instanceof Anthropic.APIError);
        if (isJsonError && attempt < 2) continue;
        throw err;
      }
    }

    const content = [];
    for (const block of message.content) {
      if (block.type === 'text') content.push({ type: 'text', text: block.text });
      else if (block.type === 'tool_use')
        content.push({ type: 'tool_call', id: block.id, name: block.name, input: block.input ?? {} });
    }
    const stop =
      message.stop_reason === 'tool_use'
        ? 'tool_use'
        : message.stop_reason === 'max_tokens'
          ? 'max_tokens'
          : message.stop_reason === 'refusal'
            ? 'refusal'
            : 'end';
    return {
      content,
      stop,
      raw: message.content,
      usage: { input: message.usage?.input_tokens ?? 0, output: message.usage?.output_tokens ?? 0 },
      refusal: stop === 'refusal' ? message.stop_details?.explanation || 'refus du modèle' : undefined,
    };
  }
}
