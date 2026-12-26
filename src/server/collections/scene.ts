import { defineCollection } from '@nocobase/database';
import { integrationTables } from '../tables';

export default defineCollection({
  name: integrationTables.scenes,
  origin: '@orchisky/plugin-printer',
  hidden: true,
  autoGenId: false,
  filterTargetKey: 'code',
  fields: [
    { name: 'code', type: 'string', primaryKey: true, allowNull: false },
    { name: 'typeCode', type: 'string', allowNull: false },
    { name: 'revision', type: 'integer', allowNull: false },
    { name: 'config', type: 'json', allowNull: false },
    { name: 'updatedAt', type: 'date', allowNull: false },
  ],
  indexes: [{ fields: ['typeCode'] }],
});
