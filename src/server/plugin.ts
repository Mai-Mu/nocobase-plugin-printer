import { Plugin } from '@nocobase/server';
import { PrintHookRegistry } from './hooks/registry';
import type { AfterPrintHook, BeforePrintHook, PrinterHookAPI } from '../../types/print-hooks';
import { assertPageAccess, denyAccess } from './actions/access';
import { printerActions } from './actions/templates';
import { settingActions } from './actions/settings';
import { printActions } from './actions/print';
import { renderAction } from './actions/render';
import { RenderQueue } from './render-queue';
import { recordActions } from './actions/history';
import { registerPrinterCollections } from './catalog';
import { integrationTables, mcpTables, tables } from './tables';
import { integrationActions } from './actions/integration';
import { integrationAdminActions } from './actions/integration/config';
import { mcpKeyActions } from './mcp/keys';
import { printerMcp } from './mcp/transport';

export class PluginPrinterServer extends Plugin implements PrinterHookAPI {
  readonly printHooks = new PrintHookRegistry();

  registerBeforeHook(hook: BeforePrintHook) {
    return this.printHooks.registerBefore(hook);
  }

  registerAfterHook(hook: AfterPrintHook) {
    return this.printHooks.registerAfter(hook);
  }

  private readonly renderer = new RenderQueue();

  async beforeDisable() {
    this.renderer.close();
  }

  async install() {
    await registerPrinterCollections(this.db);
  }

  async load() {
    // 业务访问只走打印专用资源，禁止通用 CRUD、批量导入和后注册的全局 action 直接操作底表。
    for (const name of [...Object.values(tables), ...Object.values(mcpTables), ...Object.values(integrationTables)]) {
      this.app.resourceManager.define({ name, middleware: denyAccess });
      // 宿主会为关联自动创建独立资源，不能让它绕开底表的读写限制。
      for (const [key, field] of this.db.getCollection(name).fields) {
        if (field.isRelationField()) {
          this.app.resourceManager.define({ name: name + '.' + key, middleware: denyAccess });
        }
      }
    }
    this.app.on('beforeStop', () => this.renderer.close());
    const actions = {
      ...printerActions,
      ...settingActions,
      ...printActions,
      ...recordActions,
      ...mcpKeyActions,
      ...integrationAdminActions,
      render: renderAction(this.renderer),
    };
    const only = Object.keys(actions);
    this.app.resourceManager.define({ name: 'printer', only, middleware: assertPageAccess, actions });
    this.app.acl.allow('printer', only, 'loggedIn');
    for (const name of ['printerScene', 'printerApi']) {
      const external = name === 'printerApi';
      const actions = integrationActions(this.renderer, external);
      const only = Object.keys(actions);
      this.app.resourceManager.define({ name, only, actions });
      this.app.acl.allow(name, only, 'loggedIn');
    }
    // MCP 是独立的 JSON-RPC 传输，不能经由普通 action 的登录令牌解析、响应包装和请求体日志。
    this.app.use(printerMcp(this.renderer, this.app.resourceManager.options.prefix), {
      tag: 'orchiskyPrinterMcp',
      before: ['logger', 'bodyParser', 'dataWrapping'],
    });
  }
}

export default PluginPrinterServer;
