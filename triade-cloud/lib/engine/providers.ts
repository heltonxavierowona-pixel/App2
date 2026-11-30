// Fournisseurs de modèles (côté serveur uniquement, appelés depuis les étapes du workflow).
// Même logique que la version locale de Triade : un format interne commun, traduit pour chaque API.
import Anthropic from '@anthropic-ai/sdk';
import OpenAI from 'openai';
import { GoogleGenAI } from '@google/genai';
import type { BrainConfig, ChatResult, Message, ToolDef, Block } from './types';

/* eslint-disable @typescript-eslint/no-explicit-any */

export const OPENAI_COMPATIBLE: Record<string, { baseURL?: string }> = {
  openai: {},
  openrouter: { baseURL: 'https://openrouter.ai/api/v1' },
  mistral: { baseURL: 'https://api.mistral.ai/v1' },
  deepseek: { baseURL: 'https://api.deepseek.com/v1' },
  groq: { baseURL: 'https://api.groq.com/openai/v1' },
  xai: { baseURL: 'https://api.x.ai/v1' },
};

/** Clé secrète attendue pour chaque fournisseur (nom dans user_secrets). */
export function secretNameFor(provider: string): string {
  return provider === 'gemini' ? 'google' : provider;
}

export const PROVIDERS = ['anthropic', 'google', ...Object.keys(OPENAI_COMPATIBLE)];

type ChatArgs = { system: string; messages: Message[]; tools: ToolDef[]; onText?: (d: string) => void };

const FALLBACK_MODELS = new Set(['claude-fable-5-2', 'claude-fable-5-1', 'claude-opus-5-5', 'claude-opus-5', 'claude-sonnet-5-5']);

async function chatAnthropic(cfg: BrainConfig, apiKey: string, { system, messages, tools, onText }: ChatArgs): Promise<ChatResult> {
  const client = new Anthropic({ apiKey });
  const params: any = {
    model: cfg.model,
    max_tokens: 64000,
    system,
    messages: messages.map((m) =>
      m.role === 'assistant' && m.raw
        ? { role: 'assistant', content: m.raw }
        : {
            role: m.role,
            content: m.content.map((b) =>
              b.type === 'text'
                ? { type: 'text', text: b.text }
                : b.type === 'tool_call'
                  ? { type: 'tool_use', id: b.id, name: b.name, input: b.input }
                  : { type: 'tool_result', tool_use_id: b.id, content: b.content, is_error: !!b.isError },
            ),
          },
    ),
    thinking: { type: 'adaptive' },
    output_config: { effort: cfg.effort || 'high' },
    cache_control: { type: 'ephemeral' },
  };
  if (tools.length) params.tools = tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.parameters, eager_input_streaming: true }));
  if (FALLBACK_MODELS.has(cfg.model)) {
    params.betas = ['server-side-fallback-2026-07-01'];
    params.fallbacks = 'default';
  }
  let message: any;
  for (let attempt = 0; ; attempt++) {
    try {
      const stream = client.beta.messages.stream(params);
      if (onText) stream.on('text', (d: string) => onText(d));
      message = await stream.finalMessage();
      break;
    } catch (err) {
      // JSON d'outil illisible (eager_input_streaming) : on relance ; les erreurs d'API remontent.
      const jsonError = err instanceof Anthropic.AnthropicError && !(err instanceof Anthropic.APIError);
      if (jsonError && attempt < 2) continue;
      throw err;
    }
  }
  const content: Block[] = [];
  for (const b of message.content) {
    if (b.type === 'text') content.push({ type: 'text', text: b.text });
    else if (b.type === 'tool_use') content.push({ type: 'tool_call', id: b.id, name: b.name, input: b.input ?? {} });
  }
  const sr = message.stop_reason;
  const stop = sr === 'tool_use' ? 'tool_use' : sr === 'max_tokens' ? 'max_tokens' : sr === 'refusal' ? 'refusal' : 'end';
  return {
    content,
    stop,
    raw: message.content,
    usage: { input: message.usage?.input_tokens ?? 0, output: message.usage?.output_tokens ?? 0 },
    refusal: stop === 'refusal' ? message.stop_details?.explanation || 'refus du modèle' : undefined,
  };
}

