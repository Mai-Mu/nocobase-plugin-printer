import React from 'react';
import { Form, Input, Select } from 'antd';
import type { PrinterCollection } from '../../common/contracts';
import { FieldTreeSelect } from '../FieldTreeSelect';
import { selectProps } from '../fields-derive';
import { useT } from '../locale';

// 工单名称可来自单值关联，序列号下拉只取目标表的普通字段。二者都不写进模板。
export function SerialFields({ source, target }: { source?: PrinterCollection; target?: PrinterCollection }) {
  const t = useT();
  const fields = (target?.fields || []).filter(
    (f) => !f.target && !f.multiple && !['array', 'json', 'jsonb', 'object', 'virtual', 'password'].includes(f.type),
  );
  return (
    <>
      <Form.Item
        style={{ marginBottom: 0 }}
        label={t('Serial.GroupField')}
        name={['serial', 'groupField']}
        tooltip={t('Serial.GroupHint')}
      >
        <FieldTreeSelect
          key={source?.name}
          fields={source?.fields || []}
          kind="value"
          disabled={!source}
          allowClear
          placeholder={t('Serial.GroupDefault')}
        />
      </Form.Item>
      <Form.Item
        style={{ marginBottom: 0 }}
        label={t('Serial.LabelField')}
        name={['serial', 'labelField']}
        tooltip={t('Serial.LabelHint')}
      >
        <Select
          {...selectProps}
          allowClear
          disabled={!target}
          placeholder={t('Serial.LabelDefault')}
          options={fields.map((f) => ({
            value: f.value,
            label: f.label === f.value ? f.label : f.label + ' · ' + f.value,
          }))}
        />
      </Form.Item>
      <Form.Item
        style={{ marginBottom: 0 }}
        label={t('Serial.LabelTitle')}
        name={['serial', 'labelTitle']}
        tooltip={t('Serial.TitleHint')}
      >
        <Input allowClear maxLength={60} placeholder={t('Serial.TitleDefault')} />
      </Form.Item>
    </>
  );
}
