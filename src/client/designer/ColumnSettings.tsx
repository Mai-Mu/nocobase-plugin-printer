import React from 'react';
import { barcodeFormats as codes } from '../../common/template-schema';
import { Help } from '../Help';
import { Checkbox, Collapse, Input, InputNumber } from 'antd';
import { useKitTheme } from '@orchisky/client-kit/client';
import { useT } from '../locale';
import { tableSection } from '../engine/paper-style';
import { Field, CopyPrompt, PropertySelect } from './Controls';
import { DateFormat } from './DateFormat';
import { matrixTypes } from './inspector-derive';

type Options = Record<string, any>;
const align = { left: '左对齐', center: '居中', right: '右对齐', justify: '两端对齐' };
const vertical = { top: '顶端对齐', middle: '居中', bottom: '底端对齐' };
const summary = { '': '无', sum: '求和', avg: '平均值', min: '最小值', max: '最大值', count: '计数', text: '固定文本' };

export function ColumnSettings({
  headerDepth = 1,
  column,
  table,
  onChange,
}: {
  column: Options;
  headerDepth?: number;
  table: Options;
  onChange: (patch: Options) => void;
}) {
  const t = useT();
  const theme = useKitTheme();
  const type = column.tableTextType || 'text';
  const dataType = column.dataType;
  const head = tableSection(table, true);
  const body = tableSection(table, false);
  function select(key: string, label: string, options: Record<string, string>, fallback: string, inherited = false) {
    return (
      <Field label={t(label)} hint={key === 'tableSummary' && t('Column.SummaryHint')}>
        <PropertySelect
          aria-label={t(label)}
          allowClear
          fallback={fallback}
          placeholder={(inherited ? t('继承') + ' · ' : '') + t(options[fallback])}
          options={Object.entries(options).map(([value, name]) => ({ value, label: t(name) }))}
          value={column[key] == null ? undefined : String(column[key])}
          onChange={(value) =>
            onChange({
              [key]: value ? (key === 'tableQRCodeLevel' ? Number(value) : value) : undefined,
              ...(key === 'dataType' && value !== dataType
                ? { format: value === 'number' ? 2 : undefined, boolean: undefined, dateScript: undefined }
                : {}),
            })
          }
        />
      </Field>
    );
  }
  function hook(key: 'cellStyler' | 'cellFormatter') {
    const style = key === 'cellStyler';
    const name = t(style ? 'Column.Styler' : 'Column.Formatter');
    const signature = 'function(value, row, index, display, target) {}';
    const prompt = [
      t('Prompt.request'),
      name,
      t('字段名') + ' ' + JSON.stringify(column.field || ''),
      signature,
      t('Column.Args'),
      t(style ? 'Prompt.style' : 'Column.Return'),
      t('Prompt.runtime'),
      t('Prompt.requirement'),
    ].join('\n');
    return (
      <Field
        label={
          <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            {name}
            <CopyPrompt label={name} prompt={prompt} />
          </span>
        }
      >
        <Input.TextArea
          aria-label={name}
          spellCheck={false}
          style={{ fontFamily: theme.fontMono, fontSize: 12 }}
          placeholder={signature}
          rows={4}
          value={column[key] || ''}
          onChange={(e) => onChange({ [key]: e.target.value || undefined })}
        />
      </Field>
    );
  }
  return (
    <div
      style={{
        gridColumn: '1 / -1',
        display: 'grid',
        gridTemplateColumns: 'repeat(4,minmax(0,1fr))',
        gap: 12,
        borderRadius: theme.radiusSm,
        padding: 14,
        backgroundColor: theme.token.colorFillAlter,
      }}
    >
      {select(
        'tableTextType',
        '显示类型',
        { text: '文本', sequence: '序号', barcode: '条形码', qrcode: '二维码', image: '图片' },
        'text',
      )}
      {select('halign', '表头对齐', align, head.textAlign, true)}
      {select('align', '表体对齐', align, body.textAlign, true)}
      {select('vAlign', '上下对齐', vertical, body.verticalAlign, true)}
      <Checkbox
        checked={column.checked !== false}
        onChange={(e) => onChange({ checked: e.target.checked })}
        style={{ alignSelf: 'end' }}
      >
        {t('Template.ColumnVisible')}
      </Checkbox>
      {(headerDepth > 1 || column.colspan > 1 || column.rowspan > 1) && (
        <>
          {(['rowspan', 'colspan'] as const).map((key) => {
            const title = t(key === 'rowspan' ? 'Template.RowSpan' : 'Template.ColSpan');
            return (
              <Field key={key} label={title}>
                <InputNumber
                  aria-label={title}
                  min={1}
                  max={key === 'rowspan' ? headerDepth : 512}
                  precision={0}
                  value={column[key] || 1}
                  style={{ width: '100%' }}
                  onChange={(n) => onChange({ [key]: n > 1 ? n : undefined })}
                />
              </Field>
            );
          })}
        </>
      )}
      {type !== 'image' && type !== 'sequence' && (
        <>
          {select('dataType', '数据类型', { '': '文本', datetime: '日期时间', number: '数值', boolean: '布尔值' }, '')}
          {dataType === 'datetime' && (
            <div style={{ gridColumn: 'span 2' }}>
              <Field label={t('格式')}>
                <DateFormat spec={column} onChange={onChange} />
              </Field>
            </div>
          )}
          {dataType === 'number' && (
            <Field label={t('小数位数')}>
              <InputNumber
                aria-label={t('小数位数')}
                min={0}
                max={12}
                precision={0}
                placeholder={t('保持原样')}
                style={{ width: '100%' }}
                value={column.format ?? null}
                onChange={(v) => onChange({ format: v ?? undefined })}
              />
            </Field>
          )}
          {dataType === 'boolean' && (
            <Field label={t('格式')}>
              <Input
                aria-label={t('格式')}
                allowClear
                placeholder={t('真值:假值')}
                value={column.format || ''}
                onChange={(e) => onChange({ format: e.target.value || undefined })}
              />
            </Field>
          )}
        </>
      )}
      {type === 'barcode' &&
        select('tableBarcodeMode', '条形码格式', Object.fromEntries(codes.map((v) => [v, v])), 'CODE128A')}
      {type === 'qrcode' && select('tableQRCodeType', '二维码类型', matrixTypes, 'qrcode')}
      {type === 'qrcode' &&
        column.tableQRCodeType !== 'datamatrix' &&
        select('tableQRCodeLevel', '二维码容错率', { 0: 'M', 1: 'L', 2: 'H', 3: 'Q' }, '0')}
      {['barcode', 'qrcode', 'image'].includes(type) && (
        <Field label={t('图码高度')}>
          <InputNumber
            aria-label={t('图码高度')}
            min={1}
            precision={0}
            style={{ width: '100%' }}
            suffix="pt"
            value={column.tableColumnHeight ?? null}
            placeholder={type === 'barcode' ? '30' : type === 'image' ? '50' : '20'}
            onChange={(n) => onChange({ tableColumnHeight: n ?? undefined })}
          />
        </Field>
      )}
      {['barcode', 'qrcode'].includes(type) && (
        <Checkbox
          style={{ alignSelf: 'end' }}
          checked={!!column.showCodeTitle}
          onChange={(e) => onChange({ showCodeTitle: e.target.checked })}
        >
          {t('显示码值')}
        </Checkbox>
      )}
      <div
        style={{
          gridColumn: '1/-1',
          display: 'grid',
          gridTemplateColumns: 'repeat(4,minmax(0,1fr))',
          gap: 12,
          alignItems: 'end',
        }}
      >
        {select('tableSummary', '列汇总', summary, '')}
        {column.tableSummary === 'text' ? (
          <Field label={t('汇总文本')}>
            <Input
              aria-label={t('汇总文本')}
              value={column.tableSummaryText || ''}
              onChange={(e) => onChange({ tableSummaryText: e.target.value || undefined })}
            />
          </Field>
        ) : (
          column.tableSummary &&
          column.tableSummary !== 'count' && (
            <Field label={t('汇总小数位')}>
              <InputNumber
                aria-label={t('汇总小数位')}
                min={0}
                max={6}
                precision={0}
                style={{ width: '100%' }}
                placeholder={t('保持原样')}
                value={column.tableSummaryNumFormat == null ? null : Number(column.tableSummaryNumFormat)}
                onChange={(v) => onChange({ tableSummaryNumFormat: v ?? undefined })}
              />
            </Field>
          )
        )}
        {column.tableSummary && select('tableSummaryAlign', '汇总对齐', align, column.align || body.textAlign, true)}
        {column.tableSummary && (
          <Field label={t('Template.SummarySpan')}>
            <InputNumber
              aria-label={t('Template.SummarySpan')}
              min={1}
              max={512}
              precision={0}
              value={column.tableSummaryColspan || 1}
              style={{ width: '100%' }}
              onChange={(n) => onChange({ tableSummaryColspan: n > 1 ? n : undefined })}
            />
          </Field>
        )}
        {column.tableSummary && (
          <Checkbox
            checked={column.tableSummaryTitle !== false}
            onChange={(e) => onChange({ tableSummaryTitle: e.target.checked })}
          >
            {t('Template.SummaryTitle')}
          </Checkbox>
        )}
      </div>
      <Collapse
        size="small"
        ghost
        style={{ gridColumn: '1/-1' }}
        defaultActiveKey={column.cellFormatter || column.cellStyler ? ['scripts'] : []}
        items={[
          {
            key: 'scripts',
            label: (
              <>
                {t('单元格函数')}
                <Help title={t('Column.Args')} />
              </>
            ),
            children: (
              <>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                  {hook('cellFormatter')}
                  {hook('cellStyler')}
                </div>
              </>
            ),
          },
        ]}
      />
    </div>
  );
}
