import { createHmac, timingSafeEqual } from 'node:crypto';
import { McpIdentity, mcpServerName } from '../../common/mcp-identity';
import { type compileDraft, inputSchema, toolDescription } from './label';

const target = {
  type: 'string',
  description: '用户指定的完整 MCP 连接名，例如 orchisky_printer_demoa_test。不可自动改成服务端返回的其他名称。',
};
const productionConfirmation = {
  type: 'string',
  description: '仅在生产环境二次确认后传入该连接的 productionChallenge。预览和保存都需校验。',
};
const instructions = [
  '先明确客户和环境。先仅向 create_label_draft 传 operation=identify 和 target 核对服务端身份，不传标签内容。',
  '用户指定的目标、连接名称和返回身份必须一致。不可替换目标或回退到其他连接。',
  '生产环境在发送布局前须向用户展示目标和草稿信息，获得二次确认后才能回传本次 productionChallenge。',
].join('');

export const previewTool = {
  name: 'preview_label_draft',
  title: '只读试排标签并返回 PNG',
  description: [
    instructions,
    '只在内存中试排，不保存。查看返回的 PNG，将它与对话里的原图比对，按 issues 和实际差异调整后再次预览。',
    'issues 的 element 和 other 为输入元素序号，从 1 开始。示例码只比较位置和外形。最终保存时复用该版布局与 previewId。',
    toolDescription,
  ].join(''),
  inputSchema: {
    ...inputSchema,
    required: ['target', ...inputSchema.required],
    properties: { target, productionConfirmation, ...inputSchema.properties },
  },
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
};

export const tool = {
  name: 'create_label_draft',
  title: '核对目标并创建标签草稿',
  description: [
    instructions,
    '先用 preview_label_draft 与原图比对并修正。只需预览时到此为止。',
    '保存时传 operation=create、target、name、widthMm、heightMm、elements 和最终 previewId。',
    '生成停用、未绑定打印类型的标签草稿，返回设计器链接。',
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
      target,
      productionConfirmation,
      previewId: {
        type: 'string',
        description: '保存已比对的版本时原样传入同一连接最终预览的标识。名称或版式变更后须重新预览。',
      },
      ...inputSchema.properties,
    },
  },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
};

// 不保留原文或截图。任一节点都能用当前连接和重新编译的静态版式核对预览。
export function previewId(identity: McpIdentity, token: string, draft: ReturnType<typeof compileDraft>) {
  return createHmac('sha256', token)
    .update(JSON.stringify(['printer-label-preview-v1', identity, draft.name, draft.template]))
    .digest('base64url');
}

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
