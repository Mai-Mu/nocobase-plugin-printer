import { Migration } from '@nocobase/server';
import { registerPrinterCollections } from '../catalog';

export default class extends Migration {
  on = 'afterSync';

  async up() {
    await registerPrinterCollections(this.db);
  }

  async down() {
    // 保留关联和原有引用列，避免宿主删除关联字段时一并删除历史键值。
  }
}
