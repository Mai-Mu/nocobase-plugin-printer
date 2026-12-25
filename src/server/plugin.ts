import { Plugin } from '@nocobase/server';
import { assertPageAccess, denyAccess } from './actions/access';
import { printerActions } from './actions/templates';
import { settingActions } from './actions/settings';
import { printActions } from './actions/print';
import { renderAction } from './actions/render';
import { RenderQueue } from './render-queue';
import { recordActions } from './actions/history';
import { registerPrinterCollections } from './catalog';
import { mcpTables, tables } from './tables';
import { mcpKeyActions } from './mcp/keys';
import { printerMcp } from './mcp/transport';

export class PluginPrinterServer extends Plugin {
  private readonly renderer = new RenderQueue();

  async beforeDisable() {
    this.renderer.close();
  }

  async install() {
    await registerPrinterCollections(this.db);
  }

  async load() {
    // 所有业务访问都走 printer，禁止通用 CRUD、批量导入和后注册的全局 action 直接操作底表。
    for (const name of [...Object.values(tables), ...Object.values(mcpTables)]) {
      this.app.resourceManager.define({ name, middleware: denyAccess });
    }
    this.app.on('beforeStop', () => this.renderer.close());
    const actions = {
      ...printerActions,
      ...settingActions,
      ...printActions,
      ...recordActions,
      ...mcpKeyActions,
      render: renderAction(this.renderer),
    };
    const only = Object.keys(actions);
    this.app.resourceManager.define({ name: 'printer', only, middleware: assertPageAccess, actions });
    this.app.acl.allow('printer', only, 'loggedIn');
    // MCP 是独立的 JSON-RPC 传输，不能经由普通 action 的登录令牌解析、响应包装和请求体日志。
    this.app.use(printerMcp(this.app.resourceManager.options.prefix), {
      tag: 'orchiskyPrinterMcp',
      before: ['logger', 'bodyParser', 'dataWrapping'],
    });
  }
}

export default PluginPrinterServer;
