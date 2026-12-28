import type { Context, Next } from '@nocobase/actions';
import { mcpServerName, McpIdentity } from '../../common/mcp-identity';
import { checkMcpPage } from '../actions/access';
import { authenticateMcp } from './keys';
import type { RenderQueue } from '../render-queue';
import { confirmed, identify, previewTool, tool, toolError } from './target';
import { createLabelDraft } from './drafts';
import { previewLabelDraft } from './preview';

// Streamable HTTP 的无会话 JSON 模式。只提供单次工具调用，不保持 SSE 或进程内连接状态。
const legacy = ['2025-11-25', '2025-06-18', '2025-03-26'];
const modern = '2026-07-28';
const supportedVersions = [modern, ...legacy];
const capabilities = { tools: {} };
const maxBytes = 1024 * 1024;
const object = (value: unknown): value is Record<string, any> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

function reject(ctx: Context, status: number, code: number, message: string, id: unknown = null, data?: unknown) {
  ctx.status = status;
  ctx.body = { jsonrpc: '2.0', id, error: { code, message, ...(data && { data }) } };
}

async function readMessage(ctx: Context) {
  if (!ctx.is('application/json')) return reject(ctx, 415, -32600, '请使用 application/json。');
  if (!ctx.accepts('application/json')) return reject(ctx, 406, -32600, '客户端需接受 JSON 响应。');
  const chunks: Buffer[] = [];
  let size = 0;
  // 小幅超限时读完并丢弃余下的字节，防止客户端只收到连接重置。超过两倍上限则立即拒绝。
  const tooLarge = () => reject(ctx, 413, -32600, '请求超过 1 MiB。');
  if (ctx.request.length > 2 * maxBytes) return tooLarge();
  for await (const chunk of ctx.req.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > 2 * maxBytes) {
      ctx.req.resume();
      return tooLarge();
    }
    if (size <= maxBytes) chunks.push(chunk);
  }
  if (size > maxBytes) return tooLarge();
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    return reject(ctx, 400, -32700, 'JSON 解析失败。');
  }
}

async function runTool(
  ctx: Context,
  identity: McpIdentity,
  token: string,
  params: { name: string; arguments?: unknown },
  renderer: RenderQueue,
) {
  const { name, arguments: args } = params;
  const preview = name === previewTool.name;
  if (!object(args)) return toolError('缺少工具参数。');
  const { operation, target, productionConfirmation, previewId, ...layout } = args;
  if (target !== mcpServerName(identity)) {
    return toolError('客户或环境不匹配，已阻止导入。请核对所选连接，不要自动切换目标。');
  }
  if (preview && (operation !== undefined || previewId !== undefined)) {
    return toolError('只读预览不接受 operation 或 previewId。请提交完整静态布局。');
  }
  if (!preview && operation === 'identify') {
    if (productionConfirmation !== undefined || previewId !== undefined || Object.keys(layout).length) {
      return toolError('核对目标时只传 operation 和 target，不发送标签内容。');
    }
    return identify(identity, token);
  }
  if (!preview && operation !== 'create') return toolError('请指定 identify 或 create。');
  if (!confirmed(identity, token, productionConfirmation)) {
    return toolError(
      identity.production
        ? '请重新核对生产目标，获得用户二次确认后，在 5 分钟内提交本次确认值。'
        : '非生产环境不能携带生产确认值，请重新核对客户和环境。',
    );
  }
  if (preview) return previewLabelDraft(ctx, identity, token, layout, renderer);
  return createLabelDraft(ctx, identity, token, layout, previewId);
}

