import { Migration } from '@nocobase/server';
import { DataTypes } from '@nocobase/database';
import { tables } from '../tables';

export default class extends Migration {
  on = 'beforeLoad';

  async up() {
    // 新装交给模型直接建非空列。已有明细的库要先留出可回填的列，避免同步失败。
    const name = this.db.getTablePrefix() + tables.recordDetail;
    const table =
      this.db.inDialect('postgres') && this.db.options.schema
        ? this.db.utils.addSchema(name, this.db.options.schema)
        : name;
    const qi = this.queryInterface;
    if (!(await qi.tableExists(table))) return;
    const columns = await qi.describeTable(table);
    const column = this.db.options.underscored ? 'snapshot_id' : 'snapshotId';
    if (!columns[column] && columns.template) {
      await qi.addColumn(table, column, { type: DataTypes.BIGINT, allowNull: true });
    }
  }
}
