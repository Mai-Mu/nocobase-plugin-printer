import React, { useState } from 'react';
import { Button, Input, InputNumber, Select, Space, Typography } from 'antd';
import { DeleteOutlined, PlusOutlined, ReloadOutlined, SearchOutlined } from '@ant-design/icons';
import type { FieldNode, PrinterCollection, Settings } from '../../common/contracts';
import { FieldTreeSelect } from '../FieldTreeSelect';
import { findField } from '../fields-derive';
import { useKitTheme } from '@orchisky/client-kit/client';
import { useT } from '../locale';
import { RuleValuePicker } from './RuleValuePicker';
import { blankRule, changeOperator, Criterion, multi, noValue, RuleGroup, Value } from './rules-derive';

type Props = {
  settings: Settings;
  collections: PrinterCollection[];
  typeCode: string;
  fields: FieldNode[];
  group: RuleGroup;
  onChange: (group: RuleGroup) => void;
  onReset?: () => void;
};

const operators = {
  $in: '包含',
  $notIn: '不包含',
  $eq: '等于',
  $ne: '不等于',
  $gt: '大于',
  $gte: '大于等于',
  $lt: '小于',
  $lte: '小于等于',
  $includes: '文本包含',
  $notIncludes: '文本不包含',
  $startsWith: '开头是',
  $endsWith: '结尾是',
  $empty: '为空',
  $notEmpty: '不为空',
};
const aliases = { $like: '$includes', $notLike: '$notIncludes', $anyOf: '$in', $noneOf: '$notIn' };
const numeric = ['integer', 'bigInt', 'double', 'float', 'decimal', 'number'];

function RuleCells({
  criterion,
  change,
  onRemove,
  settings,
  typeCode,
  collections,
  fields,
}: Pick<Props, 'settings' | 'typeCode' | 'collections' | 'fields'> & {
  criterion: Criterion;
  change: (next: Criterion) => void;
  onRemove: () => void;
}) {
  const { path, op, value } = criterion;
  const t = useT();
  const [pick, setPick] = useState<'all' | 'selected'>();
  // 已保存的关联规则先按路径回显，仅在编辑该条规则时解析字段类型。
  const [active, setActive] = useState<{ fields: FieldNode[]; path: string; field: FieldNode }>();
  const field = path.includes('.')
    ? active?.path === path && active.fields === fields
      ? active.field
      : undefined
    : fields.find((item) => item.value === path);
  function resolveField() {
    if (!field && path) setActive({ fields, path, field: findField(fields, path) });
  }
  const type = field?.type ?? typeof value;
  const values = Array.isArray(value) ? value : [];
  const current = aliases[op] ?? op;
  const allowed = Object.entries(operators).filter(([id]) => {
    if (id === current) return true;
    if (['$gt', '$gte', '$lt', '$lte'].includes(id))
      return numeric.includes(type) || ['date', 'datetime', 'dateOnly'].includes(type);
    if (['$includes', '$notIncludes', '$startsWith', '$endsWith'].includes(id))
      return !numeric.includes(type) && type !== 'boolean';
    return true;
  });
  const setValue = (v: Value | Value[]) => change({ ...criterion, value: v });
  return (
    <>
      <div>
        <FieldTreeSelect
          kind="rule"
          fields={fields}
          aria-label={t('适用字段')}
          placeholder={t('适用字段')}
          value={path || undefined}
          onChange={(next, selected) => {
            setActive({ fields, path: next, field: selected });
            change({ ...blankRule(), path: next });
          }}
        />
      </div>
      <div>
        <Select
          style={{ width: '100%' }}
          aria-label={t('运算符')}
          onFocus={resolveField}
          disabled={!path}
          options={allowed.map(([id, label]) => ({ value: id, label: t(label) }))}
          value={current}
          onChange={(next) => change(changeOperator(criterion, next))}
        />
      </div>
      <div onFocusCapture={resolveField}>
        {noValue(op) ? (
          <Typography.Text type="secondary">—</Typography.Text>
        ) : multi(op) ? (
          <Space.Compact block>
            <Select
              mode="tags"
              aria-label={t('适用值')}
              open={false}
              suffixIcon={null}
              placeholder={t('输入后回车或选择')}
              disabled={!path}
              style={{ minWidth: 85, flex: 1 }}
              maxTagCount={1}
              maxTagTextLength={16}
              value={values.map(String)}
              onChange={(next: string[]) => {
                const existing = new Map(values.map((v) => [String(v), v]));
                setValue(next.filter((v) => v.trim()).map((v) => existing.get(v) ?? v));
              }}
            />
            <Button icon={<SearchOutlined />} disabled={!path} onClick={() => setPick('all')}>
              {t('选择')}
            </Button>
            <Button disabled={!values.length} onClick={() => setPick('selected')}>
              {t('已选')} ({values.length})
            </Button>
          </Space.Compact>
        ) : type === 'boolean' ? (
          <Select
            aria-label={t('适用值')}
            style={{ width: '100%' }}
            value={value}
            options={[
              { label: t('是'), value: true },
              { label: t('否'), value: false },
            ]}
            onChange={setValue}
          />
        ) : numeric.includes(type) ? (
          <InputNumber
            aria-label={t('适用值')}
            style={{ width: '100%' }}
            stringMode={type === 'bigInt'}
            value={value as number}
            onChange={setValue}
          />
        ) : (
          <Input aria-label={t('适用值')} value={String(value ?? '')} onChange={(e) => setValue(e.target.value)} />
        )}
        {pick && (
          <RuleValuePicker
            settings={settings}
            collections={collections}
            typeCode={typeCode}
            label={field?.label || path}
            path={path}
            value={values}
            selectedOnly={pick === 'selected'}
            onChange={setValue}
            onClose={() => setPick(undefined)}
          />
        )}
      </div>
      <Button type="text" danger icon={<DeleteOutlined />} aria-label={t('删除规则')} onClick={onRemove} />
    </>
  );
}

