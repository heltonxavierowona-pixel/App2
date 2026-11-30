// Fournisseur OpenAI + tous les services compatibles « Chat Completions »
// (OpenRouter, Mistral, DeepSeek, Groq, xAI, Ollama en local…).
import OpenAI from 'openai';
import { getSecret } from '../credentials.js';

/** Préréglages : provider -> URL + variable de clé. */
export const OPENAI_COMPATIBLE = {
  openai: { baseURL: undefined, keyEnv: 'OPENAI_API_KEY' },
  openrouter: { baseURL: 'https://openrouter.ai/api/v1', keyEnv: 'OPENROUTER_API_KEY' },
  mistral: { baseURL: 'https://api.mistral.ai/v1', keyEnv: 'MISTRAL_API_KEY' },
  deepseek: { baseURL: 'https://api.deepseek.com/v1', keyEnv: 'DEEPSEEK_API_KEY' },
  groq: { baseURL: 'https://api.groq.com/openai/v1', keyEnv: 'GROQ_API_KEY' },
  xai: { baseURL: 'https://api.x.ai/v1', keyEnv: 'XAI_API_KEY' },
  ollama: { baseURL: 'http://localhost:11434/v1', keyEnv: 'OLLAMA_API_KEY', noKey: true },
};

export class OpenAIProvider {
  constructor(cfg) {
    this.cfg = cfg;
    this.model = cfg.model;
    const preset = OPENAI_COMPATIBLE[cfg.provider] || OPENAI_COMPATIBLE.openai;
    const apiKey = getSecret(cfg.apiKeyEnv || preset.keyEnv) || (preset.noKey ? 'ollama' : undefined);
    if (!apiKey) {
      throw new Error(
        `Clé API manquante pour ${cfg.provider} : définissez ${cfg.apiKeyEnv || preset.keyEnv} ou lancez « triade connect ${cfg.provider} ».`,
      );
    }
    this.client = new OpenAI({ apiKey, baseURL: cfg.baseURL || preset.baseURL });
  }

  get label() {
    return `${this.cfg.provider}/${this.model}`;
  }

  toApiMessages(system, messages) {
    const out = [{ role: 'system', content: system }];
    for (const m of messages) {
      if (m.role === 'assistant') {
        const text = m.content.filter((b) => b.type === 'text').map((b) => b.text).join('\n');
        const calls = m.content.filter((b) => b.type === 'tool_call');
        out.push({
          role: 'assistant',
          content: text || null,
          ...(calls.length
            ? {
                tool_calls: calls.map((c) => ({
                  id: c.id,
                  type: 'function',
                  function: { name: c.name, arguments: JSON.stringify(c.input ?? {}) },
                })),
              }
            : {}),
        });
        continue;
      }
      // Utilisateur : les résultats d'outils deviennent des messages « tool ».
      const texts = [];
      for (const b of m.content) {
        if (b.type === 'tool_result') {
          out.push({ role: 'tool', tool_call_id: b.id, content: (b.isError ? 'ERREUR : ' : '') + b.content });
        } else if (b.type === 'text') texts.push(b.text);
      }
      if (texts.length) out.push({ role: 'user', content: texts.join('\n\n') });
    }
    return out;
  }

  async chat({ system, messages, tools = [], onText }) {
    const params = {
      model: this.model,
      messages: this.toApiMessages(system, messages),
      ...(tools.length
        ? {
            tools: tools.map((t) => ({
              type: 'function',
              function: { name: t.name, description: t.description, parameters: t.parameters },
            })),
          }
        : {}),
      ...(this.cfg.reasoningEffort ? { reasoning_effort: this.cfg.reasoningEffort } : {}),
      stream: true,
      stream_options: { include_usage: true },
    };

    const stream = await this.client.chat.completions.create(params);
    let text = '';
    let finish = null;
    let usage = {};
    const calls = new Map(); // index -> {id, name, args}
    for await (const chunk of stream) {
      if (chunk.usage) usage = chunk.usage;
      const choice = chunk.choices?.[0];
      if (!choice) continue;
      const d = choice.delta || {};
      if (d.content) {
        text += d.content;
        onText?.(d.content);
      }
      for (const tc of d.tool_calls || []) {
        const cur = calls.get(tc.index) || { id: '', name: '', args: '' };
        if (tc.id) cur.id = tc.id;
        if (tc.function?.name) cur.name += tc.function.name;
        if (tc.function?.arguments) cur.args += tc.function.arguments;
        calls.set(tc.index, cur);
      }
      if (choice.finish_reason) finish = choice.finish_reason;
    }

    const content = [];
    if (text) content.push({ type: 'text', text });
    for (const [i, c] of [...calls.entries()].sort((a, b) => a[0] - b[0])) {
      let input;
      try {
        input = c.args ? JSON.parse(c.args) : {};
      } catch {
        input = { __invalid_json: c.args };
      }
      content.push({ type: 'tool_call', id: c.id || `call_${i}`, name: c.name, input });
    }
    const hasCalls = content.some((b) => b.type === 'tool_call');
    const stop = finish === 'length' ? 'max_tokens' : finish === 'content_filter' ? 'refusal' : hasCalls ? 'tool_use' : 'end';
    return {
      content,
      stop,
      usage: { input: usage.prompt_tokens ?? 0, output: usage.completion_tokens ?? 0 },
      refusal: stop === 'refusal' ? 'filtre de contenu' : undefined,
    };
  }
}