async function chatOpenAI(cfg: BrainConfig, apiKey: string, { system, messages, tools, onText }: ChatArgs): Promise<ChatResult> {
  const client = new OpenAI({ apiKey, baseURL: cfg.baseURL || OPENAI_COMPATIBLE[cfg.provider]?.baseURL });
  const out: any[] = [{ role: 'system', content: system }];
  for (const m of messages) {
    if (m.role === 'assistant') {
      const text = m.content.filter((b) => b.type === 'text').map((b: any) => b.text).join('\n');
      const calls = m.content.filter((b) => b.type === 'tool_call') as any[];
      out.push({
        role: 'assistant',
        content: text || null,
        ...(calls.length ? { tool_calls: calls.map((c) => ({ id: c.id, type: 'function', function: { name: c.name, arguments: JSON.stringify(c.input ?? {}) } })) } : {}),
      });
      continue;
    }
    const texts: string[] = [];
    for (const b of m.content) {
      if (b.type === 'tool_result') out.push({ role: 'tool', tool_call_id: b.id, content: (b.isError ? 'ERREUR : ' : '') + b.content });
      else if (b.type === 'text') texts.push(b.text);
    }
    if (texts.length) out.push({ role: 'user', content: texts.join('\n\n') });
  }
  const stream: any = await client.chat.completions.create({
    model: cfg.model,
    messages: out,
    ...(tools.length ? { tools: tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.parameters } })) } : {}),
    stream: true,
    stream_options: { include_usage: true },
  } as any);
  let text = '';
  let finish: string | null = null;
  let usage: any = {};
  const calls = new Map<number, { id: string; name: string; args: string }>();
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
  const content: Block[] = [];
  if (text) content.push({ type: 'text', text });
  for (const [i, c] of [...calls.entries()].sort((a, b) => a[0] - b[0])) {
    let input: Record<string, unknown>;
    try {
      input = c.args ? JSON.parse(c.args) : {};
    } catch {
      input = { __invalid_json: c.args };
    }
    content.push({ type: 'tool_call', id: c.id || `call_${i}`, name: c.name, input });
  }
  const hasCalls = content.some((b) => b.type === 'tool_call');
  const stop = finish === 'length' ? 'max_tokens' : finish === 'content_filter' ? 'refusal' : hasCalls ? 'tool_use' : 'end';
  return { content, stop, usage: { input: usage.prompt_tokens ?? 0, output: usage.completion_tokens ?? 0 }, refusal: stop === 'refusal' ? 'filtre de contenu' : undefined };
}

async function chatGemini(cfg: BrainConfig, apiKey: string, { system, messages, tools, onText }: ChatArgs): Promise<ChatResult> {
  const client = new GoogleGenAI({ apiKey });
  const contents = messages.map((m) =>
    m.role === 'assistant' && m.raw
      ? { role: 'model', parts: m.raw as any[] }
      : {
          role: m.role === 'assistant' ? 'model' : 'user',
          parts: m.content.map((b) =>
            b.type === 'text'
              ? { text: b.text }
              : b.type === 'tool_call'
                ? { functionCall: { id: b.id, name: b.name, args: b.input } }
                : { functionResponse: { id: b.id, name: b.name, response: b.isError ? { error: b.content } : { output: b.content } } },
          ),
        },
  );
  const stream = await client.models.generateContentStream({
    model: cfg.model,
    contents: contents as any,
    config: {
      systemInstruction: system,
      ...(tools.length ? { tools: [{ functionDeclarations: tools.map((t) => ({ name: t.name, description: t.description, parametersJsonSchema: t.parameters })) }] } : {}),
    },
  });
  const parts: any[] = [];
  let finish: string | null = null;
  let usage: any = {};
  for await (const chunk of stream as any) {
    const cand = chunk.candidates?.[0];
    if (chunk.usageMetadata) usage = chunk.usageMetadata;
    if (cand?.finishReason) finish = cand.finishReason;
    for (const p of cand?.content?.parts || []) {
      parts.push(p);
      if (p.text && !p.thought) onText?.(p.text);
    }
  }
  const merged: any[] = [];
  const plain = (x: any) => x && typeof x.text === 'string' && !x.thought && !x.thoughtSignature && Object.keys(x).length === 1;
  for (const p of parts) {
    const last = merged[merged.length - 1];
    if (plain(p) && plain(last)) last.text += p.text;
    else merged.push({ ...p });
  }
  const content: Block[] = [];
  let n = 0;
  for (const p of merged) {
    if (p.text && !p.thought) content.push({ type: 'text', text: p.text });
    if (p.functionCall) {
      const id = p.functionCall.id || `gcall_${n++}_${Math.random().toString(36).slice(2, 8)}`;
      p.functionCall.id = id;
      content.push({ type: 'tool_call', id, name: p.functionCall.name, input: p.functionCall.args || {} });
    }
  }
  const hasCalls = content.some((b) => b.type === 'tool_call');
  const stop = finish === 'MAX_TOKENS' ? 'max_tokens' : ['SAFETY', 'PROHIBITED_CONTENT', 'BLOCKLIST', 'SPII'].includes(finish || '') ? 'refusal' : hasCalls ? 'tool_use' : 'end';
  return { content, stop, raw: merged, usage: { input: usage.promptTokenCount ?? 0, output: usage.candidatesTokenCount ?? 0 }, refusal: stop === 'refusal' ? `bloqué (${finish})` : undefined };
}

export async function chat(cfg: BrainConfig, apiKey: string, args: ChatArgs): Promise<ChatResult> {
  if (cfg.provider === 'anthropic') return chatAnthropic(cfg, apiKey, args);
  if (cfg.provider === 'google' || cfg.provider === 'gemini') return chatGemini(cfg, apiKey, args);
  if (OPENAI_COMPATIBLE[cfg.provider] || cfg.baseURL) return chatOpenAI(cfg, apiKey, args);
  throw new Error(`Fournisseur inconnu : ${cfg.provider}`);
}
