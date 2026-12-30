import fs from 'node:fs';
import {
  TOOL_DEFINITIONS,
  invokeTool,
} from './tools.js';
import type { BridgeContextOptions } from './dataLoader.js';

export interface JsonRpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

export interface JsonRpcResponse {
  jsonrpc: '2.0';
  id: string | number | null;
  result?: unknown;
  error?: {
    code: number;
    message: string;
    data?: unknown;
  };
}

const SERVER_INFO = {
  name: 'weishu-agent-bridge',
  version: '0.1.0',
};

const PROTOCOL_VERSION = '2024-11-05';

/**
 * Pure JSON-RPC 2.0 MCP request handler.
 * Returns `null` for notifications (requests without `id` or `notifications/*`).
 */
export function handleMcpRequest(
  request: JsonRpcRequest,
  ctxOptions?: BridgeContextOptions,
): JsonRpcResponse | null {
  const isNotification =
    request.id === undefined ||
    request.method.startsWith('notifications/');

  if (request.method === 'notifications/initialized' || request.method === 'notifications/cancelled') {
    return null;
  }

  const id = request.id ?? null;

  if (request.method === 'initialize') {
    const clientVersion =
      typeof request.params?.['protocolVersion'] === 'string'
        ? request.params['protocolVersion']
        : PROTOCOL_VERSION;
    return {
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: clientVersion,
        capabilities: {
          tools: {},
        },
        serverInfo: SERVER_INFO,
      },
    };
  }

  if (request.method === 'ping') {
    return {
      jsonrpc: '2.0',
      id,
      result: {},
    };
  }

  if (request.method === 'tools/list') {
    return {
      jsonrpc: '2.0',
      id,
      result: {
        tools: TOOL_DEFINITIONS.map((t) => ({
          name: t.name,
          description: t.description,
          inputSchema: t.inputSchema,
        })),
      },
    };
  }

  if (request.method === 'tools/call') {
    const params = request.params ?? {};
    const toolName = typeof params['name'] === 'string' ? params['name'] : '';
    const rawArgs = params['arguments'];
    const args =
      rawArgs && typeof rawArgs === 'object' && !Array.isArray(rawArgs)
        ? (rawArgs as Record<string, unknown>)
        : {};

    const exists = TOOL_DEFINITIONS.some((t) => t.name === toolName);
    if (!exists) {
      return {
        jsonrpc: '2.0',
        id,
        error: {
          code: -32602,
          message: `Unknown tool: ${toolName}`,
        },
      };
    }

    try {
      const output = invokeTool(toolName, args, ctxOptions);
      return {
        jsonrpc: '2.0',
        id,
        result: {
          content: [
            {
              type: 'text',
              text: JSON.stringify(output, null, 2),
            },
          ],
          isError: false,
        },
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return {
        jsonrpc: '2.0',
        id,
        result: {
          content: [
            {
              type: 'text',
              text: JSON.stringify({ error: message }),
            },
          ],
          isError: true,
        },
      };
    }
  }

  if (isNotification) {
    return null;
  }

  return {
    jsonrpc: '2.0',
    id,
    error: {
      code: -32601,
      message: `Method not found: ${request.method}`,
    },
  };
}

/**
 * Start a standard stdio JSON-RPC 2.0 MCP server.
 * Auto-detects both newline-delimited JSON (MCP stdio spec) and Content-Length framing.
 */
