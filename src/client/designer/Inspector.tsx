import React, { useState } from 'react';
import { Button, Checkbox, Collapse, Input, InputNumber, message, Space, Tabs, Upload } from 'antd';
import { CopyOutlined, DeleteOutlined, LockOutlined, UnlockOutlined, UploadOutlined } from '@ant-design/icons';
import copy from 'copy-to-clipboard';
import { useKitTheme } from '@orchisky/client-kit/client';
import { useT } from '../locale';
import type { FieldNode } from '../../common/contracts';
import { Binding, ColumnEditor, FormatEditor, PropertySelect } from './Bindings';
import { activeParts, relativeFields, sequencePatch } from './bindings-derive';
import { ChoiceKey, choicePatch, defaultChoice } from './inspector-derive';
import { Item, geometry, kindOf, patchItem, positionFixed, round } from './designer-derive';
import { functionPrompt, signature } from './function-prompt';

export function Field({
  label,
  children,
  wide = false,
}: React.PropsWithChildren<{ label: React.ReactNode; wide?: boolean }>) {
  const theme = useKitTheme();
  return (
    <div
      style={{ gridColumn: wide ? '1 / -1' : undefined, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 4 }}
    >
      <span style={{ color: theme.textSecondary, fontSize: 12 }}>{label}</span>
      {children}
    </div>
  );
}

export const fieldGrid: React.CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(2, minmax(0,1fr))',
  gap: '10px 8px',
};

interface InspectorProps {
  layoutLocked: boolean;
  fields: FieldNode[];
  item: Item;
  onUpdate: (next: Item) => void;
  onDelete: () => void;
  onBack: () => void;
}

function TableColumns({ value, onChange }: { value: any; onChange: (v: any) => void }) {
  const t = useT();
  const theme = useKitTheme();
  const [draft, setDraft] = useState<string>();
  return (
    <>
      <Input.TextArea
        rows={4}
        value={draft ?? JSON.stringify(value || [[]], null, 2)}
        status={draft != null ? 'error' : undefined}
        style={{ fontFamily: theme.fontMono, fontSize: 12 }}
        onChange={(e) => {
          const text = e.target.value;
          try {
            const rows = JSON.parse(text);
            if (
              !Array.isArray(rows) ||
              !rows.every((row) => Array.isArray(row) && row.every((col) => col && typeof col === 'object'))
            ) {
              setDraft(text);
              return;
            }
            setDraft(undefined);
            onChange(rows);
          } catch {
            setDraft(text);
          }
        }}
      />
      {draft != null && (
        <span style={{ color: theme.danger, fontSize: 12 }}>{t('请输入二维列数组，当前修改未应用')}</span>
      )}
    </>
  );
}

