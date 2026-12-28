import React, { useMemo, useState } from 'react';
import { Help } from '../Help';
import {
  ApartmentOutlined,
  ArrowDownOutlined,
  ArrowUpOutlined,
  DeleteOutlined,
  EditOutlined,
  PlusOutlined,
  DownOutlined,
  RightOutlined,
} from '@ant-design/icons';
import { Alert, Button, Checkbox, Input, InputNumber, Modal, Radio, Select, Space } from 'antd';
import { columnPlan } from '../../common/column-grid';
import { DateFormat } from './DateFormat';
import { PropertySelect } from './Controls';
import { ColumnSettings } from './ColumnSettings';
import { useKitTheme } from '@orchisky/client-kit/client';
import type { FieldNode } from '../../common/contracts';
import { useT } from '../locale';
import { FieldTreeSelect } from '../FieldTreeSelect';
import { sortableColumns, sortedColumn } from '../engine/detail-sort-derive';
import { columnFieldPatch, relativeFields, reorder, setColumnSort } from './bindings-derive';

interface BindingProps {
  fields: FieldNode[];
  value: string;
  onChange: (value: string) => void;
  onPick?: (path: string, field?: FieldNode) => void;
  table?: boolean;
  managed?: boolean;
}

export function Binding({ fields, value, onChange, onPick, table = false, managed = false }: BindingProps) {
  const t = useT();
  const [manual, setManual] = useState(false);
  const canChoose = fields.some((node) =>
    table ? node.multiple || node.target || 'children' in node : !node.multiple,
  );
  const label = t(table ? '关联明细' : '字段名');
  const action = t(manual ? '选择字段' : '手动输入');
  return (
    <Space.Compact block>
      {managed || !canChoose || manual ? (
        <Input
          style={{ flex: 1, minWidth: 0 }}
          disabled={managed}
          allowClear
          aria-label={label}
          placeholder={t('输入字段路径')}
          value={managed ? t('由拼接接管') : value}
          onChange={(e) => onChange(e.target.value)}
        />
      ) : (
        <FieldTreeSelect
          fields={fields}
          kind={table ? 'table' : 'value'}
          style={{ flex: 1, minWidth: 0 }}
          aria-label={label}
          allowClear
          placeholder={label}
          popupMatchSelectWidth={320}
          value={value || undefined}
          onChange={(path, node) => (onPick ? onPick(path || '', node) : onChange(path || ''))}
        />
      )}
      {canChoose && (
        <Button
          disabled={managed}
          style={{ paddingInline: 8 }}
          aria-label={action}
          icon={manual ? <ApartmentOutlined /> : <EditOutlined />}
          onClick={() => setManual(!manual)}
        >
          {action}
        </Button>
      )}
    </Space.Compact>
  );
}

type Entry = Record<string, any>;

function RowActions({ index, count, move }: { index: number; count: number; move: (by: number) => void }) {
  const t = useT();
  return (
    <Space size={0}>
      <Button
        type="text"
        size="small"
        aria-label={t('上移')}
        disabled={!index}
        icon={<ArrowUpOutlined />}
        onClick={() => move(-1)}
      />
      <Button
        type="text"
        size="small"
        aria-label={t('下移')}
        disabled={index + 1 === count}
        icon={<ArrowDownOutlined />}
        onClick={() => move(1)}
      />
      <Button
        type="text"
        size="small"
        danger
        aria-label={t('删除')}
        icon={<DeleteOutlined />}
        onClick={() => move(0)}
      />
    </Space>
  );
}

interface EditorProps {
  fields: FieldNode[];
  value: unknown;
  onChange: (value: any) => void;
}

function DetailSort({ rows, onChange }: { rows: Entry[][]; onChange: (rows: Entry[][]) => void }) {
  const t = useT();
  const columns = sortableColumns(rows);
  if (!columns.length) return null;
  const active = sortedColumn(columns);
  return (
    <Space wrap>
      <span>{t('Column.SortBy')}</span>
      <Select
        aria-label={t('Column.SortBy')}
        style={{ width: 260 }}
        showSearch
        optionFilterProp="label"
        value={active ? columns.indexOf(active) : -1}
        options={[
          { value: -1, label: t('Column.OriginalOrder') },
          ...columns.map((column, index) => ({
            value: index,
            label: column.title ? column.title + ' · ' + column.field : column.field,
          })),
        ]}
        onChange={(index) => onChange(setColumnSort(rows, columns[index], active?.tableSort))}
      />
      <Radio.Group
        disabled={!active}
        value={active?.tableSort}
        onChange={(e) => onChange(setColumnSort(rows, active, e.target.value))}
      >
        <Radio.Button value="asc">{t('Column.Ascending')}</Radio.Button>
        <Radio.Button value="desc">{t('Column.Descending')}</Radio.Button>
      </Radio.Group>
    </Space>
  );
}

