import { defineCollection } from '@nocobase/database';
import { internalReference, preservePrinterIndexes } from '../associations';
import { integrationTables, tables } from '../tables';

export default defineCollection({
  name: integrationTables.scenes,
  origin: '@orchisky/plugin-printer',
  hidden: true,
  autoGenId: false,
  filterTargetKey: 'code',
  hooks: { beforeSync: preservePrinterIndexes },
  fields: [
    { name: 'code', type: 'string', primaryKey: true, allowNull: false },
    { name: 'typeCode', type: 'string', allowNull: false, isForeignKey: true },
    internalReference('assocPrintType', tables.templateType, 'typeCode', 'code'),
    { name: 'revision', type: 'integer', allowNull: false },
    { name: 'config', type: 'json', allowNull: false },
    { name: 'updatedAt', type: 'date', allowNull: false },
  ],
  indexes: [{ fields: ['typeCode'] }],
});