export function Inspector({ fields, item, onUpdate, onDelete, onBack, layoutLocked }: InspectorProps) {
  const [toast, holder] = message.useMessage();
  const t = useT();
  const theme = useKitTheme();
  const o = item.options;
  const kind = kindOf(item);
  const table = kind === 'table' || kind === 'emptyTable';
  const shape = ['rect', 'oval', 'hline', 'vline'].includes(kind);
  const update = (key: string, value: any) => onUpdate(patchItem(item, { [key]: value }));
  const text = (key: string, label: string, rows = 0, placeholder = '') => {
    let data = o[key] ?? (['field', 'title', 'formatter', 'styler'].includes(key) ? item.printElementType?.[key] : '');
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
        {t(label)}
        <Button
          type="link"
          size="small"
          style={{ fontSize: 12, paddingInline: 2 }}
          icon={<CopyOutlined />}
          aria-label={t(label) + ' · ' + t('复制提示词')}
          onClick={() =>
            copy(functionPrompt(item, hook, t)) ? toast.success(t('Copied')) : toast.error(t('Copy failed'))
          }
        >
          {t('复制提示词')}
        </Button>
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
  const numeric = (key: string, label: string, min?: number) => (
    <Field key={key} label={t(label)}>
      <InputNumber
        aria-label={t(label)}
        disabled={layoutLocked && key === 'transform'}
        style={{ width: '100%' }}
        placeholder={t('默认')}
        min={min}
        step={0.1}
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
        placeholder={t('默认')}
        value={o[key] == null ? undefined : String(o[key])}
        options={Object.entries(choices).map(([value, name]) => ({ value, label: t(name) }))}
        onChange={(value) => onUpdate(patchItem(item, choicePatch(key, value, o.dataType)))}
      />
    </Field>
  );
  const toggle = (key: ChoiceKey, label: string) => choose(key, label, { true: '是', false: '否' });
  const color = (key: string, label: string) => (
    <Field key={key} label={t(label)}>
      <Input
        aria-label={t(label)}
        allowClear
        value={o[key]}
        onChange={(e) => update(key, e.target.value || undefined)}
        placeholder={t('默认')}
        prefix={
          <input
            type="color"
            aria-label={t(label)}
            value={/^#[\da-f]{6}$/i.test(o[key]) ? o[key] : theme.token.colorTextBase}
            onChange={(e) => update(key, e.target.value)}
            style={{ width: 17, height: 20, padding: 0, border: 0, background: 'transparent' }}
          />
        }
      />
    </Field>
  );
  const pair = (mode: 'coordinateSync' | 'widthHeightSync') => {
    const pos = mode === 'coordinateSync';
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
          const patch: Record<string, number> = { [key]: round(v) };
          if (o[mode])
            patch[other] = pos ? round(b[other] + v - b[key]) : Math.max(0.01, round((v * b[other]) / b[key]));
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
            icon={o[mode] ? <LockOutlined /> : <UnlockOutlined />}
            disabled={disabled}
            title={t('同步调整')}
            onClick={() => update(mode, !o[mode])}
          />
          {pos ? input('top', '纵坐标', 'left') : input('height', '高度', 'width')}
        </div>
      </Field>
    );
  };
  const field = o.field ?? item.printElementType?.field ?? '';
  const columns = o.columns ?? item.printElementType?.columns;
  const supportsFormat = ['text', 'longText', 'customText', 'qrcode', 'barcode'].includes(kind);
  const parts = supportsFormat ? activeParts(o) : undefined;
  const formatEditor = (
    <FormatEditor
      fields={fields}
      value={o.format}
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
                  fields={relativeFields(fields, field)}
                  value={columns}
                  onChange={(v) => update('columns', v)}
                />
              </Field>
              {choose('tableHeaderRepeat', '表头显示', { page: '每页重复', first: '仅首页', none: '隐藏' }, true)}
              <Collapse
                ghost
                size="small"
                style={{ gridColumn: '1 / -1' }}
                items={[
                  {
                    key: 'json',
                    label: t('表格列 JSON'),
                    children: <TableColumns value={columns} onChange={(v) => update('columns', v)} />,
                  },
                ]}
              />
            </>
          )}
        </>
      )}
      {pair('coordinateSync')}
      {pair('widthHeightSync')}
      {!shape && choose('hideTitle', '标题显示隐藏', { true: '隐藏', false: '显示' })}
      {toggle('fixed', '位置固定')}
    </div>
  );
  const style = (
    <div style={fieldGrid}>
      {choose(
        'dataType',
        '数据类型',
        { '': '文本', datetime: '日期时间', boolean: '布尔值', format: '多字段拼接' },
        true,
      )}
      {o.dataType === 'format' && supportsFormat && <div style={{ gridColumn: '1 / -1' }}>{formatEditor}</div>}
      {text(
        'format',
        o.dataType === 'format' ? '拼接规则 JSON' : '格式',
        o.dataType === 'format' ? 5 : 0,
        o.dataType === 'boolean' ? t('真值:假值') : o.dataType === 'datetime' ? 'yyyy-MM-dd' : '',
      )}
      {text('fontFamily', '字体')}
      {numeric('fontSize', '字体大小', 0)}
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
      {numeric('lineHeight', '字体行高', 0)}
      {numeric('transform', '旋转角度')}
      {numeric('zIndex', '元素层级')}
      {table && (
        <>
          {numeric('tableHeaderRowHeight', '表头行高', 0)}
          {numeric('tableBodyRowHeight', '表格行高', 0)}
        </>
      )}
    </div>
  );
  const border = (
    <div style={fieldGrid}>
      {toggle('borderLeft', '左边框')}
      {toggle('borderTop', '上边框')}
      {toggle('borderRight', '右边框')}
      {toggle('borderBottom', '下边框')}
      {numeric('borderWidth', '边框大小', 0)}
      {color('borderColor', '边框颜色')}
      {choose('borderStyle', '边框样式', { solid: '实线', dashed: '虚线', dotted: '点线', double: '双线', none: '无' })}
      {numeric('borderRadius', '圆角', 0)}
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
          {choose('barcodeMode', '条形码格式', {
            CODE128: 'CODE128',
            CODE39: 'CODE39',
            EAN13: 'EAN13',
            EAN8: 'EAN8',
            UPC: 'UPC',
            ITF: 'ITF',
            ITF14: 'ITF14',
            codabar: 'Codabar',
          })}
          {choose('barTextMode', '条码文本模式', { svg: 'SVG', text: '文本' })}
          {numeric('barWidth', '条码宽度', 0)}
          {toggle('barAutoWidth', '条码自动增宽')}
          {choose('qrCodeLevel', '二维码容错率', { 0: 'M', 1: 'L', 2: 'H', 3: 'Q' })}
        </>
      )}
      {toggle('pageBreak', '强制分页')}
      {choose('showInPage', '显示规则', { all: '全部', first: '首页', last: '末页', odd: '奇数页', even: '偶数页' })}
      {choose('unShowInPage', '隐藏规则', { '': '不隐藏', first: '首页', last: '末页' })}
      {choose('axis', '拖动方向', { '': '自由拖动', x: '水平', y: '垂直' })}
      {choose('upperCase', '转大小写', { '': '保持原样', 1: '大写', 2: '小写' }, true)}
      {text('formatter', '格式化函数', 5, signature(item, 'formatter'))}
      {text('styler', '样式函数', 5, signature(item, 'styler'))}
    </div>
  );

  return (
    <>
      {holder}
      <div style={{ overflowY: 'auto', minHeight: 0, flex: 1, padding: '0 14px 14px' }}>
        <Tabs
          size="small"
          items={[
            { key: 'basic', label: t('基础'), children: basic },
            { key: 'style', label: t('样式'), children: style },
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
