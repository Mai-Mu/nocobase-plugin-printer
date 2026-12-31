import { defineCollection } from '@nocobase/database';
import { internalReference, preservePrinterIndexes } from '../associations';
import { mcpTables, tables } from '../tables';

// 只保存首次导入的摘要和模板 ID，手动编辑模板不会改变重试命中的记录。
export default defineCollection({
  name: mcpTables.drafts,
  origin: '@orchisky/plugin-printer',
  hidden: true,
  autoGenId: false,
  filterTargetKey: 'draftKey',
  hooks: { beforeSync: preservePrinterIndexes },
  fields: [
    { name: 'draftKey', type: 'string', primaryKey: true, allowNull: false },
    { name: 'templateId', type: 'bigInt', allowNull: false, unique: true, isForeignKey: true },
    internalReference('assocTemplate', tables.template, 'templateId', 'id'),
  ],
});
