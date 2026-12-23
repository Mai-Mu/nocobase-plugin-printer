import { createHash, randomBytes } from 'node:crypto';
import type { Context } from '@nocobase/actions';
import { withTransaction } from '@orchisky/core';
import { type McpIdentity, normalizeMcpIdentity, sameMcpTarget } from '../../common/mcp-identity';
import { denyAccess } from '../actions/access';
import { body, duplicate, fail, options, positiveInt, readName } from '../actions/validation';
import { mcpTables } from '../tables';

const service = 'labelDraft';
const digest = (token: string) => createHash('sha256').update(token).digest('hex');

// 从当前应用的主库重新读取用户和实际角色，不依赖签发时的角色或节点上的登录缓存。
async function activeRoot(ctx: Context, userId: string | number) {
  const user = await ctx.db.getRepository('users').findOne({
    ...options(ctx),
    filterByTk: userId,
    fields: ['id', 'status'],
    appends: ['roles.name'],
  });
  if (!user || user.get('status') === 'DISABLE') return false;
  return user.get('roles')?.some((role) => role.name === 'root') === true;
}

async function manager(ctx: Context) {
  ctx.state.redactBody = true;
  ctx.set('Cache-Control', 'no-store');
  const { currentUser, currentRoles } = ctx.state;
  const userId = currentUser?.id;
  if (!userId || !Array.isArray(currentRoles) || !currentRoles.includes('root') || !(await activeRoot(ctx, userId))) {
    denyAccess(ctx);
  }
  return userId;
}

// 所有修改及写入草稿前的二次鉴权都先锁设置、再锁密钥，防止切换目标时仍签发或使用旧凭证。
async function readSettings(ctx: Context, lock = false) {
  const row = await ctx.db.getRepository(mcpTables.settings).findOne({ ...options(ctx), filterByTk: service, lock });
  return { row, enabled: row?.get('enabled') === true, identity: normalizeMcpIdentity(row?.get('identity')) };
}

const loopback = new Set(['localhost', '127.0.0.1', '[::1]']);

// Umi 的 changeOrigin 会同时改写 Host 和 Origin，Referer 仍来自浏览器。
// 只有本机 dev 代理可以用它核对页面源，不能把携带临时参数的 Referer 存进密钥。
function matchesDevProxy(ctx: Context, page: URL, origin: string) {
  if (process.env.IS_DEV_CMD !== 'true' || !loopback.has(page.hostname)) return false;
  const site = ctx.get('sec-fetch-site');
  if (site && site !== 'same-origin') return false;
  try {
    const backend = new URL(origin);
    return (
      ['http:', 'https:'].includes(backend.protocol) &&
      backend.origin === origin &&
      backend.host === ctx.get('host') &&
      loopback.has(backend.hostname) &&
      new URL(ctx.get('referer')).origin === page.origin
    );
  } catch {
    return false;
  }
}

function readPageUrl(ctx: Context, value: unknown) {
  if (typeof value !== 'string' || value.length > 2048 || value.includes('?')) fail(ctx, 400, 'MCP.InvalidPageUrl');
  let page: URL;
  try {
    page = new URL(value);
  } catch {
    fail(ctx, 400, 'MCP.InvalidPageUrl');
  }
  if (
    !['http:', 'https:'].includes(page.protocol) ||
    page.username ||
    page.password ||
    (page.hash && !page.hash.startsWith('#/'))
  ) {
    fail(ctx, 400, 'MCP.InvalidPageUrl');
  }
  const origin = ctx.get('origin');
  const matches = origin ? page.origin === origin || matchesDevProxy(ctx, page, origin) : page.host === ctx.host;
  if (!matches) {
    fail(ctx, 400, 'MCP.PageOriginMismatch');
  }
  return page.href;
}

const mcpSettings = withTransaction(async (ctx, next) => {
  const userId = await manager(ctx);
  const { enabled, identity } = await readSettings(ctx);
  const rows = await ctx.db.getRepository(mcpTables.keys).find({
    ...options(ctx),
    filter: { userId },
    fields: ['id', 'name', 'createdAt'],
    sort: ['-id'],
  });
  ctx.body = {
    enabled,
    identity,
    keys: rows.map((row) => ({ id: row.get('id'), name: row.get('name'), createdAt: row.get('createdAt') })),
  };
  await next();
});

