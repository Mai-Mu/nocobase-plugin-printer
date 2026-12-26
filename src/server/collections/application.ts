import { defineCollection } from '@nocobase/database';
import { integrationTables } from '../tables';

export default defineCollection({
  name: integrationTables.apps,
  origin: '@orchisky/plugin-printer',
  hidden: true,
  dumpRules: 'skipped',
  migrationRules: ['schema-only'],
  autoGenId: false,
  filterTargetKey: 'code',
  fields: [
    { name: 'code', type: 'string', primaryKey: true, allowNull: false },
    { name: 'revision', type: 'integer', allowNull: false },
    { name: 'config', type: 'json', allowNull: false },
    { name: 'digest', type: 'string', hidden: true, unique: true, allowNull: true },
    { name: 'minute', type: 'integer' },
    { name: 'requests', type: 'integer' },
    { name: 'lastUsedAt', type: 'date' },
    { name: 'updatedAt', type: 'date', allowNull: false },
  ],
});
