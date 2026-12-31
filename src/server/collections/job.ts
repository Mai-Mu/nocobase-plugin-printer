import { defineCollection } from '@nocobase/database';
import { internalReference, preservePrinterIndexes } from '../associations';
import { integrationTables } from '../tables';

// 每个调用方的请求号占一行。渲染文件不入库，正式打印复用已有的历史批次和版式快照。
export default defineCollection({
  name: integrationTables.jobs,
  origin: '@orchisky/plugin-printer',
  hidden: true,
  dumpRules: 'skipped',
  migrationRules: ['schema-only'],
  autoGenId: false,
  filterTargetKey: 'jobId',
  hooks: { beforeSync: preservePrinterIndexes },
  fields: [
    { name: 'jobId', type: 'string', primaryKey: true, allowNull: false },
    { name: 'dedupe', type: 'string', unique: true, allowNull: false },
    { name: 'requestId', type: 'string', allowNull: false },
    { name: 'owner', type: 'string', allowNull: false },
    { name: 'channel', type: 'string', allowNull: false },
    { name: 'sceneCode', type: 'string', allowNull: false, isForeignKey: true },
    internalReference('assocScene', integrationTables.scenes, 'sceneCode', 'code'),
    { name: 'revision', type: 'integer', allowNull: false },
    { name: 'action', type: 'string', allowNull: false },
    { name: 'status', type: 'string', allowNull: false },
    { name: 'attempts', type: 'integer', allowNull: false },
    { name: 'inputHash', type: 'string', allowNull: false },
    { name: 'snapshot', type: 'json' },
    { name: 'result', type: 'json' },
    { name: 'errorStatus', type: 'integer' },
    { name: 'createdAt', type: 'date', allowNull: false },
    { name: 'updatedAt', type: 'date', allowNull: false },
  ],
  indexes: [{ fields: ['createdAt'] }, { fields: ['sceneCode'] }, { fields: ['owner'] }],
});