export function startMcpServer(ctxOptions?: BridgeContextOptions): void {
  let buffer = Buffer.alloc(0);
  let useContentLength = false;

  const writeResponse = (response: JsonRpcResponse) => {
    const payload = JSON.stringify(response);
    if (useContentLength) {
      const bytes = Buffer.byteLength(payload, 'utf8');
      process.stdout.write(`Content-Length: ${bytes}\r\n\r\n${payload}`);
    } else {
      process.stdout.write(`${payload}\n`);
    }
  };

  const dispatchMessage = (rawJson: string) => {
    const trimmed = rawJson.trim();
    if (!trimmed) return;
    let parsed: JsonRpcRequest;
    try {
      parsed = JSON.parse(trimmed) as JsonRpcRequest;
    } catch (err) {
      writeResponse({
        jsonrpc: '2.0',
        id: null,
        error: {
          code: -32700,
          message: `Parse error: ${err instanceof Error ? err.message : String(err)}`,
        },
      });
      return;
    }

    const response = handleMcpRequest(parsed, ctxOptions);
    if (response) {
      writeResponse(response);
    }
  };

  const processBuffer = () => {
    while (buffer.length > 0) {
      // Skip leading whitespace before checking framing mode
      const preview = buffer.toString('utf8', 0, Math.min(buffer.length, 64));
      if (/^Content-Length:/i.test(preview.trimStart())) {
        useContentLength = true;
        const headerEnd = buffer.indexOf('\r\n\r\n');
        if (headerEnd === -1) {
          return;
        }
        const headerText = buffer.toString('utf8', 0, headerEnd);
        const match = /Content-Length:\s*(\d+)/i.exec(headerText);
        if (!match) {
          buffer = buffer.subarray(headerEnd + 4);
          continue;
        }
        const contentLength = Number(match[1]);
        const totalLength = headerEnd + 4 + contentLength;
        if (buffer.length < totalLength) {
          return;
        }
        const body = buffer.toString('utf8', headerEnd + 4, totalLength);
        buffer = buffer.subarray(totalLength);
        dispatchMessage(body);
        continue;
      }

      // Newline-delimited JSON-RPC
      const newlineIdx = buffer.indexOf('\n');
      if (newlineIdx === -1) {
        return;
      }
      const line = buffer.toString('utf8', 0, newlineIdx);
      buffer = buffer.subarray(newlineIdx + 1);
      dispatchMessage(line);
    }
  };

  process.stdin.on('data', (chunk: Buffer | string) => {
    const buf = typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk;
    buffer = Buffer.concat([buffer, buf]);
    processBuffer();
  });

  process.stdin.on('end', () => {
    if (buffer.length > 0 && !useContentLength) {
      dispatchMessage(buffer.toString('utf8'));
      buffer = Buffer.alloc(0);
    }
  });

  process.stdin.resume();
}

function printUsage(): void {
  const usage = [
    'Usage:',
    '  weishu-bridge list',
    '  weishu-bridge call <toolName> [jsonArgs | --stdin]',
    '  weishu-bridge mcp',
    '',
    'Available tools:',
    ...TOOL_DEFINITIONS.map((t) => `  - ${t.name}`),
  ].join('\n');
  process.stderr.write(`${usage}\n`);
}

export async function runCli(
  argv: readonly string[],
  ctxOptions?: BridgeContextOptions,
): Promise<number> {
  const cmd = argv[0];

  if (!cmd || cmd === '-h' || cmd === '--help' || cmd === 'help') {
    printUsage();
    return 0;
  }

  if (cmd === 'list') {
    process.stdout.write(`${JSON.stringify(TOOL_DEFINITIONS, null, 2)}\n`);
    return 0;
  }

  if (cmd === 'mcp') {
    startMcpServer(ctxOptions);
    return 0;
  }

  if (cmd === 'call') {
    const toolName = argv[1];
    if (!toolName) {
      process.stderr.write('Error: Missing <toolName>. Run `weishu-bridge list` to inspect tools.\n');
      return 1;
    }

    let rawJson = argv[2];
    if (rawJson === '--stdin') {
      rawJson = fs.readFileSync(0, 'utf8');
    }

    let args: Record<string, unknown> = {};
    if (rawJson !== undefined && rawJson.trim().length > 0) {
      try {
        const parsed = JSON.parse(rawJson) as unknown;
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          process.stderr.write('Error: Tool arguments must be a JSON object.\n');
          return 1;
        }
        args = parsed as Record<string, unknown>;
      } catch (err) {
        process.stderr.write(
          `Error: Invalid JSON arguments: ${err instanceof Error ? err.message : String(err)}\n`,
        );
        return 1;
      }
    }

    try {
      const result = invokeTool(toolName, args, ctxOptions);
      process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
      return 0;
    } catch (err) {
      process.stderr.write(`Error: ${err instanceof Error ? err.message : String(err)}\n`);
      return 1;
    }
  }

  process.stderr.write(`Error: Unknown command "${cmd}".\n`);
  printUsage();
  return 1;
}
