import { createHash } from 'node:crypto';
import type { Context } from '@nocobase/actions';
import { withTransaction } from '@orchisky/core';
import { McpIdentity, mcpServerName, sameMcpTarget } from '../../common/mcp-identity';
import { checkMcpPage, denyAccess } from '../actions/access';
import { insertLabelDraft } from '../actions/templates';
import { options } from '../actions/validation';
import { mcpTables, tables } from '../tables';
import { compileDraft } from './label';
import { authenticateMcp } from './keys';
import { previewId, toolError, toolResult } from './target';

type Draft = ReturnType<typeof compileDraft>;

async function existing(ctx: Context, draftKey: string) {
  const receipt = await ctx.db.getRepository(mcpTables.drafts).findOne({
    ...options(ctx),
    filterByTk: draftKey,
  });
  if (!receipt) return;
  const template = await ctx.db.getRepository(tables.template).findOne({
    ...options(ctx),
    filterByTk: receipt.get('templateId'),
    fields: ['id', 'code', 'name', 'version'],
  });
  return template?.toJSON();
}

async function save(ctx: Context, draft: Draft, identity: McpIdentity, token: string) {
  const { name, template } = draft;
  const draftKey = createHash('sha256')
    .update(JSON.stringify([mcpServerName(identity), name, template]))
    .digest('hex');
  let saved: { id: number | string; name: string; code: string; version: number };
  let target: NonNullable<Awaited<ReturnType<typeof authenticateMcp>>>;
  const persist = withTransaction(async (current, next) => {
    // 在获取请求体期间，管理员可能已关闭服务、切换身份或撤销密钥。
    target = await authenticateMcp(current, token);
    if (!target || !sameMcpTarget(identity, target.identity)) denyAccess(current);
    await checkMcpPage(current, target.pageUid, target.blockUid);
    saved = await existing(current, draftKey);
    if (!saved) {
      saved = await insertLabelDraft(current, name, template);
      await current.db.getRepository(mcpTables.drafts).create({
        ...options(current),
        values: { draftKey, templateId: saved.id },
      });
    }
    await next();
  });
  try {
    await persist(ctx, async () => {});
  } catch (error) {
    // 多个节点同时收到同一个请求时，主键冲突会回滚本次新建的模板。只读取已提交的结果。
    if (error?.name !== 'SequelizeUniqueConstraintError') throw error;
    saved = await existing(ctx, draftKey);
    if (!saved) throw error;
  }
  return { saved, target };
}

export async function createLabelDraft(
  ctx: Context,
  identity: McpIdentity,
  token: string,
  args: unknown,
  reviewed?: unknown,
) {
  let draft: Draft;
  try {
    draft = compileDraft(args);
  } catch (error) {
    return toolError(error.message);
  }
  // 旧客户端可直接创建。携带预览标识时必须与最终版式一致，禁止静默降级。
  if (reviewed !== undefined && reviewed !== previewId(identity, token, draft)) {
    return toolError('预览与当前连接、名称或版式不一致。请在本连接重新预览并比对，不要移除 previewId 重试。');
  }
  const { saved, target } = await save(ctx, draft, identity, token);
  const url = new URL(target.pageUrl);
  // 登录跳转会保留第一个查询参数。将区块和模板放在一起，避免重定向丢失目标。
  const params = new URLSearchParams({ printerDraft: JSON.stringify([target.blockUid, saved.code]) });
  if (url.hash.startsWith('#/')) url.hash += '?' + params;
  else url.search = params.toString();
  if (saved.version > 1) draft.warnings.push('此草稿已编辑，已保留现有版本。元素数为首次导入时的数量。');
  return toolResult({
    identity: target.identity,
    target: mcpServerName(target.identity),
    id: saved.id,
    code: saved.code,
    name: saved.name,
    previewUrl: url.href,
    ...(reviewed !== undefined && { previewId: reviewed }),
    elementCount: draft.elementCount,
    warnings: draft.warnings,
  });
}