export function RuleTable({ group, onChange, onReset, ...rest }: Props) {
  const t = useT();
  const { rows, join } = group;
  const update = (next: RuleGroup['rows']) => onChange({ join, rows: next });
  const append = (entry: RuleGroup | Criterion) => update([...rows, entry]);
  const grid: React.CSSProperties = {
    display: 'grid',
    gridTemplateColumns: '48px minmax(160px, 1fr) minmax(112px, .6fr) minmax(300px, 1.45fr) 48px',
    gap: 8,
    alignItems: 'center',
    padding: '6px 8px',
    minWidth: 710,
  };
  return (
    <div>
      <Space wrap style={{ marginBottom: 10 }}>
        <Button icon={<PlusOutlined />} type="primary" onClick={() => append(blankRule())}>
          {t('新增行')}
        </Button>
        <Button onClick={() => append({ join: '$and', rows: [blankRule()] })}>{t('添加条件分组')}</Button>
        <Select
          aria-label={t('匹配方式')}
          value={join}
          onChange={(next) => onChange({ ...group, join: next })}
          options={[
            { value: '$and', label: t('满足全部规则') },
            { value: '$or', label: t('满足任一规则') },
          ]}
        />
        {onReset && (
          <Button icon={<ReloadOutlined />} onClick={onReset}>
            {t('重置')}
          </Button>
        )}
      </Space>
      <RuleRows {...rest} grid={grid} group={group} onChange={onChange} />
    </div>
  );
}

function RuleRows({ grid, group, onChange, ...rest }: Props & { grid: React.CSSProperties }) {
  const t = useT();
  const { rows } = group;
  const theme = useKitTheme();
  const border = '1px solid ' + theme.border;
  const change = (index: number, next?: RuleGroup | Criterion) => {
    const copy = rows.slice();
    if (next) copy[index] = next;
    else copy.splice(index, 1);
    onChange({ ...group, rows: copy });
  };
  return (
    <div style={{ overflowX: 'auto', border, borderRadius: theme.radiusSm }}>
      <div role="table" aria-label={t('适用规则')} style={{ minWidth: 710 }}>
        <div role="row" style={{ ...grid, fontWeight: 600, background: theme.surfaceSubtle }}>
          {['序号', '适用字段', '运算符', '适用值', '操作'].map((name) => (
            <span role="columnheader" key={name}>
              {t(name)}
            </span>
          ))}
        </div>
        {rows.map((entry, i) => (
          <div role="row" key={i} style={{ ...grid, borderTop: border }}>
            <span>#{i + 1}</span>
            {'rows' in entry ? (
              <>
                <div style={{ gridColumn: '2/5', minWidth: 0 }}>
                  <RuleTable {...rest} group={entry} onChange={(v) => change(i, v)} />
                </div>
                <Button
                  type="text"
                  danger
                  icon={<DeleteOutlined />}
                  aria-label={t('删除规则')}
                  onClick={() => change(i)}
                />
              </>
            ) : (
              <RuleCells {...rest} criterion={entry} change={(v) => change(i, v)} onRemove={() => change(i)} />
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
