// Fournisseur factice, sans réseau : rejoue un script de réponses.
// Sert aux tests et à la démo (`provider: "mock"`).
export class MockProvider {
  /**
   * @param {object} cfg
   * @param {Array<object|function>} [cfg.script] réponses successives ; une fonction reçoit
   *        ({system, messages, tools}) et renvoie {text?, calls?: [{name, input}]}.
   */
  constructor(cfg = {}) {
    this.cfg = cfg;
    this.model = cfg.model || 'mock';
    this.script = cfg.script ? [...cfg.script] : null;
    this.calls = [];
  }

  get label() {
    return `mock/${this.model}`;
  }

  async chat(req) {
    this.calls.push(req);
    let step = this.script ? this.script.shift() : null;
    if (typeof step === 'function') step = step(req);
    if (!step) step = { text: `[${this.model}] Terminé.\n\n\`\`\`json\n{"approved": true, "issues": []}\n\`\`\`` };
    const content = [];
    if (step.text) {
      content.push({ type: 'text', text: step.text });
      if (this.cfg.delayMs) {
        // Démo : simule l'écriture progressive du modèle.
        for (const word of step.text.match(/\S+\s*/g) || []) {
          req.onText?.(word);
          await new Promise((r) => setTimeout(r, this.cfg.delayMs));
        }
      } else req.onText?.(step.text);
    }
    (step.calls || []).forEach((c, i) =>
      content.push({ type: 'tool_call', id: `mock_${this.calls.length}_${i}`, name: c.name, input: c.input || {} }),
    );
    return {
      content,
      stop: content.some((b) => b.type === 'tool_call') ? 'tool_use' : 'end',
      usage: { input: 0, output: 0 },
    };
  }
}
