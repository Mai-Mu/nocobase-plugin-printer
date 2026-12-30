import { Migration } from '@nocobase/server';
import { registerPrinterCollections } from '../catalog';
import { tables } from '../tables';

export default class extends Migration {
  on = 'afterSync';

  async up() {
    // 常规升级由集合同步建列。单独执行迁移或上次同步中断时，仅补齐缺列，保留旧批次的空绑定。
    for (const [name, fields] of [
      [tables.templateType, ['beforeHook', 'afterHook']],
      [tables.record, ['hookBinding']],
      [tables.recordDetail, ['splitIndex', 'copyIndex']],
    ] as const) {
      const collection = this.db.getCollection(name);
      const table = collection.getTableNameWithSchema();
      const columns = await this.queryInterface.describeTable(table);
      for (const key of fields) {
        const { field, type } = collection.model.rawAttributes[key];
        if (!columns[field]) await this.queryInterface.addColumn(table, field, { type, allowNull: true });
      }
    }
    await registerPrinterCollections(this.db);
  }

  async down() {
    // 保留历史绑定与明细位置，避免回退后再升级丢失追溯信息。
  }
}
