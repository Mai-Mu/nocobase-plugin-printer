import { definePrinterCollection } from '../catalog';

// 历史只保存发布版式，名称、规则和拼版继续由模板及其配置管理。
export default definePrinterCollection({
  name: 'o_printer_template_version',
  fields: [
    { name: 'templateId', type: 'bigInt', allowNull: false },
    { name: 'publishedVersion', type: 'integer', allowNull: false },
    { name: 'template', type: 'json', allowNull: false },
    { name: 'note', type: 'text', allowNull: false },
    { name: 'publishedBy', type: 'string', allowNull: false },
  ],
  indexes: [{ fields: ['templateId', 'publishedVersion'], unique: true }],
});
