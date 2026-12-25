import { Migration } from '@nocobase/server';
import { registerPrinterCollections } from '../catalog';

export default class extends Migration {
  on = 'afterSync';

  async up() {
    // 登记新表和明细引用。后续迁移负责收紧旧库的列约束。
    await registerPrinterCollections(this.db);
  }

  async down() {
    // 保留新批次补打所需的快照和引用。
  }
}
