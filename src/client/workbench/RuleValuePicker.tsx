import React, { useEffect, useMemo, useState } from 'react';
import { Alert, Button, Checkbox, Drawer, Input, Radio, Select, Space, Table, Typography } from 'antd';
import { useAPIClient } from '@nocobase/client';
import { Tag } from '@orchisky/client-kit/client';
import type { FieldNode, PrinterCollection, Settings } from '../../common/contracts';
import { sourcePath, validPath } from '../../common/resolve';
import { selectProps } from '../fields-derive';
import { errorText, pageSize } from '../library-derive';
import { useT } from '../locale';
import type { Value } from './rules-derive';
import { previewColumns, previewText } from './record-preview';

interface Props {
  settings: Settings;
  collections: PrinterCollection[];
  typeCode: string;
  path: string;
  label: string;
  value: Value[];
  selectedOnly: boolean;
  onChange: (values: Value[]) => void;
  onClose: () => void;
}

interface Row {
  key: number;
  value?: Value;
  record?: Record<string, unknown>;
}

const scalar = (field: FieldNode) =>
  !field.target && !['password', 'json', 'jsonb', 'array', 'virtual', 'object'].includes(field.type);
const validValue = (value: unknown): value is Value =>
  typeof value === 'number' || typeof value === 'boolean' || (typeof value === 'string' && !!value.trim());

// 从模型字段解析到业务表，再沿关联路径找到末级字段所属的集合，按该集合的读取权限查询。
function findSources(settings: Settings, collections: PrinterCollection[], typeCode: string, path: string) {
  const type = settings.types.find((item) => item.code === typeCode);
  if (!type || !validPath(path)) return [];
  const mappings =
    type.mode === 'DATABASE'
      ? [{ collectionName: type.sourceName, details: [] }]
      : settings.mappings.filter((item) => item.typeCode === typeCode);
  return mappings.flatMap(({ collectionName, details }) => {
    const root = collections.find((item) => item.name === collectionName);
    if (!root) return [];
    const parts = sourcePath(path, details).split('.');
    const name = parts.pop();
    let table = root;
    for (const part of parts) {
      const link = table.fields.find((f) => f.value === part);
      const target = collections.find((item) => item.name === link?.target);
      if (!target) return [];
      table = target;
    }
    const field = table.fields.find((f) => f.value === name);
    if (!field || !scalar(field)) return [];
    return [{ value: root.name, label: root.title + ' · ' + root.name, table, field }];
  });
}

function matchFilter(field: FieldNode, search: string) {
  if (!search) return undefined;
  if (field.type === 'boolean') {
    if (!/^(true|false|1|0|是|否)$/i.test(search)) return null;
    return { [field.value]: { $eq: /^(true|1|是)$/i.test(search) } };
  }
  if (['integer', 'bigInt', 'float', 'double', 'decimal', 'number'].includes(field.type)) {
    if (!Number.isFinite(Number(search))) return null;
    return { [field.value]: { $eq: search } };
  }
  return { [field.value]: { $includes: search } };
}

