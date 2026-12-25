export const tables = {
  template: 'o_printer_template',
  templateVersion: 'o_printer_template_version',
  templateType: 'o_printer_template_type',
  model: 'o_printer_model',
  modelField: 'o_printer_model_field',
  mapping: 'o_printer_mapping',
  mappingDetail: 'o_printer_mapping_detail',
  record: 'o_printer_record',
  recordDetail: 'o_printer_record_detail',
  templateSnapshot: 'o_printer_template_snapshot',
  reprintLog: 'o_printer_reprint_log',
  layout: 'o_printer_layout',
} as const;

// 服务内部表不通过 db2cm 登记，不向业务表选择器提供字段。
export const mcpTables = {
  settings: 'o_printer_mcp_settings',
  keys: 'o_printer_mcp_keys',
  drafts: 'o_printer_mcp_drafts',
} as const;
