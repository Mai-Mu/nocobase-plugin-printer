import { defaultQrQuietZone, editAtom, storeAtom, editColumns, storeColumns } from '../../common/design-model';
import { barcodeFormats, checkColumns, checkExpression } from '../../common/template-schema';
import React, { useState } from 'react';
import { Help } from '../Help';
import { Button, Checkbox, Collapse, Input, InputNumber, Space, Tabs, Upload } from 'antd';
import { DeleteOutlined, LockOutlined, UnlockOutlined, UploadOutlined } from '@ant-design/icons';
import { useKitTheme } from '@orchisky/client-kit/client';
import { useT } from '../locale';
import type { FieldNode } from '../../common/contracts';
import { Binding, ColumnEditor } from './Bindings';
import { FormatEditor } from './FormatEditor';
import { activeParts, sequencePatch } from './bindings-derive';
import { ChoiceKey, choicePatch, defaultChoice, matrixTypes } from './inspector-derive';
import { Item, geometry, kindOf, patchItem, positionFixed, ratioLocked, resizeItem, round } from './designer-derive';
import { functionPrompt, signature } from './function-prompt';

import { TableLayout, tableColumnsPatch } from './TableLayout';
import { BorderEditor } from './BorderEditor';
import { DateFormat } from './DateFormat';
import { ColorInput, FontInput, CopyPrompt, Field, fieldGrid, PropertySelect } from './Controls';
import { defaultElementFont, tableSection } from '../engine/paper-style';

interface InspectorProps {
  variables?: string[];
  layoutLocked: boolean;
  panelFont?: string;
  fields: FieldNode[];
  item: Item;
  onUpdate: (next: Item) => void;
  onDelete: () => void;
  onBack: () => void;
}

function ExpressionInput({
  value,
  change,
}: {
  value?: Record<string, any>[];
  change: (next?: Record<string, any>[]) => void;
}) {
  const t = useT();
  const [draft, setDraft] = useState<string>();
  return (
    <Field wide label={t('拼接规则 JSON')}>
      <Input.TextArea
        rows={5}
        aria-label={t('拼接规则 JSON')}
        status={draft == null ? undefined : 'error'}
        value={draft ?? JSON.stringify((value || []).map(storeAtom), null, 2)}
        onChange={(e) => {
          try {
            const parts = JSON.parse(e.target.value);
            if (!Array.isArray(parts)) throw new Error();
            if (parts.length) checkExpression(parts);
            setDraft(undefined);
            change(parts.length ? parts.map(editAtom) : undefined);
          } catch {
            setDraft(e.target.value);
          }
        }}
      />
      {draft != null && <span role="alert">{t('Template.ExpressionInvalid')}</span>}
    </Field>
  );
}

function TableColumns({ value, onChange }: { value: any; onChange: (v: any) => void }) {
  const t = useT();
  const theme = useKitTheme();
  const [draft, setDraft] = useState<string>();
  return (
    <>
      <Input.TextArea
        rows={4}
        value={draft ?? JSON.stringify(storeColumns(value || [[]]), null, 2)}
        status={draft != null ? 'error' : undefined}
        style={{ fontFamily: theme.fontMono, fontSize: 12 }}
        onChange={(e) => {
          const text = e.target.value;
          try {
            const rows = JSON.parse(text);
            checkColumns(rows);
            setDraft(undefined);
            onChange(editColumns(rows));
          } catch {
            setDraft(text);
          }
        }}
      />
      {draft != null && <span style={{ color: theme.danger, fontSize: 12 }}>{t('Template.InvalidColumns')}</span>}
    </>
  );
}