export function RuleValuePicker({
  settings,
  collections,
  typeCode,
  path,
  label,
  value,
  selectedOnly,
  onChange,
  onClose,
}: Props) {
  const t = useT();
  const client = useAPIClient();
  const sources = useMemo(
    () => findSources(settings, collections, typeCode, path),
    [settings, collections, typeCode, path],
  );
  const [name, setName] = useState<string>();
  const source = sources.find((item) => item.value === name) ?? sources[0];
  const [showEmpty, setShowEmpty] = useState(false);
  const [only, setOnly] = useState(selectedOnly);
  const [query, setQuery] = useState({ page: 1, search: '' });
  const [records, setRecords] = useState<{ rows: Row[]; total: number }>({ rows: [], total: 0 });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  // 与服务端规则的相等判断一致，同一个值跨页、跨表只保留一次，同时保留数字和布尔值类型。
  const [selected, setSelected] = useState(() => {
    const values = new Map<string, Value>();
    for (const item of value) {
      if (validValue(item) && !values.has(String(item))) values.set(String(item), item);
    }
    return values;
  });

  useEffect(() => {
    setError('');
    setRecords({ rows: [], total: 0 });
    const filter = source && matchFilter(source.field, query.search);
    if (!source || only || filter === null) {
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    const { signal } = controller;
    setLoading(true);
    void client
      .resource(source.table.name)
      // 使用业务表默认授权列，避免字段列表过长或预先裁掉用于核对的列。
      .list({ page: query.page, pageSize, filter }, { signal })
      .then(({ data }) => {
        if (signal.aborted) return;
        const rows = data.data.map((record: Record<string, unknown>, key: number) => {
          const item = record[source.field.value];
          return { key, record, value: validValue(item) ? item : undefined };
        });
        setRecords({ rows, total: data.meta.count });
      })
      .catch((err) => {
        if (!signal.aborted) setError(errorText(err));
      })
      .finally(() => {
        if (!signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [client, source, only, query]);

  function toggle(items: Row[], checked: boolean) {
    setSelected((prev) => {
      const next = new Map(prev);
      for (const row of items) {
        if (row.value === undefined) continue;
        const key = String(row.value);
        if (!checked) next.delete(key);
        else if (!next.has(key)) next.set(key, row.value);
      }
      return next;
    });
  }

  const columns = useMemo(
    () =>
      source && !only
        ? previewColumns({
            table: source.table,
            rows: records.rows,
            record: (row) => row.record,
            primary: source.field.value,
            showEmpty,
            t,
          })
        : [],
    [source, only, records.rows, showEmpty, t],
  );
  const checked = (row: Row) => row.value !== undefined && selected.has(String(row.value));
  const chosen = only
    ? Array.from(selected.values()).filter((item) =>
        [String(item), previewText(item, t)].some((s) => s.toLowerCase().includes(query.search.toLowerCase())),
      )
    : [];
  const total = only ? chosen.length : records.total;
  const page = only ? Math.min(query.page, Math.max(1, Math.ceil(total / pageSize))) : query.page;
  const rows: Row[] = only
    ? chosen.slice((page - 1) * pageSize, page * pageSize).map((value, key) => ({ key, value }))
    : records.rows;
  return (
    <Drawer
      open
      title={t('选择适用值')}
      width="min(100vw, max(70vw, 840px))"
      onClose={onClose}
      footer={
        <Space style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <Button onClick={onClose}>{t('取消')}</Button>
          <Button
            type="primary"
            onClick={() => {
              onChange(Array.from(selected.values()));
              onClose();
            }}
          >
            {t('确定')}
          </Button>
        </Space>
      }
    >
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12, marginBottom: 16 }}>
        {!only && sources.length > 1 && (
          <Select
            {...selectProps}
            aria-label={t('打印数据表')}
            style={{ width: 210 }}
            value={source.value}
            options={sources.map(({ value, label }) => ({ value, label }))}
            onChange={(next) => {
              setName(next);
              setQuery({ page: 1, search: '' });
            }}
          />
        )}
        <Input.Search
          key={only ? 'selected' : source?.value}
          allowClear
          enterButton={t('搜索')}
          aria-label={label}
          placeholder={t('搜索') + ' · ' + label}
          style={{ flex: '1 1 250px', maxWidth: 380 }}
          onSearch={(text) => setQuery({ page: 1, search: text.trim() })}
        />
        <Radio.Group
          optionType="button"
          value={only}
          options={[
            { label: t('全部'), value: false },
            { label: t('已选'), value: true },
          ]}
          onChange={(event) => {
            setOnly(event.target.value);
            setQuery({ page: 1, search: '' });
          }}
        />
        {!only && source && (
          <Checkbox checked={showEmpty} onChange={(event) => setShowEmpty(event.target.checked)}>
            {t('显示空列')}
          </Checkbox>
        )}
        <Typography.Text type="secondary" style={{ marginInlineStart: 'auto' }}>
          {t('本次选择 {{count}} 项', { count: selected.size })}
        </Typography.Text>
      </div>
      {!only && !source ? (
        <Alert showIcon type="info" message={t('没有可用的数据表，请检查数据源或「数据模型」中的业务表映射。')} />
      ) : error ? (
        <Alert
          type="error"
          showIcon
          message={error}
          action={<Button onClick={() => setQuery({ ...query })}>{t('重试')}</Button>}
        />
      ) : (
        <Table<Row>
          size="small"
          loading={loading}
          dataSource={rows}
          scroll={{ x: 'max-content', y: 'max(200px, calc(100dvh - 290px))' }}
          pagination={{
            pageSize,
            total,
            current: page,
            showSizeChanger: false,
            onChange: (page) => setQuery({ ...query, page }),
          }}
          rowSelection={{
            fixed: true,
            selectedRowKeys: rows.filter(checked).map((item) => item.key),
            getCheckboxProps: (row) => ({ disabled: row.value === undefined }),
            onSelect: (row, checked) => toggle([row], checked),
            onSelectAll: (checked, _, changed) => toggle(changed, checked),
            onSelectMultiple: (checked, _, changed) => toggle(changed, checked),
          }}
          columns={[
            {
              title: label,
              key: 'value',
              fixed: 'left',
              width: 200,
              ellipsis: true,
              render: (_, row) => previewText(row.value, t),
            },
            ...columns,
            {
              key: 'selection',
              title: t('选择状态'),
              fixed: 'right',
              width: 110,
              render: (_, row) => checked(row) && <Tag label={t('已选')} tone="success" />,
            },
          ]}
        />
      )}
    </Drawer>
  );
}
