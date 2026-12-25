import { Op } from '@nocobase/database';
import { Migration } from '@nocobase/server';
import { registerPrinterCollections } from '../catalog';
import { mcpTables, tables } from '../tables';

export default class extends Migration {
  on = 'afterSync';

  async up() {
    await registerPrinterCollections(this.db);
    const templates = this.db.getModel(tables.template);
    const history = this.db.getModel(tables.templateVersion);
    const receipts = this.db.getModel(mcpTables.drafts);
    const details = this.db.getModel(tables.recordDetail);

    // NULL 仅标记尚未处理的存量行。整批落库后再前移游标，失败重试时不触碰已发布模板和新草稿。
    let lastId = 0;
    for (;;) {
      const next = await this.sequelize.transaction(async (transaction) => {
        const rows = await templates.findAll({
          attributes: ['id', 'code', 'template', 'enabled', 'typeCode'],
          where: { publishedVersion: null, id: { [Op.gt]: lastId } },
          order: [['id', 'ASC']],
          limit: 50,
          lock: true,
          transaction,
        });
        if (!rows.length) return null;

        const unpublished = rows.filter((row) => !row.get('enabled') && !row.get('typeCode'));
        const imported = new Set<string>();
        const printed = new Set<string>();
        if (unpublished.length) {
          const origins = await receipts.findAll({
            attributes: ['templateId'],
            where: { templateId: unpublished.map((row) => row.get('id')) },
            transaction,
          });
          for (const origin of origins) imported.add(String(origin.get('templateId')));
          const codes = unpublished.filter((row) => imported.has(String(row.get('id')))).map((row) => row.get('code'));
          if (codes.length) {
            const matches = await details.findAll({
              attributes: ['code'],
              where: { code: codes },
              group: ['code'],
              transaction,
            });
            for (const match of matches) printed.add(match.get('code'));
          }
        }

        const draftIds = [];
        const releases = [];
        for (const row of rows) {
          const templateId = row.get('id');
          if (imported.has(String(templateId)) && !printed.has(row.get('code'))) {
            draftIds.push(templateId);
          } else {
            releases.push({
              templateId,
              publishedVersion: 1,
              template: row.get('template'),
              note: '存量模板升级',
              publishedBy: '系统升级',
            });
          }
        }
        // 只写版本指针，不改旧的并发校验版本、启用状态、业务配置、修改时间和历史打印记录。
        if (releases.length) {
          await history.bulkCreate(releases, { transaction });
          await templates.update(
            { publishedVersion: 1 },
            { where: { id: releases.map((row) => row.templateId), publishedVersion: null }, silent: true, transaction },
          );
        }
        if (draftIds.length) {
          await templates.update(
            { publishedVersion: 0 },
            { where: { id: draftIds, publishedVersion: null }, silent: true, transaction },
          );
        }
        return rows[rows.length - 1].get('id');
      });
      if (next == null) return;
      lastId = next;
    }
  }

  async down() {
    // 回退插件包时保留发布历史。
  }
}