export function ColumnEditor({
  fields,
  path,
  value,
  onChange,
  options = {},
}: EditorProps & { path: string; options?: Entry }) {
  const t = useT();
  const theme = useKitTheme();
  const [rows, setRows] = useState<Entry[][]>();
  const [expanded, setExpanded] = useState<string>();
  const open = !!rows;
  const gridWidth = useMemo(() => {
    if (!rows) return 0;
    try {
      return columnPlan(rows.map((row) => row.filter((c) => c.checked !== false))).leaves.length;
    } catch {
      return 0;
    }
  }, [rows]);
  // 只有打开列编辑器后才读取绑定明细，多个列选择器共用这一层字段。
  const columnFields = useMemo(() => (open ? relativeFields(fields, path) : []), [fields, path, open]);
  const close = () => {
    setExpanded(undefined);
    setRows(undefined);
  };
  const valid =
    Array.isArray(value) &&
    value.length &&
    value.every((row) => Array.isArray(row) && row.every((column) => column && typeof column === 'object'));
  function replace(i: number, next: Entry[]) {
    setRows(rows.map((row, index) => (index === i ? next : row)));
  }
  return (
    <>
      <Button block icon={<EditOutlined />} onClick={() => setRows(valid ? value : [[]])}>
        {t('编辑表格列')}
      </Button>
      {!!rows && (
        <Modal
          open
          width="min(1060px,96vw)"
          title={
            <>
              {t('编辑表格列')}
              <Help title={t('列字段相对于表格绑定的每一条明细。')} />
            </>
          }
          onCancel={close}
          okButtonProps={{ disabled: !gridWidth }}
          onOk={() => {
            onChange(rows);
            close();
          }}
        >
          <div style={{ maxHeight: '70vh', overflow: 'auto', padding: 2 }}>
            <div style={{ marginBottom: 14 }}>
              <Space wrap size={12}>
                <DetailSort rows={rows} onChange={setRows} />
                <Button
                  disabled={!gridWidth || rows.length >= 64}
                  icon={<PlusOutlined />}
                  onClick={() => {
                    setRows([[{ title: t('Template.HeaderGroup'), colspan: gridWidth }], ...rows]);
                    setExpanded(undefined);
                  }}
                >
                  {t('Template.HeaderAdd')}
                </Button>
              </Space>
              {!gridWidth && (
                <Alert style={{ marginTop: 10 }} type="warning" showIcon message={t('Template.HeaderGap')} />
              )}
            </div>
            {rows.map((row, i) => (
              <div key={i} style={{ marginBottom: 12 }}>
                {rows.length > 1 && (
                  <strong>
                    {t('表头行')} {i + 1}
                    <Button
                      size="small"
                      type="text"
                      danger
                      onClick={() => {
                        setRows(rows.filter((_, n) => n !== i));
                        setExpanded(undefined);
                      }}
                    >
                      {t('Template.HeaderDelete')}
                    </Button>
                  </strong>
                )}
                {row.map((column, j) => {
                  const change = (patch: Entry) => {
                    const next = { ...column, ...patch };
                    if (
                      next.checked === false ||
                      next.field !== column.field ||
                      next.tableTextType === 'sequence' ||
                      next.tableTextType === 'image'
                    )
                      delete next.tableSort;
                    replace(
                      i,
                      row.map((c, k) => (j === k ? next : c)),
                    );
                  };
                  const key = i + '-' + j;
                  const visible = expanded === key;
                  const widthSum = row.reduce((n, col) => n + (Number(col.width) || 100), 0);
                  const expectedWidth = options.width
                    ? Number(((options.width * 100) / widthSum).toFixed(2))
                    : undefined;
                  return (
                    <div
                      key={j}
                      style={{
                        display: 'grid',
                        gap: 8,
                        gridTemplateColumns: 'minmax(205px,1.55fr) minmax(122px,1fr) 100px auto auto auto',
                        minWidth: 690,
                        borderBottom: '1px solid ' + theme.border,
                        paddingBottom: 8,
                        alignItems: 'center',
                        marginBottom: 8,
                      }}
                    >
                      <Binding
                        fields={columnFields}
                        value={column.field}
                        onPick={(field, node) => change(columnFieldPatch(column, field, node?.label))}
                        onChange={(field) => change(columnFieldPatch(column, field))}
                      />
                      <Input
                        placeholder={t('标题')}
                        aria-label={t('标题')}
                        value={column.title ?? ''}
                        onChange={(e) => change({ title: e.target.value, autoTitle: undefined })}
                      />
                      <InputNumber
                        aria-label={t('列宽')}
                        placeholder={expectedWidth ? String(expectedWidth) : t('列宽')}
                        suffix="pt"
                        min={0.1}
                        controls={false}
                        value={column.width}
                        onChange={(width) => change({ width: width ?? undefined })}
                        style={{ width: '100%' }}
                      />
                      <Checkbox checked={!!column.required} onChange={(e) => change({ required: e.target.checked })}>
                        {t('打印必填')}
                      </Checkbox>
                      <Button
                        type={visible ? 'primary' : 'default'}
                        ghost={visible}
                        aria-expanded={visible}
                        icon={visible ? <DownOutlined /> : <RightOutlined />}
                        onClick={() => setExpanded(visible ? undefined : key)}
                      >
                        {t('Column.Settings')}
                      </Button>
                      <RowActions
                        index={j}
                        count={row.length}
                        move={(by) => {
                          setExpanded(undefined);
                          replace(i, reorder(row, j, by));
                        }}
                      />
                      {visible && (
                        <ColumnSettings
                          column={column}
                          table={options}
                          headerDepth={rows.length - i}
                          onChange={change}
                        />
                      )}
                    </div>
                  );
                })}
                <Button
                  block
                  type="dashed"
                  icon={<PlusOutlined />}
                  onClick={() => replace(i, [...row, { title: '', field: '' }])}
                >
                  {t('添加列')}
                </Button>
              </div>
            ))}
          </div>
        </Modal>
      )}
    </>
  );
}

