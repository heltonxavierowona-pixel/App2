// Types partagés du moteur (format interne commun à tous les fournisseurs).
export type Role = 'architect' | 'designer' | 'coder';
export const ROLES: Role[] = ['architect', 'designer', 'coder'];
export const ROLE_LABELS: Record<Role, string> = { architect: 'Architecte', designer: 'Designer', coder: 'Codeur' };

export type BrainConfig = { provider: string; model: string; effort?: string; baseURL?: string };
export type Brains = Record<Role, BrainConfig>;
export type PermissionMode = 'ask' | 'auto-edit' | 'auto';

export type TextBlock = { type: 'text'; text: string };
export type ToolCallBlock = { type: 'tool_call'; id: string; name: string; input: Record<string, unknown> };
export type ToolResultBlock = { type: 'tool_result'; id: string; name: string; content: string; isError?: boolean };
export type Block = TextBlock | ToolCallBlock | ToolResultBlock;
export type Message = { role: 'user' | 'assistant'; content: Block[]; raw?: unknown };

export type ToolDef = { name: string; description: string; parameters: JsonSchema };
export type JsonSchema = { type: 'object'; properties: Record<string, { type?: string; description?: string; enum?: string[] }>; required: string[] };

export type ChatResult = {
  content: Block[];
  stop: 'end' | 'tool_use' | 'max_tokens' | 'refusal';
  raw?: unknown;
  usage: { input: number; output: number };
  refusal?: string;
};

export type RunOptions = {
  planOnly?: boolean;
  skipDesign?: boolean;
  delivery?: 'none' | 'branch' | 'pr';
  reviewRounds?: number;
  coderMaxTurns?: number;
  verify?: boolean;
};
