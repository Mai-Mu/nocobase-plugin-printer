import { createHmac, timingSafeEqual } from 'node:crypto';
import { McpIdentity, mcpServerName } from '../../common/mcp-identity';
import { inputSchema, toolDescription } from './label';

export const tool = {
  name: 'create_label_draft',
  title: '核对目标并创建标签草稿',
  description: [
    '先明确客户和环境。先仅传 operation=identify 和 target 核对服务端身份，不传标签内容。',
    '用户指定的目标、连接名称和返回身份必须一致。不可替换目标或回退到其他连接。',
    '生产环境须向用户展示目标和草稿信息并获得二次确认后，才能回传本次 productionChallenge。',
    '核对后传 operation=create、target、name、widthMm、heightMm 和 elements。',
    toolDescription,
  ].join(''),
  inputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['operation', 'target'],
    properties: {
      operation: {
        type: 'string',
        enum: ['identify', 'create'],
        description: 'identify 只读核对。create 写入模板库。',
      },
      target: {
        type: 'string',
        description: '用户指定的完整 MCP 连接名，例如 orchisky_printer_demoa_test。不可自动改成服务端返回的其他名称。',
      },
      productionConfirmation: {
        type: 'string',
        description: '仅在生产环境二次确认后传入该连接的 productionChallenge。',
      },
      ...inputSchema.properties,
    },
  },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
};

export function toolError(text: string) {
  return { isError: true, content: [{ type: 'text', text }] };
}

export function toolResult(result: object) {
  return { content: [{ type: 'text', text: JSON.stringify(result) }], structuredContent: result };
}

// 由 Skill 向用户确认意图。服务端验证的是同一密钥在当前目标上完成过近期核对，跨节点无需会话。
const lifetime = 5 * 60 * 1000;

function challenge(identity: McpIdentity, token: string, expires: number) {
  const signature = createHmac('sha256', token)
    .update(JSON.stringify(['printer-production', identity, expires]))
    .digest('base64url');
  return expires + '.' + signature;
}

export function identify(identity: McpIdentity, token: string) {
  return toolResult({
    identity,
    target: mcpServerName(identity),
    ...(identity.production && { productionChallenge: challenge(identity, token, Date.now() + lifetime) }),
  });
}

export function confirmed(identity: McpIdentity, token: string, value: unknown) {
  if (!identity.production) return value === undefined;
  if (typeof value !== 'string' || !/^\d{13}\.[A-Za-z0-9_-]{43}$/.test(value)) return false;
  const expires = Number(value.split('.')[0]);
  const now = Date.now();
  return (
    expires > now &&
    expires <= now + lifetime &&
    timingSafeEqual(Buffer.from(challenge(identity, token, expires)), Buffer.from(value))
  );
}