async function dispatch(ctx: Context, identity: McpIdentity, token: string, msg: unknown, renderer: RenderQueue) {
  if (
    !object(msg) ||
    msg.jsonrpc !== '2.0' ||
    typeof msg.method !== 'string' ||
    (msg.params !== undefined && !object(msg.params)) ||
    'result' in msg ||
    'error' in msg
  ) {
    return reject(ctx, 400, -32600, '无效的 JSON-RPC 请求。');
  }
  const { id, method, params = {} } = msg;
  const title = `${identity.customerName} / ${identity.environmentName}${identity.production ? '（生产）' : ''}`;
  const serverInfo = { name: mcpServerName(identity), title, version: '2.1.0' };
  if (id === undefined && method.startsWith('notifications/')) {
    ctx.status = 202;
    return;
  }
  if (typeof id !== 'string' && !Number.isSafeInteger(id)) return reject(ctx, 400, -32600, '缺少有效的请求 ID。');
  const header = ctx.get('MCP-Protocol-Version');
  const declared = params._meta?.['io.modelcontextprotocol/protocolVersion'];
  const version = declared ?? header;
  if (version && !supportedVersions.includes(version)) {
    return reject(ctx, 400, -32022, '不支持该协议版本。', id, { supported: supportedVersions, requested: version });
  }
  if (
    version === modern &&
    (header !== declared ||
      ctx.get('Mcp-Method') !== method ||
      (method === 'tools/call' && ctx.get('Mcp-Name') !== params.name))
  ) {
    return reject(ctx, 400, -32020, 'MCP 请求头与正文不一致。', id);
  }
  function respond(result: object) {
    const meta =
      version === modern ? { resultType: 'complete', _meta: { 'io.modelcontextprotocol/serverInfo': serverInfo } } : {};
    ctx.body = { jsonrpc: '2.0', id, result: { ...meta, ...result } };
  }
  const cache = version === modern ? { cacheScope: 'private', ttlMs: 0 } : {};
  switch (method) {
    case 'initialize':
      return respond({
        protocolVersion: legacy.includes(params.protocolVersion) ? params.protocolVersion : legacy[0],
        capabilities,
        serverInfo,
        instructions: tool.description,
      });
    case 'server/discover':
      return respond({ ...cache, supportedVersions, capabilities, instructions: tool.description });
    case 'ping':
      return respond({});
    case 'tools/list':
      return respond({
        ...cache,
        tools: [tool, previewTool].map((item) => ({ ...item, title: title + ' · ' + item.title })),
      });
    case 'tools/call':
      if (params.name !== tool.name && params.name !== previewTool.name)
        return reject(ctx, 200, -32602, '没有此工具。', id);
      return respond(await runTool(ctx, identity, token, params, renderer));
    default:
      return reject(ctx, 200, -32601, '没有此方法。', id);
  }
}

export function printerMcp(renderer: RenderQueue, prefix = '') {
  const path = prefix.replace(/\/+$/, '') + '/printer:mcp';
  return async (ctx: Context, next: Next) => {
    if (ctx.path !== path) return next();
    ctx.set('Cache-Control', 'no-store');
    ctx.state.redactBody = true;
    if (ctx.method !== 'POST') {
      ctx.set('Allow', 'POST');
      ctx.status = 405;
      return;
    }
    let msg: unknown;
    try {
      const bearer = /^Bearer ([a-zA-Z0-9_-]+)$/i.exec(ctx.get('Authorization'));
      const target = bearer && (await authenticateMcp(ctx, bearer[1]));
      if (!target) {
        ctx.set('WWW-Authenticate', 'Bearer realm="orchisky_printer"');
        return reject(ctx, 401, -32001, '请检查 MCP 开关、实例身份、个人密钥和管理员权限。');
      }
      if (ctx.query.printerTarget !== mcpServerName(target.identity)) {
        return reject(ctx, 403, -32001, '连接目标缺失或不匹配，请重新复制目标实例的 MCP 配置。');
      }
      const origin = ctx.get('Origin');
      if (origin && origin !== new URL(target.pageUrl).origin) return reject(ctx, 403, -32001, '来源不匹配。');
      await checkMcpPage(ctx, target.pageUid, target.blockUid);
      msg = await readMessage(ctx);
      if (msg !== undefined) await dispatch(ctx, target.identity, bearer[1], msg, renderer);
    } catch (error) {
      if (error.status === 403) return reject(ctx, 403, -32001, '打印页面、目标或密钥已变更，请重新核对连接。');
      ctx.logger?.error?.('打印插件 MCP 请求处理失败', { name: error.name, reqId: ctx.reqId });
      return reject(ctx, 500, -32603, '处理草稿失败，请用相同参数重试。', object(msg) ? msg.id : null);
    }
  };
}
