import { Plugin } from '@nocobase/server';
import { assertPageAccess, denyAccess } from './actions/access';
import { printerActions } from './actions/templates';
import { settingActions } from './actions/settings';
import { printActions } from './actions/print';
import { recordActions } from './actions/history';
import { registerPrinterCollections } from './catalog';
import { tables } from './tables';

export class PluginPrinterServer extends Plugin {
  async install() {
    await registerPrinterCollections(this.db);
  }

  async load() {
    // 所有业务访问都走 printer，禁止通用 CRUD、批量导入和后注册的全局 action 直接操作底表。
    for (const name of Object.values(tables)) {
      this.app.resourceManager.define({ name, middleware: denyAccess });
    }
    const actions = { ...printerActions, ...settingActions, ...printActions, ...recordActions };
    const only = Object.keys(actions);
    this.app.resourceManager.define({ name: 'printer', only, middleware: assertPageAccess, actions });
    this.app.acl.allow('printer', only, 'loggedIn');
  }
}

export default PluginPrinterServer;
