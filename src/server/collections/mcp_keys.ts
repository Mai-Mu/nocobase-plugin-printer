import { defineCollection } from '@nocobase/database';
import { mcpTables } from '../tables';

export default defineCollection({
  name: mcpTables.keys,
  origin: '@orchisky/plugin-printer',
  hidden: true,
  dumpRules: 'skipped',
  migrationRules: ['schema-only'],
  fields: [
    { name: 'id', type: 'bigInt', primaryKey: true, allowNull: false, autoIncrement: true },
    { name: 'userId', type: 'bigInt', allowNull: false },
    { name: 'name', type: 'string', allowNull: false },
    { name: 'digest', type: 'string', hidden: true, allowNull: false, unique: true },
    { name: 'pageUid', type: 'string', allowNull: false },
    { name: 'blockUid', type: 'string', allowNull: false },
    { name: 'pageUrl', type: 'text', allowNull: false },
    { name: 'createdAt', type: 'date', allowNull: false },
  ],
  indexes: [{ fields: ['userId'] }],
});
