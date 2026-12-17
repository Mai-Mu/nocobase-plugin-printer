import { Migration } from '@nocobase/server';
import { registerPrinterCollections } from '../catalog';

export default class extends Migration {
  on = 'afterSync';

  async up() {
    await registerPrinterCollections(this.db);
  }

  async down() {
    // 删除主数据源元数据可能连带删除物理表，回退时保留已有数据。
  }
}
