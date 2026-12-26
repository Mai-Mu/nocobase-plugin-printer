import type { Context } from '@nocobase/actions';
import { Op } from '@nocobase/database';
import { options } from './validation';
import { integrationTables } from '../tables';

// 仅在归档前查询，先由数据库筛掉无关组件，再按按钮实际保存的固定模板编码逐一确认。
export async function fixedBindings(ctx: Context, code: string): Promise<string[]> {
  const sceneRows = await ctx.db.getRepository(integrationTables.scenes).find({ ...options(ctx), fields: ['config'] });
  const sceneNames = sceneRows
    .map((row) => row.get('config'))
    .filter((s) => s.enabled && s.templateCodes.includes(code))
    .map((s) => s.name + ' (' + s.code + ')');
  const sql = ctx.db.sequelize;
  const cast = ['mysql', 'mariadb'].includes(sql.getDialect()) ? 'CHAR' : 'TEXT';
  const nodes = await ctx.db.getRepository('uiSchemas').find({
    ...options(ctx),
    fields: ['x-uid', 'schema'],
    where: sql.where(sql.cast(sql.col('schema'), cast), { [Op.like]: '%PrinterAction%' }),
  });
  const buttons = nodes.filter((node) => {
    const config = node.get('x-component-props')?.printConfig;
    return node.get('x-component') === 'PrinterAction' && config?.printMode === 'fixed' && config.templateCode === code;
  });
  if (!buttons.length) return sceneNames.sort();
  const paths = await ctx.db.getRepository('uiSchemaTreePath').find({
    ...options(ctx),
    filter: { descendant: { $in: buttons.map((node) => node.get('x-uid')) } },
    fields: ['descendant', 'ancestor', 'depth'],
    sort: ['-depth'],
  });
  const ancestors = [...new Set(paths.map((path) => path.get('ancestor')))];
  const routes = ancestors.length
    ? await ctx.db.getRepository('desktopRoutes').find({
        ...options(ctx),
        filter: { schemaUid: { $in: ancestors } },
        fields: ['schemaUid', 'title'],
      })
    : [];
  const titles = new Map(routes.map((route) => [route.get('schemaUid'), route.get('title')]));
  return buttons
    .map((node) => {
      const uid = node.get('x-uid');
      const config = node.get('x-component-props').printConfig;
      const path = paths
        .filter((p) => p.get('descendant') === uid)
        .map((p) => titles.get(p.get('ancestor')))
        .filter(Boolean);
      if (!path.length) path.push(config.collectionName);
      return (
        [...path, config.title || node.get('title') || config.source].filter(Boolean).join(' / ') + ' (' + uid + ')'
      );
    })
    .concat(sceneNames)
    .sort();
}
