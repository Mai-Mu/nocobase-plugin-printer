import { Migration } from '@nocobase/server';
import { registerPrinterCollections } from '../catalog';

export default class extends Migration {
  on = 'afterSync';

  async up() {
    // 新增字段都允许空值。旧批次没有历史绑定，升级后补打不得套用今天的配置。
    await registerPrinterCollections(this.db);
  }

  async down() {
    // 保留历史绑定与明细位置，避免回退后再升级丢失追溯信息。
  }
}
