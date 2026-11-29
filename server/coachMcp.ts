import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Request, Response } from 'express';
import {
  TOOL_DECLARATIONS,
  executeCoachTool,
  type CoachActionRecord,
  type CoachToolTraceItem,
} from './coach.js';

export interface ActiveCoachTurnContext {
  turnId: string;
  threadId: string;
  emit: (event: string, data: any) => void;
  toolTrace: CoachToolTraceItem[];
  proposedActions: CoachActionRecord[];
}

const activeTurnStack: ActiveCoachTurnContext[] = [];

export function pushActiveCoachTurn(ctx: ActiveCoachTurnContext): void {
  activeTurnStack.push(ctx);
}

export function popActiveCoachTurn(turnId: string): void {
  const idx = activeTurnStack.findIndex((c) => c.turnId === turnId);
  if (idx >= 0) {
    activeTurnStack.splice(idx, 1);
  }
}

function getCurrentTurnContext(): ActiveCoachTurnContext | null {
  return activeTurnStack.length > 0 ? activeTurnStack[activeTurnStack.length - 1] : null;
}

function normalizeJsonSchema(node: any): any {
  if (!node || typeof node !== 'object') return node;
  if (Array.isArray(node)) return node.map(normalizeJsonSchema);
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(node)) {
    if (k === 'type' && typeof v === 'string') {
      out[k] = v.toLowerCase();
    } else if (k === 'properties' && v && typeof v === 'object') {
      const props: Record<string, any> = {};
      for (const [pk, pv] of Object.entries(v)) {
        props[pk] = normalizeJsonSchema(pv);
      }
      out[k] = props;
    } else if (k === 'items' && v && typeof v === 'object') {
      out[k] = normalizeJsonSchema(v);
    } else {
      out[k] = v;
    }
  }
  return out;
}

function getMcpTools() {
  return TOOL_DECLARATIONS.map((decl) => {
    const schema = decl.parameters
      ? normalizeJsonSchema(decl.parameters)
      : { type: 'object', properties: {} };
    if (!schema.type) schema.type = 'object';
    if (!schema.properties) schema.properties = {};
    return {
      name: decl.name,
      description: decl.description || '',
      inputSchema: schema,
    };
  });
}

async function handleJsonRpcMessage(
  msg: any,
  req: Request,
  res: Response
): Promise<any | null> {
  if (!msg || typeof msg !== 'object') {
    return {
      jsonrpc: '2.0',
      id: null,
      error: { code: -32600, message: 'Invalid Request' },
    };
  }

  const { id, method, params } = msg;
  const isNotification = id === undefined || id === null;

  if (method === 'notifications/initialized' || method === 'notifications/cancelled') {
    return null;
  }

  if (method === 'initialize') {
    const sid = (req.headers['mcp-session-id'] as string) || `mcp_${crypto.randomBytes(8).toString('hex')}`;
    res.setHeader('Mcp-Session-Id', sid);
    return {
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: params?.protocolVersion || '2025-03-26',
        capabilities: { tools: {} },
        serverInfo: { name: 'biegatak-coach', version: '1.0.0' },
      },
    };
  }

  if (method === 'ping') {
    return { jsonrpc: '2.0', id, result: {} };
  }

  if (method === 'tools/list') {
    return {
      jsonrpc: '2.0',
      id,
      result: { tools: getMcpTools() },
    };
  }

  if (method === 'tools/call') {
    const toolName = String(params?.name || '');
    const toolArgs =
      params?.arguments && typeof params.arguments === 'object' ? params.arguments : {};
    const ctx = getCurrentTurnContext();
    const threadId = ctx?.threadId || 'external_agy';

    if (ctx) {
      ctx.emit('tool_start', { name: toolName, args: toolArgs });
    }

    try {
      const result = await executeCoachTool(toolName, toolArgs, threadId);
      const traceItem: CoachToolTraceItem = {
        name: toolName,
        args: toolArgs,
        summary: result.summary,
        ...(result.action ? { actionId: result.action.id } : {}),
      };
      if (ctx) {
        ctx.toolTrace.push(traceItem);
        if (result.action) ctx.proposedActions.push(result.action);
        ctx.emit('tool_done', { ...traceItem, action: result.action });
      }
      return {
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text: JSON.stringify(result.output) }],
        },
      };
    } catch (err: any) {
      const errMsg = err?.message || 'Tool execution failed';
      const traceItem: CoachToolTraceItem = {
        name: toolName,
        args: toolArgs,
        summary: `Error: ${errMsg}`,
      };
      if (ctx) {
        ctx.toolTrace.push(traceItem);
        ctx.emit('tool_done', traceItem);
      }
      return {
        jsonrpc: '2.0',
        id,
        result: {
          isError: true,
          content: [{ type: 'text', text: errMsg }],
        },
      };
    }
  }

  if (isNotification) return null;

  return {
    jsonrpc: '2.0',
    id,
    error: { code: -32601, message: `Method not found: ${method}` },
  };
}

export async function handleCoachMcpRequest(req: Request, res: Response): Promise<void> {
  if (req.method === 'DELETE') {
    res.status(204).end();
    return;
  }
  if (req.method === 'GET') {
    res.status(405).json({ error: 'SSE stream not supported; use POST JSON-RPC Streamable HTTP.' });
    return;
  }
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const body = req.body;
  if (Array.isArray(body)) {
    const replies: any[] = [];
    for (const item of body) {
      const r = await handleJsonRpcMessage(item, req, res);
      if (r !== null) replies.push(r);
    }
    if (replies.length === 0) {
      res.status(202).end();
      return;
    }
    res.json(replies);
    return;
  }

  const reply = await handleJsonRpcMessage(body, req, res);
  if (reply === null) {
    res.status(202).end();
    return;
  }
  res.json(reply);
}

export function ensureBiegatakMcpPlugin(port: number): void {
  try {
    const pluginDir = path.resolve(process.cwd(), '.agents', 'plugins', 'biegatak-coach');
    if (!fs.existsSync(pluginDir)) {
      fs.mkdirSync(pluginDir, { recursive: true });
    }
    const pluginJsonPath = path.join(pluginDir, 'plugin.json');
    if (!fs.existsSync(pluginJsonPath)) {
      fs.writeFileSync(pluginJsonPath, JSON.stringify({ name: 'biegatak-coach' }, null, 2) + '\n');
    }
    const mcpConfigPath = path.join(pluginDir, 'mcp_config.json');
    const desired = {
      mcpServers: {
        'biegatak-coach': {
          url: `http://127.0.0.1:${port}/api/coach/mcp`,
        },
      },
    };
    const desiredStr = JSON.stringify(desired, null, 2) + '\n';
    const currentStr = fs.existsSync(mcpConfigPath) ? fs.readFileSync(mcpConfigPath, 'utf8') : '';
    if (currentStr !== desiredStr) {
      fs.writeFileSync(mcpConfigPath, desiredStr);
    }
  } catch {
    // non-fatal if workspace is read-only
  }
}
