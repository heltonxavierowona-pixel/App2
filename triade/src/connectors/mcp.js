// Client MCP (Model Context Protocol) minimal : connecte n'importe quel serveur MCP
// (stdio ou HTTP) et expose ses outils aux cerveaux sous le nom mcp__<serveur>__<outil>.
// Configuration identique à Claude Code :
//   "mcpServers": { "postgres": { "command": "npx", "args": ["-y", "@modelcontextprotocol/server-postgres", "postgres://…"] },
//                   "linear":   { "type": "http", "url": "https://mcp.linear.app/mcp", "headers": { "Authorization": "Bearer …" } } }
import { spawn } from 'node:child_process';
import readline from 'node:readline';

const PROTOCOL_VERSION = '2025-06-18';
const CLIENT_INFO = { name: 'triade', version: '0.1.0' };

function expandEnv(value) {
  return typeof value === 'string' ? value.replace(/\$\{(\w+)\}/g, (_, k) => process.env[k] ?? '') : value;
}

class StdioTransport {
  constructor(cfg) {
    this.proc = spawn(cfg.command, (cfg.args || []).map(expandEnv), {
      env: { ...process.env, ...Object.fromEntries(Object.entries(cfg.env || {}).map(([k, v]) => [k, expandEnv(v)])) },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    this.pending = new Map();
    this.stderr = '';
    this.proc.stderr.on('data', (d) => (this.stderr = (this.stderr + d).slice(-4000)));
    this.proc.on('exit', (code) => {
      for (const { reject } of this.pending.values()) reject(new Error(`Serveur MCP arrêté (code ${code}) ${this.stderr}`));
      this.pending.clear();
    });
    this.proc.on('error', (err) => {
      for (const { reject } of this.pending.values()) reject(err);
      this.pending.clear();
    });
    readline.createInterface({ input: this.proc.stdout }).on('line', (line) => {
      let msg;
      try {
        msg = JSON.parse(line);
      } catch {
        return;
      }
      if (msg.id != null && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result);
      }
    });
  }
  send(msg) {
    this.proc.stdin.write(JSON.stringify(msg) + '\n');
  }
  request(id, msg, timeoutMs) {
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`Délai MCP dépassé (${msg.method})`));
      }, timeoutMs);
      this.pending.set(id, {
        resolve: (v) => (clearTimeout(t), resolve(v)),
        reject: (e) => (clearTimeout(t), reject(e)),
      });
      this.send(msg);
    });
  }
  close() {
    this.proc.kill();
  }
}

class HttpTransport {
  constructor(cfg) {
    this.url = cfg.url;
    this.headers = Object.fromEntries(Object.entries(cfg.headers || {}).map(([k, v]) => [k, expandEnv(v)]));
    this.sessionId = null;
  }
  async post(msg, timeoutMs = 60_000) {
    const res = await fetch(this.url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        'MCP-Protocol-Version': PROTOCOL_VERSION,
        ...(this.sessionId ? { 'Mcp-Session-Id': this.sessionId } : {}),
        ...this.headers,
      },
      body: JSON.stringify(msg),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const sid = res.headers.get('mcp-session-id');
    if (sid) this.sessionId = sid;
    if (!res.ok && res.status !== 202) throw new Error(`MCP HTTP ${res.status} : ${(await res.text()).slice(0, 300)}`);
    return res;
  }
  send(msg) {
    this.post(msg).catch(() => {});
  }
  async request(id, msg, timeoutMs) {
    const res = await this.post(msg, timeoutMs);
    const type = res.headers.get('content-type') || '';
    const body = await res.text();
    let reply;
    if (type.includes('text/event-stream')) {
      for (const line of body.split('\n')) {
        if (!line.startsWith('data:')) continue;
        try {
          const m = JSON.parse(line.slice(5).trim());
          if (m.id === id) reply = m;
        } catch {
          /* ignore */
        }
      }
    } else reply = JSON.parse(body);
    if (!reply) throw new Error('Réponse MCP vide');
    if (reply.error) throw new Error(reply.error.message);
    return reply.result;
  }
  close() {}
}

export class McpClient {
  constructor(name, cfg) {
    this.name = name;
    this.cfg = cfg;
    this.nextId = 1;
    this.tools = [];
  }

  async connect() {
    this.transport = this.cfg.url || this.cfg.type === 'http' ? new HttpTransport(this.cfg) : new StdioTransport(this.cfg);
    await this.request('initialize', { protocolVersion: PROTOCOL_VERSION, capabilities: {}, clientInfo: CLIENT_INFO });
    this.transport.send({ jsonrpc: '2.0', method: 'notifications/initialized' });
    const tools = [];
    let cursor;
    do {
      const page = await this.request('tools/list', cursor ? { cursor } : {});
      tools.push(...(page.tools || []));
      cursor = page.nextCursor;
    } while (cursor);
    this.tools = tools;
    return this;
  }

  request(method, params, timeoutMs = 120_000) {
    const id = this.nextId++;
    return this.transport.request(id, { jsonrpc: '2.0', id, method, params }, timeoutMs);
  }

  async callTool(name, args) {
    const res = await this.request('tools/call', { name, arguments: args });
    const text = (res.content || [])
      .map((c) => (c.type === 'text' ? c.text : c.type === 'resource' ? c.resource?.text || '' : `[${c.type}]`))
      .join('\n');
    if (res.isError) throw new Error(text || 'Erreur de l’outil MCP');
    return text || JSON.stringify(res.structuredContent ?? res);
  }

  /** Outils au format Triade. Les outils MCP sont considérés « network » (confirmation demandée). */
  asTriadeTools() {
    return this.tools.map((t) => ({
      name: `mcp__${this.name}__${t.name}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64),
      kind: t.annotations?.readOnlyHint ? 'read' : 'network',
      description: `[MCP ${this.name}] ${t.description || t.name}`,
      parameters: t.inputSchema || { type: 'object', properties: {} },
      summarize: () => `MCP ${this.name} → ${t.name}`,
      run: (input) => this.callTool(t.name, input),
    }));
  }

  close() {
    this.transport?.close();
  }
}

/** Démarre tous les serveurs MCP configurés ; un serveur en échec n'empêche pas les autres. */
export async function startMcpServers(servers = {}, { onError } = {}) {
  const clients = [];
  await Promise.all(
    Object.entries(servers)
      .filter(([, cfg]) => !cfg.disabled)
      .map(async ([name, cfg]) => {
        try {
          clients.push(await new McpClient(name, cfg).connect());
        } catch (err) {
          onError?.(name, err);
        }
      }),
  );
  return clients;
}
