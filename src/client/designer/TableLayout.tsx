import React from 'react';
import { Checkbox, InputNumber, Select } from 'antd';
import { Field } from './Controls';
import { useT } from '../locale';
import type { Options } from '../../common/design-model';

// 只有正在输出的明细列可供分组。删列时同步清除该列的分组条件。
function groupColumns(columns: Options[][]) {
  return new Map<string, string>(
    columns
      .flat()
      .filter((c) => c.checked !== false && c.field && c.tableTextType !== 'sequence')
      .map((c) => [c.field, c.title ? c.title + ' · ' + c.field : c.field]),
  );
}
export function tableColumnsPatch(columns: Options[][], options: Options) {
  const fields = groupColumns(columns);
  const groupFields = options.groupFields?.filter((key: string) => fields.has(key));
  return { columns, groupFields: groupFields?.length ? groupFields : undefined };
}

export function TableLayout({
  options: o,
  update,
}: {
  options: Options;
  update: (key: string, value: unknown) => void;
}) {
  const t = useT();
  const fields = groupColumns(o.columns || []);
  const number = (key: string, label: string, min: number, max: number, decimal = false) => (
    <Field label={t(label)}>
      <InputNumber
        aria-label={t(label)}
        style={{ width: '100%' }}
        precision={decimal ? 2 : 0}
        min={min}
        max={max}
        value={o[key]}
        step={decimal ? 0.1 : 1}
        onChange={(v) => update(key, v ?? undefined)}
        placeholder={key === 'maxRows' ? t('不限') : String(min)}
      />
    </Field>
  );
  const grouped = !!o.groupFields?.length;
  return (
    <>
      <Field wide label={t('Template.GroupBy')}>
        <Select
          mode="multiple"
          allowClear
          aria-label={t('Template.GroupBy')}
          style={{ width: '100%' }}
          placeholder={t('Template.NoGrouping')}
          value={o.groupFields || []}
          options={Array.from(fields, ([value, label]) => ({ value, label }))}
          onChange={(v) => update('groupFields', v.length ? v : undefined)}
        />
      </Field>
      {grouped && (
        <>
          <Checkbox
            checked={!!o.rowsColumnsMergeClean}
            onChange={(e) => update('rowsColumnsMergeClean', e.target.checked)}
          >
            {t('Template.Merge')}
          </Checkbox>
          <Checkbox
            checked={!!o.groupSequenceContinue}
            onChange={(e) => update('groupSequenceContinue', e.target.checked)}
          >
            {t('Template.Continuous')}
          </Checkbox>
        </>
      )}
      {number('gridColumns', 'Template.Lanes', 1, 64)}
      {number('maxRows', 'Template.MaxRows', 1, 65536)}
      {o.gridColumns > 1 && (
        <>
          {number('gridColumnsGutter', 'Template.LaneGap', 0, 100000, true)}
          <Field label={t('Template.Direction')}>
            <Select
              aria-label={t('Template.Direction')}
              style={{ width: '100%' }}
              value={o.gridColumnsDirection || 'vertical'}
              options={['vertical', 'horizontal'].map((value) => ({
                value,
                label: t(value === 'vertical' ? 'Template.Down' : 'Template.Across'),
              }))}
              onChange={(v) => update('gridColumnsDirection', v)}
            />
          </Field>
        </>
      )}
      <Checkbox checked={!!o.autoCompletion} onChange={(e) => update('autoCompletion', e.target.checked)}>
        {t('Template.Fill')}
      </Checkbox>
      <Checkbox
        checked={o.tableFooterRepeat !== 'no'}
        onChange={(e) => update('tableFooterRepeat', e.target.checked ? undefined : 'no')}
      >
        {t('Template.Totals')}
      </Checkbox>
    </>
  );
}