export function Inspector({
  variables = [],
  fields,
  item,
  onUpdate,
  onDelete,
  onBack,
  layoutLocked,
  panelFont,
}: InspectorProps) {
  const t = useT();
  const theme = useKitTheme();
  const o = item.options;
  const kind = kindOf(item);
  const table = kind === 'table' || kind === 'emptyTable';
  const shape = ['rect', 'oval', 'hline', 'vline'].includes(kind);
  const update = (key: string, value: any) => onUpdate(patchItem(item, { [key]: value }));
  const text = (key: string, label: string, rows = 0, placeholder = '') => {
    let data = o[key] ?? '';
    if (typeof data === 'object') data = JSON.stringify(data);
    const props = {
      'aria-label': t(label),
      value: String(data ?? ''),
      placeholder,
      onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => update(key, e.target.value),
    };
    const hook = key === 'formatter' || key === 'styler' ? key : null;
    const caption = hook ? (
      <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <span>
          {t(label)}
          {table && key === 'formatter' && <Help title={t('Table.HooksHint')} />}
        </span>
        <CopyPrompt label={t(label)} prompt={functionPrompt(item, hook, t)} />
      </span>
    ) : (
      t(label)
    );
    return (
      <Field key={key} label={caption} wide>
        {rows ? (
          <Input.TextArea
            {...props}
            rows={rows}
            style={rows > 3 ? { fontFamily: theme.fontMono, fontSize: 12 } : undefined}
          />
        ) : (
          <Input {...props} />
        )}
      </Field>
    );
  };
  const fontDefault = defaultElementFont(kind, panelFont);
  const defaults: Record<string, string | number> = {
    fontSize: 9,
    lineHeight: table ? tableSection(o, false).lineHeight : 9.75,
    letterSpacing: 0,
    transform: '0°',
    zIndex: 0,
    barWidth: 1,
    quietZone: kind === 'barcode' ? 10 : o.qrcodeType === 'datamatrix' ? 1 : defaultQrQuietZone,
    paddingLeft: table ? 4 : 0,
    paddingRight: table ? 4 : 0,
    tableHeaderRowHeight: 18,
    tableBodyRowHeight: 18,
    tableHeaderFontSize: o.fontSize ?? 9,
    tableHeaderLineHeight: tableSection(o, true).lineHeight,
  };
  const numeric = (key: string, label: string, min?: number) => (
    <Field
      key={key}
      label={t(label)}
      hint={
        key === 'quietZone' && kind === 'qrcode' && o.qrcodeType !== 'datamatrix'
          ? t('Template.QrQuietHint')
          : (key === 'tableHeaderRowHeight' || key === 'tableBodyRowHeight') && t('Table.RowHint')
      }
    >
      <InputNumber
        aria-label={t(label)}
        disabled={layoutLocked && key === 'transform'}
        style={{ width: '100%' }}
        placeholder={String(defaults[key] ?? 0)}
        min={min}
        step={key === 'quietZone' || key === 'zIndex' ? 1 : 0.1}
        precision={key === 'quietZone' || key === 'zIndex' ? 0 : undefined}
        max={key === 'quietZone' ? (kind === 'barcode' ? 64 : 32) : undefined}
        value={o[key] == null ? null : Number(o[key])}
        onChange={(n) => update(key, n ?? undefined)}
      />
    </Field>
  );
  const choose = (key: ChoiceKey, label: string, choices: Record<string, string>, wide = false) => (
    <Field key={key} label={t(label)} wide={wide}>
      <PropertySelect
        fallback={defaultChoice(key, kind)}
        aria-label={t(label)}
        allowClear
        value={o[key] == null ? undefined : String(o[key])}
        options={Object.entries(choices).map(([value, name]) => ({ value, label: t(name) }))}
        onChange={(value) => onUpdate(patchItem(item, choicePatch(key, value, o.dataType)))}
      />
    </Field>
  );
  const toggle = (key: ChoiceKey, label: string) => choose(key, label, { true: '是', false: '否' });
  const color = (key: string, label: string, fallback?: string) => (
    <Field key={key} label={t(label)}>
      <ColorInput
        label={t(label)}
        placeholder={fallback || (key === 'backgroundColor' ? t('透明') : '#000000')}
        value={o[key]}
        onChange={(value) => update(key, value)}
      />
    </Field>
  );
  const font = (key = 'fontFamily', fallback = fontDefault) => (
    <Field wide label={t('字体')}>
      <FontInput label={t('字体')} placeholder={fallback} value={o[key]} onChange={(value) => update(key, value)} />
    </Field>
  );
  const pair = (mode: 'coordinateSync' | 'widthHeightSync') => {
    const pos = mode === 'coordinateSync';
    const linked = pos ? !!o.coordinateSync : ratioLocked(item);
    const disabled = layoutLocked || (pos && positionFixed(item));
    const b = geometry(item);
    const input = (key: keyof typeof b, label: string, other: keyof typeof b) => (
      <InputNumber
        value={round(b[key])}
        disabled={disabled}
        aria-label={t(label)}
        step={0.01}
        precision={2}
        min={pos ? undefined : 0.01}
        style={{ flex: 1, width: 0 }}
        controls={false}
        prefix={
          <span style={{ fontSize: 10, color: theme.textMuted }}>
            {key === 'left' ? 'X' : key === 'top' ? 'Y' : key === 'width' ? 'W' : 'H'}
          </span>
        }
        onChange={(v) => {
          if (v == null || v === round(b[key])) return;
          if (!pos) {
            onUpdate(key === 'width' ? resizeItem(item, round(v)) : resizeItem(item, undefined, round(v)));
            return;
          }
          const patch: Record<string, number> = { [key]: round(v) };
          if (linked) patch[other] = round(b[other] + v - b[key]);
          onUpdate(patchItem(item, patch));
        }}
      />
    );
    return (
      <Field wide label={t(pos ? '位置坐标（pt）' : '宽高大小（pt）')}>
        <div style={{ display: 'flex', gap: 2 }}>
          {pos ? input('left', '横坐标', 'top') : input('width', '宽度', 'height')}
          <Button
            type="text"
            size="small"
            icon={linked ? <LockOutlined /> : <UnlockOutlined />}
            aria-pressed={linked}
            disabled={disabled}
            title={t('同步调整')}
            onClick={() => update(mode, !linked)}
          />
          {pos ? input('top', '纵坐标', 'left') : input('height', '高度', 'width')}
        </div>
      </Field>
    );
  };
  const field = o.field ?? '';
  const columns = o.columns;
  const supportsFormat = !table && !shape;
  const parts = supportsFormat ? activeParts(o) : undefined;
  const formatEditor = (
    <FormatEditor
      fields={fields}
      variables={variables}
      parsed={parts}
      required={o.required}
      onChange={(format) => onUpdate(patchItem(item, sequencePatch(format)))}
    />
  );
  const basic = (
    <div style={fieldGrid}>
      {!shape && (
        <>
          {text('title', '标题', 2)}
          <Field wide label={t(table ? '关联明细' : '字段名')}>
            <Binding
              fields={fields}
              table={table}
              value={field}
              managed={!!parts}
              onChange={(value) => update('field', value)}
            />
            <Checkbox checked={!!o.required} onChange={(e) => update('required', e.target.checked)}>
              {t('打印必填')}
            </Checkbox>
            {supportsFormat && formatEditor}
          </Field>
          {kind === 'image' ? (
            <>
              <Upload
                accept="image/png,image/jpeg,image/webp,image/bmp,image/gif"
                showUploadList={false}
                beforeUpload={(file) => {
                  if (/^image\/(png|jpeg|webp|gif|bmp)$/.test(file.type)) {
                    const reader = new FileReader();
                    reader.onload = () => update('src', reader.result);
                    reader.readAsDataURL(file);
                  }
                  return false;
                }}
              >
                <Button icon={<UploadOutlined />}>{t('选择图片')}</Button>
              </Upload>
              <Button onClick={() => update('src', undefined)}>{t('清除图片')}</Button>
              {choose('fit', '图片适配', { contain: '完整显示', cover: '覆盖', fill: '拉伸' }, true)}
            </>
          ) : kind === 'html' ? (
            text('content', '内容', 4)
          ) : (
            text('testData', '测试数据', table ? 4 : 0)
          )}
          {table && (
            <>
              <Field wide label={t('表格列')}>
                <ColumnEditor
                  fields={fields}
                  path={field}
                  value={columns}
                  options={o}
                  onChange={(v) => {
                    const newSummary =
                      o.tableFooterRepeat === 'no' &&
                      v.some((row, i) =>
                        row.some((col, j) => col.tableSummary && col.tableSummary !== columns?.[i]?.[j]?.tableSummary),
                      );
                    onUpdate(
                      patchItem(item, {
                        ...tableColumnsPatch(v, o),
                        ...(newSummary && { tableFooterRepeat: undefined }),
                      }),
                    );
                  }}
                />
              </Field>
              <div style={{ gridColumn: '1/-1' }}>
                <Checkbox
                  checked={o.pageSubtotal ?? o.tableFooterRepeat === 'page'}
                  onChange={(e) =>
                    onUpdate(patchItem(item, { pageSubtotal: e.target.checked, tableFooterRepeat: undefined }))
                  }
                >
                  {t('每页小计')}
                </Checkbox>
                <Help title={t('Column.SummaryHint')} />
              </div>
              <Collapse
                ghost
                size="small"
                style={{ gridColumn: '1 / -1' }}
                items={[
                  {
                    key: 'json',
                    label: t('表格列 JSON'),
                    children: (
                      <TableColumns
                        value={columns}
                        onChange={(v) => onUpdate(patchItem(item, tableColumnsPatch(v, o)))}
                      />
                    ),
                  },
                ]}
              />
            </>
          )}
        </>
      )}
      {pair('coordinateSync')}
      {pair('widthHeightSync')}
      {!shape && !table && choose('hideTitle', '标题显示隐藏', { true: '隐藏', false: '显示' })}
      {toggle('fixed', '位置固定')}
    </div>
  );
  const style = (
    <div style={fieldGrid}>
      {supportsFormat &&
        choose(
          'dataType',
          '数据类型',
          { '': '文本', datetime: '日期时间', boolean: '布尔值', number: '数值', format: '多字段拼接' },
          true,
        )}
      {o.dataType === 'format' && supportsFormat && <div style={{ gridColumn: '1 / -1' }}>{formatEditor}</div>}
      {o.dataType === 'datetime' ? (
        <Field wide label={t('格式')}>
          <DateFormat spec={o} onChange={(patch) => onUpdate(patchItem(item, patch))} />
        </Field>
      ) : o.dataType === 'boolean' ? (
        text('format', '格式', 0, t('真值:假值'))
      ) : (
        o.dataType === 'format' && (
          <ExpressionInput value={parts} change={(v) => onUpdate(patchItem(item, sequencePatch(v)))} />
        )
      )}
      {o.dataType === 'number' && (
        <Field label={t('小数位数')}>
          <InputNumber
            style={{ width: '100%' }}
            aria-label={t('小数位数')}
            min={0}
            max={12}
            precision={0}
            value={o.format ?? 2}
            onChange={(v) => update('format', v ?? 2)}
          />
        </Field>
      )}
      {font()}
      {numeric('fontSize', '字体大小', 0.1)}
      {choose('fontWeight', '字体粗细', {
        normal: '常规',
        bold: '加粗',
        lighter: '细体',
        '500': '500',
        '600': '600',
        '700': '700',
      })}
      {numeric('letterSpacing', '字间距')}
      {choose('fontStyle', '字体样式', { normal: '常规', italic: '斜体' })}
      {color('color', '字体颜色')}
      {color('backgroundColor', '背景颜色')}
      {choose('textDecoration', '文本修饰', { none: '无', underline: '下划线', 'line-through': '删除线' })}
      {choose('textAlign', '左右对齐', { left: '左对齐', center: '居中', right: '右对齐', justify: '两端对齐' })}
      {choose('textContentVerticalAlign', '上下对齐', { top: '顶端对齐', middle: '居中', bottom: '底端对齐' })}
      {choose('textContentWrap', '文本换行', { '': '自动换行', nowrap: '不换行', clip: '裁切', ellipsis: '省略号' })}
      {numeric('lineHeight', '字体行高', 0.1)}
      {numeric('transform', '旋转角度')}
      {numeric('zIndex', '元素层级')}
    </div>
  );
  function tableStyle(header: boolean) {
    const select = (key: string, label: string, choices: Record<string, string>, fallback: string) => (
      <Field key={key} label={t(label)}>
        <PropertySelect
          allowClear
          aria-label={t(label)}
          fallback={fallback}
          value={o[key] == null ? undefined : String(o[key])}
          options={Object.entries(choices).map(([value, name]) => ({ value, label: t(name) }))}
          onChange={(value) => update(key, value ?? undefined)}
        />
      </Field>
    );
    const body = tableSection(o, false);
    return (
      <div style={fieldGrid}>
        {header && choose('tableHeaderRepeat', '表头显示', { page: '每页重复', first: '仅首页', none: '隐藏' }, true)}
        {font(header ? 'tableHeaderFontFamily' : 'fontFamily', header ? o.fontFamily || fontDefault : fontDefault)}
        {numeric(header ? 'tableHeaderFontSize' : 'fontSize', '字体大小', 0.1)}
        {select(
          header ? 'tableHeaderFontWeight' : 'fontWeight',
          '字体粗细',
          { normal: '常规', bold: '加粗', lighter: '细体', '500': '500', '600': '600', '700': '700' },
          header ? 'bold' : 'normal',
        )}
        {numeric(header ? 'tableHeaderRowHeight' : 'tableBodyRowHeight', header ? '表头行高' : '表格行高', 0.1)}
        {numeric(header ? 'tableHeaderLineHeight' : 'lineHeight', '字体行高', 0.1)}
        {select(
          header ? 'tableHeaderAlign' : 'textAlign',
          '左右对齐',
          { left: '左对齐', center: '居中', right: '右对齐', justify: '两端对齐' },
          header ? body.textAlign : 'left',
        )}
        {select(
          header ? 'tableHeaderVerticalAlign' : 'textContentVerticalAlign',
          '上下对齐',
          { top: '顶端对齐', middle: '居中', bottom: '底端对齐' },
          header ? body.verticalAlign : 'middle',
        )}
        {color(header ? 'tableHeaderColor' : 'color', '字体颜色', header ? body.color : '#000000')}
        {color(header ? 'tableHeaderBackground' : 'backgroundColor', '背景颜色', header ? '#e8e8e8' : t('透明'))}
        {select(
          header ? 'tableHeaderFontStyle' : 'fontStyle',
          '字体样式',
          { normal: '常规', italic: '斜体' },
          header ? body.fontStyle : 'normal',
        )}
        {!header && numeric('letterSpacing', '字间距')}
      </div>
    );
  }
  const border = (
    <div style={fieldGrid}>
      <BorderEditor item={item} onChange={(borderEdges) => update('borderEdges', borderEdges)} />
      {!table && numeric('borderRadius', '圆角', 0)}
      {numeric('paddingLeft', '左内边距', 0)}
      {numeric('paddingTop', '上内边距', 0)}
      {numeric('paddingRight', '右内边距', 0)}
      {numeric('paddingBottom', '下内边距', 0)}
    </div>
  );
  const advanced = (
    <div style={fieldGrid}>
      {['text', 'customText', 'barcode', 'qrcode'].includes(kind) && (
        <>
          <Field label={t('打印类型')}>
            <PropertySelect
              fallback={defaultChoice('textType', kind)}
              aria-label={t('打印类型')}
              value={kind === 'customText' ? 'text' : kind}
              options={['text', 'barcode', 'qrcode'].map((type) => ({
                value: type,
                label: t(type === 'text' ? '文本' : type === 'barcode' ? '条形码' : '二维码'),
              }))}
              onChange={(value) => update('textType', value)}
            />
          </Field>
          {kind === 'barcode' && (
            <>
              {choose(
                'barcodeMode',
                '条形码格式',
                Object.fromEntries(barcodeFormats.map((f) => [f, f === 'codabar' ? 'Codabar' : f])),
              )}
              {choose('barTextMode', '条码文本模式', { svg: 'SVG', text: '文本' })}
              {numeric('barWidth', '条码宽度', 0)}
              {toggle('barAutoWidth', '条码自动增宽')}
            </>
          )}
          {kind === 'qrcode' && (
            <>
              {choose('qrcodeType', '二维码类型', matrixTypes)}
              {o.qrcodeType !== 'datamatrix' &&
                choose('qrCodeLevel', '二维码容错率', { 0: 'M', 1: 'L', 2: 'H', 3: 'Q' })}
            </>
          )}
        </>
      )}
      {['barcode', 'qrcode'].includes(kind) && numeric('quietZone', 'Template.Quiet', 0)}
      {toggle('pageBreak', '强制分页')}
      {choose('showInPage', '显示规则', {
        all: '全部',
        none: 'Template.Hidden',
        first: '首页',
        last: '末页',
        odd: '奇数页',
        even: '偶数页',
      })}
      {choose('unShowInPage', '隐藏规则', { '': '不隐藏', first: '首页', last: '末页', odd: '奇数页', even: '偶数页' })}
      {choose('axis', '拖动方向', { '': '自由拖动', x: '水平', y: '垂直' })}
      {['text', 'customText', 'longText'].includes(kind) &&
        choose('upperCase', '转大小写', { '': '保持原样', 1: '大写', 2: '小写' }, true)}
      {table && (
        <>
          <TableLayout options={o} update={update} />
          {numeric('transform', '旋转角度')}
          {numeric('zIndex', '元素层级')}
        </>
      )}
      {text('formatter', table ? '整表格式化函数' : '格式化函数', 5, signature(item, 'formatter'))}
      {text('styler', table ? '整表样式函数' : '样式函数', 5, signature(item, 'styler'))}
    </div>
  );

  return (
    <>
      <div style={{ overflowY: 'auto', minHeight: 0, flex: 1, padding: '0 14px 14px' }}>
        <Tabs
          size="small"
          tabBarGutter={table ? 19 : 28}
          items={[
            { key: 'basic', label: t('基础'), children: basic },
            ...(table
              ? [
                  { key: 'head', label: t('表头'), children: tableStyle(true) },
                  { key: 'body', label: t('表体'), children: tableStyle(false) },
                ]
              : [{ key: 'style', label: t('样式'), children: style }]),
            { key: 'border', label: t('边框'), children: border },
            { key: 'advanced', label: t('高级'), children: advanced },
          ]}
        />
      </div>
      <Space style={{ borderTop: '1px solid ' + theme.border, padding: '10px 14px' }}>
        <Button type="primary" onClick={onBack}>
          {t('确定')}
        </Button>
        <Button disabled={layoutLocked} danger icon={<DeleteOutlined />} onClick={onDelete}>
          {t('删除')}
        </Button>
      </Space>
    </>
  );
}