export function FormatEditor({
  fields,
  value,
  onChange,
  required,
  parsed,
  variables = [],
}: EditorProps & { required?: boolean; parsed?: Entry[]; variables?: string[] }) {
  const t = useT();
  const theme = useKitTheme();
  const [parts, setParts] = useState<Entry[]>();
  const close = () => setParts(undefined);
  const title = t('编辑拼接');
  const systems = ['printUserName', 'printPage', 'systemPrintedAt', 'systemPrintedBy', 'pageNo', 'pageCount'];
  const formatOptions = [
    { value: '', label: t('文本') },
    { value: 'datetime', label: t('日期时间') },
    { value: 'boolean', label: t('布尔值') },
    { value: 'number', label: t('数值') },
  ];
  return (
    <>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
        <Button
          style={{ flex: 1 }}
          icon={<EditOutlined />}
          onClick={() => setParts(parsed ?? [{ type: 'field', field: '', value: '' }])}
        >
          {title}
          {parsed?.length ? ' (' + parsed.length + ')' : ''}
        </Button>
        {parsed?.length && <Button onClick={() => onChange(undefined)}>{t('清除拼接')}</Button>}
      </div>
      {!!parts && (
        <Modal
          open
          width={700}
          title={
            <>
              {title}
              <Help title={t('Template.ExpressionHelp')} />
            </>
          }
          onCancel={close}
          okText={!parts.length && parsed?.length ? t('清除拼接') : undefined}
          okButtonProps={{
            disabled:
              (!parts.length && !parsed?.length) ||
              parts.some((p) => p.type === 'field' && (typeof p.field !== 'string' || !p.field.trim())),
          }}
          onOk={() => {
            onChange(!parts.length ? undefined : parts);
            close();
          }}
        >
          <div style={{ maxHeight: '54vh', overflowY: 'auto', padding: 2 }}>
            {parts.map((part, index) => {
              const change = (patch: Entry) => setParts(parts.map((p, k) => (index === k ? { ...p, ...patch } : p)));
              const literal = part.type === 'string';
              const reference = part.type === 'var' || part.type === 'system';
              const configurable = !literal && part.type !== 'var' && !['pageNo', 'pageCount'].includes(part.system);
              const boolean = part.dataType === 'boolean';
              return (
                <div
                  key={index}
                  style={{
                    border: '1px solid ' + theme.border,
                    borderRadius: theme.radiusSm,
                    padding: 10,
                    marginBottom: 8,
                  }}
                >
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                    <strong style={{ color: theme.textMuted }}>{index + 1}</strong>
                    <span>
                      {t(
                        literal
                          ? '固定文本'
                          : part.type === 'var'
                            ? 'Template.VariableName'
                            : part.type === 'system'
                              ? 'Template.System'
                              : '字段名',
                      )}
                    </span>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      {literal ? (
                        <Input
                          value={part.value}
                          aria-label={t('固定文本')}
                          onChange={(e) => change({ value: e.target.value })}
                        />
                      ) : reference ? (
                        <Select
                          aria-label={t(part.type === 'var' ? 'Template.VariableName' : 'Template.System')}
                          style={{ width: '100%' }}
                          value={part[part.type]}
                          options={(part.type === 'var' ? variables : systems).map((value) => ({
                            value,
                            label: value,
                          }))}
                          onChange={(v) =>
                            change(
                              part.type === 'system' && ['pageNo', 'pageCount'].includes(v)
                                ? {
                                    system: v,
                                    dataType: undefined,
                                    format: undefined,
                                    dateScript: undefined,
                                    start: undefined,
                                    length: undefined,
                                    padStart: undefined,
                                    required: undefined,
                                  }
                                : { [part.type]: v },
                            )
                          }
                        />
                      ) : (
                        <Binding fields={fields} value={part.field} onChange={(field) => change({ field })} />
                      )}
                    </div>
                    {configurable && (
                      <Checkbox
                        checked={part.required ?? !!required}
                        onChange={(e) => change({ required: e.target.checked })}
                      >
                        {t('打印必填')}
                      </Checkbox>
                    )}
                    <RowActions index={index} count={parts.length} move={(by) => setParts(reorder(parts, index, by))} />
                  </div>
                  {configurable && (
                    <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
                      <PropertySelect
                        fallback=""
                        aria-label={t('数据类型')}
                        style={{ width: 112 }}
                        value={part.dataType || undefined}
                        options={formatOptions}
                        onChange={(type) =>
                          change({
                            dataType: type || undefined,
                            format: type === 'number' ? 2 : undefined,
                            boolean: undefined,
                            dateScript: undefined,
                          })
                        }
                      />
                      {part.dataType === 'datetime' && <DateFormat spec={part} onChange={change} />}
                      {part.dataType === 'number' && (
                        <InputNumber
                          aria-label={t('小数位数')}
                          addonBefore={t('小数位数')}
                          min={0}
                          max={12}
                          precision={0}
                          value={part.format ?? 2}
                          onChange={(v) => change({ format: v ?? 2 })}
                        />
                      )}
                      {boolean && (
                        <Input
                          aria-label={t('格式')}
                          style={{ flex: 1, minWidth: 120 }}
                          placeholder={t('真值:假值')}
                          value={part.format}
                          onChange={(e) => change({ format: e.target.value })}
                        />
                      )}
                      {!boolean && (
                        <>
                          <InputNumber
                            aria-label={t('起点')}
                            addonBefore={t('起点')}
                            precision={0}
                            style={{ width: 126 }}
                            value={part.start}
                            placeholder="0"
                            onChange={(start) => change({ start: start ?? undefined })}
                          />
                          <InputNumber
                            aria-label={t('长度')}
                            addonBefore={t('长度')}
                            precision={0}
                            min={0}
                            max={65536}
                            style={{ width: 138 }}
                            value={part.length}
                            placeholder={t('不限')}
                            onChange={(length) =>
                              change({
                                length: length || undefined,
                              })
                            }
                          />
                          <InputNumber
                            aria-label={t('Template.PadStart')}
                            addonBefore={t('Template.PadStart')}
                            min={0}
                            max={65536}
                            precision={0}
                            style={{ width: 152 }}
                            value={part.padStart}
                            placeholder={t('不限')}
                            onChange={(v) => change({ padStart: v || undefined })}
                          />
                        </>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          <Space wrap style={{ marginTop: 8 }}>
            <Button
              icon={<PlusOutlined />}
              onClick={() => setParts([...parts, { type: 'field', field: '', value: '' }])}
            >
              {t('添加字段')}
            </Button>
            <Button
              icon={<PlusOutlined />}
              onClick={() => setParts([...parts, { type: 'string', field: '', value: '' }])}
            >
              {t('添加固定文本')}
            </Button>
            <Button
              icon={<PlusOutlined />}
              onClick={() => setParts([...parts, { type: 'system', system: 'printUserName' }])}
            >
              {t('Template.System')}
            </Button>
            {!!variables.length && (
              <Button icon={<PlusOutlined />} onClick={() => setParts([...parts, { type: 'var', var: variables[0] }])}>
                {t('Template.VariableName')}
              </Button>
            )}
          </Space>
        </Modal>
      )}
    </>
  );
}
