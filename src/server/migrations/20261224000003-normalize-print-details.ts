import { Migration } from '@nocobase/server';
import { DataTypes, Op } from '@nocobase/database';
import { fingerprint } from '../actions/snapshots';
import { tables } from '../tables';

const json = (value: any) => (typeof value === 'string' ? JSON.parse(value) : value);

export default class extends Migration {
  on = 'afterSync';

  async up() {
    const model = this.db.getModel(tables.recordDetail);
    const table = this.db.getCollection(tables.recordDetail).getTableNameWithSchema();
    const qi = this.queryInterface;
    const columns = await qi.describeTable(table);
    const ref = model.rawAttributes.snapshotId.field;
    const obsolete = ['template', 'layout'].filter((name) => columns[name]);
    if (columns[ref].allowNull || obsolete.length) {
      // 已有快照引用也要核验。升级中断或旧库引用损坏时，保留内联版式供排查。
      await this.convert(obsolete);
      if (await model.count({ where: { snapshotId: null } })) throw new Error('打印明细缺少快照，已停止清理旧列');
      await this.sequelize.transaction(async (transaction) => {
        if (columns[ref].allowNull) {
          await qi.changeColumn(table, ref, { type: DataTypes.BIGINT, allowNull: false }, { transaction });
        }
        for (const name of obsolete) await qi.removeColumn(table, name, { transaction });
        // SQLite 改列会重建表，恢复批次查询索引。
        if (this.db.inDialect('sqlite')) {
          const syncOptions = { alter: false, transaction };
          await model.sync(syncOptions);
        }
      });
    }
    await this.updateCatalog();
  }

  private async convert(obsolete: string[]) {
    const model = this.db.getModel(tables.recordDetail);
    const snapshots = this.db.getModel(tables.templateSnapshot);
    let lastId = 0;
    for (;;) {
      const rows = await model.findAll({
        attributes: ['id', 'code', 'snapshotId', ...obsolete],
        where: { id: { [Op.gt]: lastId } },
        order: [['id', 'ASC']],
        limit: 100,
        raw: true,
      });
      if (!rows.length) return;
      await this.sequelize.transaction(async (transaction) => {
        const refs = [...new Set(rows.map((row) => row.snapshotId).filter((id) => id != null))];
        const verified = new Map<string, { code: string; digest: string }>();
        if (refs.length) {
          const saved = await snapshots.findAll({ where: { id: refs }, transaction });
          for (const item of saved) {
            const { id, code, template, layout, digest } = item.toJSON();
            if (!template || fingerprint(code, { template, layout }) !== digest) {
              throw new Error('打印模板快照校验失败，已停止清理旧列');
            }
            verified.set(String(id), { code, digest });
          }
        }
        const groups = new Map<string, { snapshotId: number | string; ids: (number | string)[] }>();
        for (const row of rows) {
          const { id, code } = row;
          lastId = id;
          const template = json(row.template);
          const layout = json(row.layout) ?? null;
          // 过渡版给已引用的行写入 {} 占位，只有实际保留了内联版式的行才做内容对照。
          const hasInline = template && Object.keys(template).length > 0;
          if (row.snapshotId != null) {
            const ref = verified.get(String(row.snapshotId));
            if (!ref || ref.code !== code || (hasInline && fingerprint(code, { template, layout }) !== ref.digest)) {
              throw new Error('打印明细引用的快照缺失或不匹配，已停止清理旧列');
            }
            continue;
          }
          if (!hasInline) throw new Error('打印明细缺少版式，已停止清理旧列');
          const digest = fingerprint(code, { template, layout });
          if (!groups.has(digest)) {
            const [saved] = await snapshots.findOrCreate({
              where: { digest },
              defaults: { digest, code, template, layout },
              transaction,
            });
            if (
              fingerprint(saved.get('code'), { template: saved.get('template'), layout: saved.get('layout') }) !==
              digest
            ) {
              throw new Error('打印模板快照校验失败，已停止清理旧列');
            }
            groups.set(digest, { snapshotId: saved.get('id'), ids: [] });
          }
          groups.get(digest).ids.push(id);
        }
        for (const { snapshotId, ids } of groups.values()) {
          await model.update({ snapshotId }, { where: { id: ids, snapshotId: null }, silent: true, transaction });
        }
      });
    }
  }

  private async updateCatalog() {
    if (!this.db.hasCollection('collections') || !this.db.hasCollection('fields')) return;
    const collectionName = tables.recordDetail;
    const entry = await this.db.getRepository('collections').findOne({ filter: { name: collectionName } });
    if (entry?.get('from') !== 'db2cm' || entry.get('origin') !== '@orchisky/plugin-printer') return;
    // 物理列已处理，跳过字段管理的删列钩子。
    const fields = this.db.getModel('fields');
    const opts = { hooks: false, individualHooks: false };
    await fields.destroy({ where: { collectionName, name: ['template', 'layout'] }, ...opts });
    const where = { collectionName, name: 'snapshotId' };
    const field = await fields.findOne({ where });
    const options = field?.getDataValue('options');
    if (options && options.allowNull !== false) {
      await fields.update({ options: { ...options, allowNull: false } }, { where, ...opts });
    }
  }
}
