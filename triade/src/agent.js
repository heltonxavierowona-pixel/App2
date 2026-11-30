// Boucle d'agent commune à tous les fournisseurs :
// le modèle répond → s'il appelle des outils, on vérifie les permissions, on exécute,
// on renvoie tous les résultats dans un seul message → on recommence.
const MAX_RESULT = 40_000;

/** Validation légère des entrées d'outil (champs requis + types de premier niveau). */
export function validateInput(schema, input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return 'Entrée invalide : un objet JSON est attendu.';
  if ('__invalid_json' in input) return `JSON invalide : ${JSON.stringify({ INVALID_JSON: input.__invalid_json })}`;
  for (const key of schema?.required || []) {
    if (input[key] === undefined || input[key] === null) return `Paramètre requis manquant : ${key}`;
  }
  for (const [key, value] of Object.entries(input)) {
    const type = schema?.properties?.[key]?.type;
    if (!type || value === undefined || value === null) continue;
    const ok =
      type === 'string' ? typeof value === 'string'
      : type === 'integer' ? Number.isInteger(value)
      : type === 'number' ? typeof value === 'number'
      : type === 'boolean' ? typeof value === 'boolean'
      : type === 'array' ? Array.isArray(value)
      : type === 'object' ? typeof value === 'object'
      : true;
    if (!ok) return `Type incorrect pour ${key} : ${type} attendu.`;
  }
  return null;
}

function clip(text) {
  const s = typeof text === 'string' ? text : JSON.stringify(text);
  return s.length > MAX_RESULT ? `${s.slice(0, MAX_RESULT)}\n… (résultat tronqué à ${MAX_RESULT} caractères)` : s;
}

/**
 * @param {object} o
 * @param {{role: string, provider: object}} o.brain
 * @param {string} o.system
 * @param {Array} o.messages     conversation (modifiée en place, réutilisable pour les tours suivants)
 * @param {Array} o.tools        outils disponibles pour ce cerveau
 * @param {object} o.ctx         {root, env, permissions, changedFiles, exec, signal}
 * @param {number} [o.maxTurns]
 * @param {Function} [o.onEvent]
 */
export async function runAgent({ brain, system, messages, tools, ctx, maxTurns = 40, onEvent = () => {} }) {
  const byName = new Map(tools.map((t) => [t.name, t]));
  const defs = tools.map((t) => ({ name: t.name, description: t.description, parameters: t.parameters }));
  const usage = { input: 0, output: 0 };
  let finalText = '';

  for (let turn = 1; turn <= maxTurns; turn++) {
    if (ctx.signal?.aborted) throw new Error('Interrompu');
    onEvent({ role: brain.role, type: 'thinking' });
    const res = await brain.provider.chat({
      system,
      messages,
      tools: defs,
      onText: (delta) => onEvent({ role: brain.role, type: 'text_delta', text: delta }),
    });
    usage.input += res.usage?.input || 0;
    usage.output += res.usage?.output || 0;
    messages.push({ role: 'assistant', content: res.content, raw: res.raw });

    const text = res.content.filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim();
    if (text) finalText = text;
    onEvent({ role: brain.role, type: 'turn_end', text });
    onEvent({ role: brain.role, type: 'usage', usage: { ...usage } });

    if (res.stop === 'refusal') {
      onEvent({ role: brain.role, type: 'warning', text: `Le modèle a refusé : ${res.refusal}` });
      return { text: finalText || `(refus : ${res.refusal})`, usage, turns: turn, refused: true };
    }

    const calls = res.content.filter((b) => b.type === 'tool_call');
    if (!calls.length) return { text: finalText, usage, turns: turn };

    // Sortie coupée : les entrées d'outils peuvent être tronquées, on ne les exécute pas.
    if (res.stop === 'max_tokens') {
      messages.push({
        role: 'user',
        content: calls.map((c) => ({
          type: 'tool_result', id: c.id, name: c.name, isError: true,
          content: 'Réponse coupée (limite de tokens) : outil non exécuté. Recommencez en découpant (fichiers plus petits, edit_file).',
        })),
      });
      continue;
    }

    const results = [];
    for (const call of calls) {
      const tool = byName.get(call.name);
      const result = { type: 'tool_result', id: call.id, name: call.name, content: '', isError: false };
      try {
        if (!tool) throw new Error(`Outil inconnu : ${call.name}`);
        const invalid = validateInput(tool.parameters, call.input);
        if (invalid) throw new Error(invalid);
        const perm = await ctx.permissions.check(tool, call.input, brain.role);
        if (!perm.allowed) throw new Error(perm.reason);
        onEvent({ role: brain.role, type: 'tool_call', name: call.name, input: call.input, summary: tool.summarize?.(call.input) });
        result.content = clip(await tool.run(call.input, ctx));
      } catch (err) {
        result.isError = true;
        result.content = `Erreur : ${err.message}`;
      }
      onEvent({ role: brain.role, type: 'tool_result', name: call.name, isError: result.isError, content: result.content });
      results.push(result);
    }
    messages.push({ role: 'user', content: results });
  }

  onEvent({ role: brain.role, type: 'warning', text: `Limite de ${maxTurns} tours atteinte.` });
  return { text: finalText, usage, turns: maxTurns, truncated: true };
}
