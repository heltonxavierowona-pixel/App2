// Fournisseur Google Gemini via le SDK officiel @google/genai.
import { GoogleGenAI } from '@google/genai';
import { getSecret } from '../credentials.js';

export class GeminiProvider {
  constructor(cfg) {
    this.cfg = cfg;
    this.model = cfg.model || 'gemini-2.5-pro';
    const apiKey = getSecret(cfg.apiKeyEnv || 'GEMINI_API_KEY') || getSecret('GOOGLE_API_KEY');
    if (!apiKey) {
      throw new Error('Clé API manquante pour Google : définissez GEMINI_API_KEY ou lancez « triade connect google ».');
    }
    this.client = new GoogleGenAI({ apiKey });
  }

  get label() {
    return `google/${this.model}`;
  }

  toContents(messages) {
    return messages.map((m) => {
      // On renvoie les « parts » brutes (avec leurs thoughtSignature) quand on les a.
      if (m.role === 'assistant' && m.raw) return { role: 'model', parts: m.raw };
      return {
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: m.content.map((b) => {
          if (b.type === 'text') return { text: b.text };
          if (b.type === 'tool_call') return { functionCall: { id: b.id, name: b.name, args: b.input } };
          if (b.type === 'tool_result')
            return {
              functionResponse: {
                id: b.id,
                name: b.name,
                response: b.isError ? { error: b.content } : { output: b.content },
              },
            };
          throw new Error(`Bloc inconnu : ${b.type}`);
        }),
      };
    });
  }

  async chat({ system, messages, tools = [], onText }) {
    const stream = await this.client.models.generateContentStream({
      model: this.model,
      contents: this.toContents(messages),
      config: {
        systemInstruction: system,
        ...(tools.length
          ? {
              tools: [
                {
                  functionDeclarations: tools.map((t) => ({
                    name: t.name,
                    description: t.description,
                    parametersJsonSchema: t.parameters,
                  })),
                },
              ],
            }
          : {}),
      },
    });

    const parts = [];
    let finish = null;
    let usage = {};
    for await (const chunk of stream) {
      const cand = chunk.candidates?.[0];
      if (chunk.usageMetadata) usage = chunk.usageMetadata;
      if (cand?.finishReason) finish = cand.finishReason;
      for (const p of cand?.content?.parts || []) {
        parts.push(p);
        if (p.text && !p.thought) onText?.(p.text);
      }
    }

    // Fusionne les fragments de texte consécutifs (en gardant les autres parts intactes).
    const merged = [];
    for (const p of parts) {
      const last = merged[merged.length - 1];
      const plain = (x) => x && typeof x.text === 'string' && !x.thought && !x.thoughtSignature && Object.keys(x).length === 1;
      if (plain(p) && plain(last)) last.text += p.text;
      else merged.push({ ...p });
    }

    const content = [];
    let n = 0;
    for (const p of merged) {
      if (p.text && !p.thought) content.push({ type: 'text', text: p.text });
      if (p.functionCall) {
        const id = p.functionCall.id || `gcall_${Date.now()}_${n++}`;
        p.functionCall.id = id;
        content.push({ type: 'tool_call', id, name: p.functionCall.name, input: p.functionCall.args || {} });
      }
    }
    const hasCalls = content.some((b) => b.type === 'tool_call');
    const stop =
      finish === 'MAX_TOKENS'
        ? 'max_tokens'
        : ['SAFETY', 'PROHIBITED_CONTENT', 'BLOCKLIST', 'SPII'].includes(finish)
          ? 'refusal'
          : hasCalls
            ? 'tool_use'
            : 'end';
    return {
      content,
      stop,
      raw: merged,
      usage: { input: usage.promptTokenCount ?? 0, output: usage.candidatesTokenCount ?? 0 },
      refusal: stop === 'refusal' ? `bloqué (${finish})` : undefined,
    };
  }
}
