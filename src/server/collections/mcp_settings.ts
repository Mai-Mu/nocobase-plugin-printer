import { defineCollection } from '@nocobase/database';
import { mcpTables } from '../tables';

export default defineCollection({
  name: mcpTables.settings,
  origin: '@orchisky/plugin-printer',
  hidden: true,
  dumpRules: 'skipped',
  migrationRules: ['schema-only'],
  autoGenId: false,
  filterTargetKey: 'name',
  fields: [
    { name: 'name', type: 'string', primaryKey: true, allowNull: false },
    { name: 'enabled', type: 'boolean', defaultValue: false, allowNull: false },
    { name: 'identity', type: 'json', allowNull: true },
  ],
});
