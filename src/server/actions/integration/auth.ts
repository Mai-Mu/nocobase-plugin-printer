import type { Context } from '@nocobase/actions';
import { inputCollection, type Channel, type PublicScene, type Scene } from '../../../common/integration';
import { integrationTables as db, tables } from '../../tables';
import { denyAccess } from '../access';
import { activeRoot } from '../root';
import { fail, options, readName } from '../validation';
import { codeOf } from './config';

export interface Caller {
  channel: Channel;
  owner: string;
  debug?: boolean;
}

// 两个入口都由平台 loggedIn 校验登录身份。渠道只标明任务来源，业务查询沿用本人数据权限。
export async function identify(ctx: Context, input: Record<string, any>): Promise<Caller> {
  ctx.state.redactBody = true;
  ctx.set('Cache-Control', 'private, no-store');
  ctx.set('X-Printer-API-Version', '1');
  if (ctx.get('X-Printer-API-Version') && ctx.get('X-Printer-API-Version') !== '1') fail(ctx, 400, 'SDK.ApiVersion');
  const { currentUser, currentRoles } = ctx.state;
  const external = ctx.action.resourceName === 'printerApi';
  if (!currentUser?.id || (external && !/^Bearer\s+\S+$/i.test(ctx.get('Authorization'))))
    fail(ctx, 401, 'SDK.Credentials');
  if (external && (input.channel !== undefined || input.debug !== undefined || input.expectedCollection !== undefined))
    fail(ctx);
  if (input.debug !== undefined && typeof input.debug !== 'boolean') fail(ctx);
  const channel = external ? 'api' : (input.channel ?? 'web');
  if (!['web', 'android', 'api'].includes(channel)) fail(ctx);
  const debug = input.debug === true;
  if (
    debug &&
    (!currentRoles?.includes('root') ||
      !['match', 'render'].includes(ctx.action.actionName) ||
      !(await activeRoot(ctx, currentUser.id)))
  )
    denyAccess(ctx);
  return { owner: 'user/' + currentUser.id, channel, debug };
}

export function publicScene(s: Scene): PublicScene {
  const { code, name, typeCode, printMode, preview, input, formats, dpi, scope, revision, count } = s;
  return {
    code,
    name,
    typeCode,
    printMode,
    printServer: s.printServer === true,
    preview,
    input,
    formats,
    dpi,
    scope,
    revision,
    count,
    collectionName: inputCollection(s),
    previewFields: s.previewFields,
  };
}

export async function sceneList(ctx: Context) {
  const rows = await ctx.db.getRepository(db.scenes).find({ ...options(ctx), fields: ['config'], sort: ['code'] });
  return rows
    .map((r) => r.get('config') as Scene)
    .filter((s) => s.enabled)
    .map(publicScene);
}

export async function authorize(ctx: Context, input: Record<string, any>, lock = false): Promise<Scene> {
  const hasScene = input.sceneCode !== undefined;
  let typeCode = input.typeCode === undefined ? undefined : readName(ctx, input.typeCode);
  if (!hasScene && !typeCode) {
    const templateCode = readName(ctx, input.templateCode);
    const t = await ctx.db
      .getRepository(tables.template)
      .findOne({ ...options(ctx), filter: { code: templateCode }, fields: ['typeCode'] });
    if (!t?.get('typeCode')) denyAccess(ctx);
    typeCode = t.get('typeCode');
  }
  const filter = hasScene ? { code: codeOf(ctx, input.sceneCode) } : { typeCode };
  const rows = await ctx.db.getRepository(db.scenes).find({ ...options(ctx), filter, lock, fields: ['config'] });
  const choices = rows
    .map((r) => r.get('config') as Scene)
    .filter(
      (s) =>
        s.enabled &&
        (!hasScene || s.code === input.sceneCode) &&
        (!typeCode || s.typeCode === typeCode) &&
        (input.templateCode === undefined || !s.templateCodes.length || s.templateCodes.includes(input.templateCode)),
    );
  if (!choices.length) denyAccess(ctx);
  if (choices.length > 1) fail(ctx, 409, 'SDK.Ambiguous');
  const scene = choices[0];
  if (input.revision !== undefined && scene.revision !== input.revision) fail(ctx, 409, 'SDK.Revision');
  return scene;
}
