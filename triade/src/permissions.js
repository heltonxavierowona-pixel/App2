// Contrôle des permissions, à la manière de Claude Code.
//   read            → toujours autorisé
//   write           → autorisé en « auto-edit » et « auto », sinon demandé
//   exec / network  → autorisé en « auto » (sauf commande dangereuse), sinon demandé
//   deploy          → comme exec ; un déploiement en production est toujours demandé
export const MODES = ['ask', 'auto-edit', 'auto'];

export class Permissions {
  /**
   * @param {string} mode
   * @param {(question: string) => Promise<'y'|'n'|'a'>} [prompt] demande à l'utilisateur ; absent = non interactif
   */
  constructor(mode = 'ask', prompt) {
    if (!MODES.includes(mode)) throw new Error(`Mode de permission inconnu : ${mode} (${MODES.join(', ')})`);
    this.mode = mode;
    this.prompt = prompt;
    this.alwaysAllowed = new Set();
  }

  needsApproval(tool, input) {
    const kind = tool.kind || 'exec';
    if (kind === 'read') return false;
    const dangerous = tool.dangerous?.(input) ?? false;
    if (dangerous) return true;
    if (this.alwaysAllowed.has(tool.name)) return false;
    if (kind === 'write') return this.mode === 'ask';
    return this.mode !== 'auto';
  }

  /** @returns {Promise<{allowed: boolean, reason?: string}>} */
  async check(tool, input, who = '') {
    if (!this.needsApproval(tool, input)) return { allowed: true };
    if (!this.prompt) {
      return {
        allowed: false,
        reason: `Action refusée (mode non interactif « ${this.mode} ») : relancez avec --mode auto-edit ou --mode auto.`,
      };
    }
    const summary = tool.summarize ? tool.summarize(input) : `${tool.name} ${JSON.stringify(input).slice(0, 200)}`;
    const dangerous = tool.dangerous?.(input) ?? false;
    const answer = await this.prompt(`${who ? `[${who}] ` : ''}${dangerous ? '⚠️  ' : ''}${summary}`, { dangerous });
    if (answer === 'a' && !dangerous) this.alwaysAllowed.add(tool.name);
    if (answer === 'y' || answer === 'a') return { allowed: true };
    return { allowed: false, reason: "L'utilisateur a refusé cette action. Proposez une alternative ou demandez-lui comment procéder." };
  }
}