const mcpSaveIdentity = withTransaction(async (ctx, next) => {
  await manager(ctx);
  const identity = normalizeMcpIdentity(body(ctx));
  if (!identity) fail(ctx, 400, 'MCP.IdentityInvalid');
  const { row, enabled, identity: previous } = await readSettings(ctx, true);
  // 旧版本首次补填身份保留开关和密钥。已有身份即使损坏也不能绕过全应用密钥检查。
  if (row?.get('identity') != null && (!previous || !sameMcpTarget(previous, identity))) {
    if (
      enabled ||
      (await ctx.db.getRepository(mcpTables.keys).findOne({ ...options(ctx), fields: ['id'], lock: true }))
    ) {
      fail(ctx, 409, 'MCP.IdentityLocked');
    }
  }
  if (row) {
    await row.update({ identity }, options(ctx));
  } else {
    // 首次设置还没有可锁定的记录，并发创建冲突时不能直接覆盖先提交的身份。
    try {
      await ctx.db.getRepository(mcpTables.settings).create({ ...options(ctx), values: { name: service, identity } });
    } catch (error) {
      if (error?.name === 'SequelizeUniqueConstraintError') duplicate(ctx);
      throw error;
    }
  }
  ctx.body = { identity };
  await next();
});

const mcpToggle = withTransaction(async (ctx, next) => {
  await manager(ctx);
  const { enabled } = body(ctx);
  if (typeof enabled !== 'boolean') fail(ctx);
  const { row, identity } = await readSettings(ctx, true);
  if (enabled && !identity) fail(ctx, 400, 'MCP.IdentityRequired');
  if (row) await row.update({ enabled }, options(ctx));
  ctx.body = { enabled };
  await next();
});

const mcpCreateKey = withTransaction(async (ctx, next) => {
  const userId = await manager(ctx);
  const { enabled, identity } = await readSettings(ctx, true);
  if (!enabled || !identity) denyAccess(ctx);
  const input = body(ctx);
  const name = readName(ctx, input.name);
  const pageUrl = readPageUrl(ctx, input.pageUrl);
  const { pageUid, blockUid } = ctx.action.params;
  const token = 'opr_mcp_' + randomBytes(32).toString('base64url');
  const key = await ctx.db.getRepository(mcpTables.keys).create({
    ...options(ctx),
    values: { userId, name, pageUrl, pageUid, blockUid, digest: digest(token) },
  });
  ctx.body = { id: key.get('id'), name, token };
  await next();
});

const mcpRevokeKey = withTransaction(async (ctx, next) => {
  const userId = await manager(ctx);
  const id = positiveInt(ctx, body(ctx).id);
  await readSettings(ctx, true);
  const repo = ctx.db.getRepository(mcpTables.keys);
  const filter = { userId, id };
  if (!(await repo.findOne({ ...options(ctx), filter, fields: ['id'], lock: true }))) denyAccess(ctx);
  await repo.destroy({ ...options(ctx), filter });
  ctx.body = { id };
  await next();
});

export const mcpKeyActions = { mcpSettings, mcpSaveIdentity, mcpToggle, mcpCreateKey, mcpRevokeKey };

export async function authenticateMcp(
  ctx: Context,
  token: string,
): Promise<{
  userId: string | number;
  pageUid: string;
  blockUid: string;
  pageUrl: string;
  identity: McpIdentity;
} | null> {
  if (typeof token !== 'string' || !/^opr_mcp_[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const lock = !!ctx.transaction;
  const { enabled, identity } = await readSettings(ctx, lock);
  if (!enabled || !identity) return null;
  const key = await ctx.db.getRepository(mcpTables.keys).findOne({
    ...options(ctx),
    lock,
    filter: { digest: digest(token) },
    fields: ['userId', 'pageUid', 'blockUid', 'pageUrl'],
  });
  if (!key || !(await activeRoot(ctx, key.get('userId')))) return null;
  return {
    userId: key.get('userId'),
    pageUid: key.get('pageUid'),
    blockUid: key.get('blockUid'),
    pageUrl: key.get('pageUrl'),
    identity,
  };
}
