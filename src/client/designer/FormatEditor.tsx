import React, { useLayoutEffect, useRef, useState } from 'react';
import { DeleteOutlined, EditOutlined, MenuOutlined, PlusOutlined } from '@ant-design/icons';
import { Button, Checkbox, Input, InputNumber, Select, Space } from 'antd';
import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type Modifier,
} from '@dnd-kit/core';
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { useKitTheme } from '@orchisky/client-kit/client';
import type { FieldNode } from '../../common/contracts';
import { FieldTreeSelect } from '../FieldTreeSelect';
import { Help } from '../Help';
import { useT } from '../locale';
import { PropertySelect } from './Controls';
import { DateFormat } from './DateFormat';
import { ResizableModal } from './ResizableModal';

type Entry = Record<string, any>;
type Row = { id: number; part: Entry };
interface Props {
  fields: FieldNode[];
  required?: boolean;
  variables?: string[];
  parsed?: Entry[];
  onChange: (parts?: Entry[]) => void;
}

const vertical: Modifier = ({ transform }) => ({ ...transform, x: 0 });
const blankField = () => ({ type: 'field', field: '', value: '' });

function PartRow({
  row,
  index,
  single,
  fields,
  variables = [],
  required,
  change,
  remove,
}: Pick<Props, 'fields' | 'variables' | 'required'> & {
  row: Row;
  index: number;
  single: boolean;
  change: (patch: Entry) => void;
  remove: () => void;
}) {
  const t = useT();
  const theme = useKitTheme();
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: row.id,
    disabled: single,
  });
  const { part } = row;
  const literal = part.type === 'string';
  const reference = part.type === 'var' || part.type === 'system';
  const configurable = !literal && part.type !== 'var' && !['pageNo', 'pageCount'].includes(part.system);
  const boolean = part.dataType === 'boolean';
  const systems = ['printUserName', 'printPage', 'systemPrintedAt', 'systemPrintedBy', 'pageNo', 'pageCount'];
  const formatOptions = [
    { value: '', label: t('文本') },
    { value: 'datetime', label: t('日期时间') },
    { value: 'boolean', label: t('布尔值') },
    { value: 'number', label: t('数值') },
  ];

  return (
    <div
      ref={setNodeRef}
      role="listitem"
      style={{
        position: 'relative',
        display: 'flex',
        gap: 8,
        alignItems: 'center',
        whiteSpace: 'nowrap',
        border: '1px solid ' + (isDragging ? theme.accent : theme.border),
        background: theme.surface,
        borderRadius: theme.radiusSm,
        boxShadow: isDragging ? theme.shadowHover : undefined,
        padding: '8px 10px',
        zIndex: isDragging ? 1 : undefined,
        transform: transform ? 'translateY(' + transform.y + 'px)' : undefined,
        transition,
      }}
    >
      <strong style={{ color: theme.textMuted, minWidth: '1em', textAlign: 'center' }}>{index + 1}</strong>
      <span style={{ minWidth: '4em' }}>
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
      <div style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
        <div style={{ flex: '1 1 148px', minWidth: 0 }}>
          {literal ? (
            <Input value={part.value} aria-label={t('固定文本')} onChange={(e) => change({ value: e.target.value })} />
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
            <FieldTreeSelect
              fields={fields}
              kind="value"
              showFieldLabel
              aria-label={t('字段名')}
              allowClear
              placeholder={t('字段名')}
              popupMatchSelectWidth={360}
              value={part.field || undefined}
              onChange={(field) => change({ field: field || '' })}
            />
          )}
        </div>
        {configurable && (
          <>
            <Checkbox checked={part.required ?? !!required} onChange={(e) => change({ required: e.target.checked })}>
              {t('打印必填')}
            </Checkbox>
            <PropertySelect
              fallback=""
              aria-label={t('数据类型')}
              style={{ width: 104 }}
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
            {part.dataType === 'datetime' && (
              <div style={{ flex: '1 1 218px', minWidth: 0 }}>
                <DateFormat spec={part} onChange={change} />
              </div>
            )}
            {part.dataType === 'number' && (
              <InputNumber
                controls={false}
                aria-label={t('小数位数')}
                addonBefore={t('小数位数')}
                style={{ width: 134 }}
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
                  controls={false}
                  aria-label={t('起点')}
                  addonBefore={t('起点')}
                  precision={0}
                  style={{ width: 122 }}
                  value={part.start}
                  placeholder="0"
                  onChange={(start) => change({ start: start ?? undefined })}
                />
                <InputNumber
                  controls={false}
                  aria-label={t('长度')}
                  addonBefore={t('长度')}
                  precision={0}
                  min={0}
                  max={65536}
                  style={{ width: 118 }}
                  value={part.length}
                  placeholder={t('不限')}
                  onChange={(length) => change({ length: length || undefined })}
                />
                <InputNumber
                  controls={false}
                  aria-label={t('Template.PadStart')}
                  addonBefore={t('Template.PadStart')}
                  min={0}
                  max={65536}
                  precision={0}
                  style={{ width: 132 }}
                  value={part.padStart}
                  placeholder={t('不限')}
                  onChange={(v) => change({ padStart: v || undefined })}
                />
              </>
            )}
          </>
        )}
      </div>
      <Space size={0}>
        <Button
          ref={setActivatorNodeRef}
          type="text"
          size="small"
          {...attributes}
          {...listeners}
          disabled={single}
          title={t('Template.DragPart')}
          aria-label={t('Template.DragPart')}
          style={{ touchAction: 'none', cursor: single ? undefined : isDragging ? 'grabbing' : 'grab' }}
          icon={<MenuOutlined />}
        />
        <Button type="text" size="small" danger aria-label={t('删除')} icon={<DeleteOutlined />} onClick={remove} />
      </Space>
    </div>
  );
}

