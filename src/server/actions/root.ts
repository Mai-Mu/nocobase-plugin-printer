import type { Context } from '@nocobase/actions';
import { denyAccess } from './access';
import { options } from './validation';

// 从当前应用的主库重新读取用户和实际角色，不依赖签发时的角色或节点上的登录缓存。
export async function activeRoot(ctx: Context, userId: string | number) {
  const user = await ctx.db.getRepository('users').findOne({
    ...options(ctx),
    filterByTk: userId,
    fields: ['id', 'status'],
    appends: ['roles.name'],
  });
  if (!user || user.get('status') === 'DISABLE') return false;
  return user.get('roles')?.some((role) => role.name === 'root') === true;
}

export async function manager(ctx: Context) {
  ctx.state.redactBody = true;
  ctx.set('Cache-Control', 'no-store');
  const { currentUser, currentRoles } = ctx.state;
  const userId = currentUser?.id;
  if (!userId || !Array.isArray(currentRoles) || !currentRoles.includes('root') || !(await activeRoot(ctx, userId))) {
    denyAccess(ctx);
  }
  return userId;
}
