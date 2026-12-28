import type { Context, Next } from '@nocobase/actions';
import { fail } from './validation';

export function denyAccess(ctx: Context): never {
  if (['printerScene', 'printerApi'].includes(ctx.action?.resourceName)) fail(ctx, 403, 'SDK.Forbidden');
  return ctx.throw(
    403,
    ctx.t?.('Printer access denied', { ns: '@orchisky/plugin-printer' }) || 'Printer access denied',
  );
}

const isUid = (uid: unknown): uid is string => typeof uid === 'string' && /^[\w-]{1,255}$/.test(uid);

export async function assertPageAccess(ctx: Context, next: Next) {
  // 避免平台响应日志序列化并记录成品文件、Base64 或关联数据。
  if (ctx.action.actionName === 'render') ctx.state.redactBody = true;
  const { pageUid, blockUid } = ctx.action.params;
  const roles = ctx.state.currentRoles;
  if (!ctx.state.currentUser || !Array.isArray(roles) || !roles.length || !isUid(pageUid) || !isUid(blockUid)) {
    denyAccess(ctx);
  }

  const query = { context: ctx, transaction: ctx.transaction };
  const block = await ctx.db.getRepository('uiSchemas').findOne({ filterByTk: blockUid, ...query });
  const component = block?.get('x-component');
  if (component === 'PrinterAction') {
    const action = ctx.action.actionName;
    if (!['settings', 'match', 'prepare', 'issue', 'render'].includes(action)) denyAccess(ctx);
    if (action !== 'settings') {
      const config = block.get('x-component-props')?.printConfig;
      const values = ctx.action.params.values;
      // 只采信按钮所在页面持久化的来源、模式与模板。预览里的临时选择仍须通过本批次规则。
      if (
        !config ||
        config.sceneCode ||
        !values ||
        // 业务按钮仅可导出本按钮的已预览批次，不能提交设计稿、外部数据或读取历史。
        (action === 'render' && (!config.previewBeforePrint || values.kind !== 'business' || !values.snapshot)) ||
        (config.printMode === 'auto' && values.templateCode != null && !config.previewBeforePrint) ||
        values.printMode !== config.printMode ||
        values.collectionName !== config.collectionName ||
        (config.printMode === 'fixed'
          ? !config.templateCode || values.templateCode !== config.templateCode
          : !config.typeCode || values.typeCode !== config.typeCode) ||
        (config.selectionMode === 'single' && values.ids?.length !== 1)
      )
        denyAccess(ctx);
      // 工单模式下前端提交的是勾选行 ID，展开路径只能来自已保存的按钮。
      if (config.serial) ctx.state.printerSerial = config.serial;
      values.source = config.source ?? '';
      values.previewBeforePrint = !!config.previewBeforePrint;
      values.previewFields = config.previewBeforePrint ? (config.previewFields ?? []) : [];
    }
  } else if (component !== 'PrinterBlock') denyAccess(ctx);

  const ids = await checkPage(ctx, pageUid, blockUid);
  // 与 desktopRoutes:listAccessible 一致，合并当前有效角色，页面与页签都需要授权。
  if (!roles.includes('root')) {
    const grants = await ctx.db.getRepository('rolesDesktopRoutes').find({
      filter: { roleName: { $in: roles }, desktopRouteId: { $in: ids } },
      fields: ['desktopRouteId'],
      ...query,
    });
    const accessible = new Set(grants.map((grant) => String(grant.get('desktopRouteId'))));
    if (!ids.every((id) => accessible.has(String(id)))) denyAccess(ctx);
  }
  await next();
}

// 密钥已单独核对归属用户及实时 root 角色，仍需确认生成密钥时的打印工作台存在。
export async function checkMcpPage(ctx: Context, pageUid: string, blockUid: string) {
  const block = await ctx.db.getRepository('uiSchemas').findOne({
    filterByTk: blockUid,
    context: ctx,
    transaction: ctx.transaction,
  });
  if (block?.get('x-component') !== 'PrinterBlock') denyAccess(ctx);
  await checkPage(ctx, pageUid, blockUid);
}

async function checkPage(ctx: Context, pageUid: string, blockUid: string) {
  const query = { context: ctx, transaction: ctx.transaction };
  // 只采信服务端保存的祖先路径。当前路由可能是菜单页，也可能是其默认隐藏页签。
  const path = await ctx.db.getRepository('uiSchemaTreePath').find({
    filter: { descendant: blockUid, depth: { $gt: 0 } },
    fields: ['ancestor'],
    ...query,
  });
  const ancestors = path.map((item) => item.get('ancestor'));
  if (!ancestors.includes(pageUid)) denyAccess(ctx);
  const routes = await ctx.db.getRepository('desktopRoutes').find({
    filter: { schemaUid: { $in: ancestors } },
    fields: ['id', 'type', 'parentId', 'schemaUid'],
    ...query,
  });
  const pages = routes.filter((route) => route.get('type') === 'page');
  const tabs = routes.filter((route) => ['tabs', 'tab'].includes(route.get('type')));
  if (pages.length !== 1 || tabs.length > 1) denyAccess(ctx);
  const page = pages[0];
  const tab = tabs[0];
  if (tab && String(tab.get('parentId')) !== String(page.get('id'))) denyAccess(ctx);
  if (page.get('schemaUid') !== pageUid && tab?.get('schemaUid') !== pageUid) denyAccess(ctx);

  return [page, ...tabs].map((route) => route.get('id'));
}
