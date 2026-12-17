import { Migration } from '@nocobase/server';
import { legacyFields } from '../dependencies';
import { tables } from '../tables';

// 框架先同步新增表与字段。只回填缺少依赖清单的旧记录，保留编码、版本、函数、拼版和原始模板。
export default class extends Migration {
  on = 'afterSync';

  async up() {
    const repo = this.db.getRepository(tables.template);
    let lastId = 0;
    for (;;) {
      const rows = await repo.find({ filter: { id: { $gt: lastId }, templateFields: null }, sort: ['id'], limit: 50 });
      if (!rows.length) break;
      for (const row of rows) {
        lastId = row.get('id');
        const extraFields = row.get('extraFields') ?? [];
        const fields = legacyFields(row.get('template'), extraFields);
        if (!fields) continue;
        await repo.update({ filter: { id: lastId, templateFields: null }, values: { ...fields, extraFields } });
      }
    }
  }
  async down() {
    // 回滚插件时保留已经录入的模板与历史。
  }
}
