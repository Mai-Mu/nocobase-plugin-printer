import type { Context } from '@nocobase/actions';
import type { Id } from '../../common/contracts';
import { denyAccess } from './access';
import { renderLimits } from '../../common/render';
import { fail, invalidSource, options, pathName } from './validation';

export function businessTable(ctx: Context, name: string) {
  if (typeof name !== 'string' || name.includes('.') || name.startsWith('o_printer_')) invalidSource(ctx);
  const table = ctx.db.getCollection(name);
  if (!table || table.options.hidden || !table.model.primaryKeyAttribute) invalidSource(ctx);
  return table;
}

// 在独立上下文执行平台 list 的 ACL 中间件。保留当前角色、用户、变量和事务，
// 不能让 printer 自己的 loggedIn 放行状态或客户端提供的过滤器传入业务查询。
async function listScope(ctx: Context, collectionName: string, key: string, ids: Id[]) {
  const scoped = Object.create(ctx);
  scoped.action = ctx.action.clone();
  scoped.action.resourceName = collectionName;
  scoped.action.actionName = 'list';
  scoped.action.params = { filter: { [key]: { $in: ids } } };
  scoped.getCurrentRepository = () => ctx.db.getRepository(collectionName);
  await ctx.app.acl.getActionParams(scoped);
  const permission = scoped.permission;
  if (!permission?.can && !permission?.skip) denyAccess(ctx);
  return { filter: scoped.action.params.filter, access: permission.parsedParams ?? permission.can?.params ?? {} };
}

export function checkPath(ctx: Context, collectionName: string, path: string) {
  const parts = pathName(ctx, path).split('.');
  let table = businessTable(ctx, collectionName);
  for (const [i, key] of parts.entries()) {
    const link = table.model.associations[key];
    if (link) {
      table = businessTable(ctx, link.target.name);
      continue;
    }
    if (
      !Object.prototype.hasOwnProperty.call(table.model.rawAttributes, key) ||
      table.getField(key)?.type === 'password'
    )
      invalidSource(ctx);
    if (i < parts.length - 1 && !['json', 'jsonb', 'array'].includes(table.getField(key)?.type)) invalidSource(ctx);
    break;
  }
}

// 每层先取有权访问的普通字段和所需关联的主键，再对关联表独立执行范围/字段授权。
// 不透传未过滤的 include，也不把预览专用关联写到正式打印快照。
export async function visibleRows(
  ctx: Context,
  name: string,
  ids: Id[],
  paths: string[],
  mode: { restrictFields?: boolean; serialTable?: string } = {},
  root = true,
): Promise<Record<string, any>[]> {
  const { restrictFields, serialTable } = mode;
  const table = businessTable(ctx, name);
  const key = table.model.primaryKeyAttribute;
  if (root && key !== 'id') invalidSource(ctx);
  const { filter, access } = await listScope(ctx, name, key, ids);
  // 序列号显示名的回退值只在有字段权限时读取，和正式打印字段分开。
  const needed = new Set(paths.map((path) => path.split('.')[0]));
  if (serialTable === name) {
    needed.add('code');
    needed.add('barcode');
  }
  const fields = Object.keys(table.model.rawAttributes).filter(
    (f) =>
      table.getField(f)?.type !== 'password' &&
      (!restrictFields || f === key || needed.has(f)) &&
      !access.except?.includes(f) &&
      (!access.fields || access.fields.includes(f) || f === key),
  );
  const children = new Map<string, string[]>();
  for (const path of paths) {
    const [field, ...tail] = pathName(ctx, path).split('.');
    const link = table.model.associations[field];
    if (link) {
      if (
        access.except?.includes(field) ||
        (access.appends && !access.appends.includes(field)) ||
        (access.fields && !access.appends && !access.fields.includes(field))
      )
        denyAccess(ctx);
      if (!children.has(field)) children.set(field, []);
      if (tail.length) children.get(field).push(tail.join('.'));
    } else if (Object.prototype.hasOwnProperty.call(table.model.rawAttributes, field) && !fields.includes(field))
      denyAccess(ctx);
  }
  const appends = [...children.keys()].map(
    (field) => field + '.' + table.model.associations[field].target.primaryKeyAttribute,
  );
  const models = await ctx.db.getRepository(name).find({ ...options(ctx), filter, fields, appends });
  const rows: Record<string, any>[] = models.map((m) => {
    const value = m.toJSON();
    return Object.fromEntries(
      [...fields, ...children.keys()]
        .filter((f) => Object.prototype.hasOwnProperty.call(value, f))
        .map((f) => [f, value[f]]),
    );
  });
  const index = new Map(rows.map((row) => [String(row[key]), row]));
  if (root && ids.some((id) => !index.has(String(id)))) denyAccess(ctx);
  for (const [field, subpaths] of children) {
    const target = table.model.associations[field].target;
    const pk = target.primaryKeyAttribute;
    const subIds = [
      ...new Set<Id>(
        rows.flatMap((r) =>
          [r[field]]
            .flat()
            .map((v) => v?.[pk])
            .filter((v) => v != null),
        ),
      ),
    ];
    if (serialTable === target.name && subIds.length > renderLimits.records) fail(ctx, 413, 'Export.RecordLimit');
    const data: Record<string, any>[] = subIds.length
      ? await visibleRows(ctx, target.name, subIds, subpaths, mode, false)
      : [];
    const byId = new Map(data.map((v) => [String(v[pk]), v]));
    if (serialTable && subIds.some((id) => !byId.has(String(id)))) denyAccess(ctx);
    const resolve = (value: any) => byId.get(String(value?.[pk])) ?? null;
    for (const row of rows)
      row[field] = Array.isArray(row[field]) ? row[field].map(resolve).filter(Boolean) : resolve(row[field]);
  }
  return ids.map((id) => index.get(String(id))).filter(Boolean);
}