function FormatDialog({ parsed, fields, variables = [], required, onChange, close }: Props & { close: () => void }) {
  const t = useT();
  // 标识只用于弹窗内的排序。即使多个片段内容相同，输入状态也会跟随原行移动。
  const [rows, setRows] = useState<Row[]>(() => (parsed ?? [blankField()]).map((part, i) => ({ id: i + 1, part })));
  const nextId = useRef(rows.length + 1);
  const list = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const scrollOnAdd = useRef(false);
  const add = (part: Entry) => {
    scrollOnAdd.current = true;
    setRows([...rows, { id: nextId.current++, part }]);
  };
  useLayoutEffect(() => {
    if (list.current && scrollOnAdd.current) {
      scrollOnAdd.current = false;
      list.current.scrollTop = list.current.scrollHeight;
    }
  }, [rows.length]);
  return (
    <ResizableModal
      open
      keyboard={!dragging}
      title={
        <>
          {t('编辑拼接')}
          <Help title={t('Template.ExpressionHelp')} />
        </>
      }
      onCancel={close}
      okText={!rows.length && parsed?.length ? t('清除拼接') : undefined}
      okButtonProps={{
        disabled:
          (!rows.length && !parsed?.length) ||
          rows.some(({ part }) => part.type === 'field' && (typeof part.field !== 'string' || !part.field.trim())),
      }}
      onOk={() => {
        onChange(rows.length ? rows.map(({ part }) => part) : undefined);
        close();
      }}
    >
      <div ref={list} style={{ minHeight: 0, overflow: 'auto', flex: '1 1 auto', padding: 2 }}>
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          modifiers={[vertical]}
          onDragStart={() => setDragging(true)}
          onDragCancel={() => setDragging(false)}
          onDragEnd={({ active, over }) => {
            setDragging(false);
            if (!over || active.id === over.id) return;
            const from = rows.findIndex((row) => row.id === active.id);
            const to = rows.findIndex((row) => row.id === over.id);
            if (from >= 0 && to >= 0) setRows(arrayMove(rows, from, to));
          }}
        >
          <SortableContext items={rows} strategy={verticalListSortingStrategy}>
            <div role="list" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {rows.map((row, index) => (
                <PartRow
                  key={row.id}
                  row={row}
                  index={index}
                  single={rows.length === 1}
                  fields={fields}
                  required={required}
                  variables={variables}
                  change={(patch) =>
                    setRows(rows.map((r) => (r === row ? { ...r, part: { ...r.part, ...patch } } : r)))
                  }
                  remove={() => setRows(rows.filter((r) => r !== row))}
                />
              ))}
            </div>
          </SortableContext>
        </DndContext>
      </div>
      <Space wrap>
        <Button icon={<PlusOutlined />} onClick={() => add(blankField())}>
          {t('添加字段')}
        </Button>
        <Button icon={<PlusOutlined />} onClick={() => add({ type: 'string', field: '', value: '' })}>
          {t('添加固定文本')}
        </Button>
        <Button icon={<PlusOutlined />} onClick={() => add({ type: 'system', system: 'printUserName' })}>
          {t('Template.System')}
        </Button>
        {!!variables.length && (
          <Button icon={<PlusOutlined />} onClick={() => add({ type: 'var', var: variables[0] })}>
            {t('Template.VariableName')}
          </Button>
        )}
      </Space>
    </ResizableModal>
  );
}

export function FormatEditor(props: Props) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const count = props.parsed?.length;
  return (
    <>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
        <Button style={{ flex: 1 }} icon={<EditOutlined />} onClick={() => setOpen(true)}>
          {t('编辑拼接')}
          {count ? ' (' + count + ')' : ''}
        </Button>
        {!!count && <Button onClick={() => props.onChange(undefined)}>{t('清除拼接')}</Button>}
      </div>
      {open && <FormatDialog {...props} close={() => setOpen(false)} />}
    </>
  );
}
