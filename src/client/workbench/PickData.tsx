import React, { useEffect, useState } from 'react';
import { Alert, Button, Drawer, Input, Select, Space, Table, Typography } from 'antd';
import { useAPIClient, useCurrentUserContext } from '@nocobase/client';
import type { PrinterCollection, Settings } from '../../common/contracts';
import { mapRecord, sourcePath, extractFields, ruleFields } from '../../common/resolve';
import { appendPaths, collectionOptions, selectProps } from '../fields-derive';
import { errorText, TemplateConfig } from '../library-derive';
import { useT } from '../locale';

interface Props {
  config: TemplateConfig;
  collections: PrinterCollection[];
  settings: Settings;
  template: any;
  onPick: (json: string) => void;
  onClose: () => void;
}
export function PickData({ config, collections, settings, template, onPick, onClose }: Props) {
  const t = useT();
  const client = useAPIClient();
  const user = useCurrentUserContext()?.data?.data;
  const type = settings.types.find((row) => row.code === config.typeCode);
  const mappings = settings.mappings.filter((m) => m.typeCode === type?.code);
  const tables = collections.filter((c) =>
    type?.mode === 'DATABASE' ? c.name === type.sourceName : mappings.some((m) => m.collectionName === c.name),
  );
  const [name, setName] = useState(tables[0]?.name);
  const table = tables.find((c) => c.name === name);
  const mapping = mappings.find((row) => row.collectionName === name);
  const basic = React.useMemo(
    () => table?.fields.filter((f) => !f.target && !['password', 'json', 'jsonb', 'virtual'].includes(f.type)) || [],
    [table],
  );
  const columns = basic
    .filter((f) => !['createdAt', 'updatedAt', 'createdById', 'updatedById'].includes(f.value))
    .slice(0, 10);
  const [rows, setRows] = useState<any[]>([]);
  const [selected, setSelected] = useState<any[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [query, setQuery] = useState({ page: 1, search: '' });
  useEffect(() => {
    if (!table) return;
    let active = true;
    setLoading(true);
    setError('');
    let paths: string[];
    try {
      paths = [...extractFields(template, config.extraFields).templateFields, ...ruleFields(config.rules)];
    } catch {
      setError(t('模板字段格式有误，请先修正格式化配置'));
      setLoading(false);
      return;
    }
    const appends = appendPaths(
      table.fields,
      paths.map((p) => sourcePath(p, mapping?.details)),
    );
    const keys = basic
      .filter((f) => ['string', 'text'].includes(f.type))
      .map((f) => ({ [f.value]: { $includes: query.search } }));
    if (/^\d+$/.test(query.search)) keys.push({ id: { $eq: query.search } } as any);
    const filter = query.search ? { $or: keys.length ? keys : [{ id: { $eq: query.search } }] } : undefined;
    void client
      .resource(name)
      .list({ pageSize: 10, page: query.page, appends, filter })
      .then(({ data }) => {
        if (active) {
          setRows(data.data);
          setTotal(data.meta.count);
        }
      })
      .catch((e) => {
        if (active) {
          setError(errorText(e));
          setRows([]);
          setTotal(0);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [name, query, client, basic, config.extraFields, config.rules, mapping?.details, table, template, t]);
  function pick() {
    const systemPrintedAt = new Date().toISOString();
    const systemPrintedBy = user?.nickname || user?.username || '';
    const result = selected.map((row) => ({
      ...mapRecord(row, mapping?.details),
      systemPrintedAt,
      systemPrintedBy,
      printUserName: systemPrintedBy,
    }));
    onPick(JSON.stringify(result.length === 1 ? result[0] : result, null, 2));
  }
  return (
    <Drawer
      open
      width={900}
      title={t('选择业务数据')}
      onClose={onClose}
      extra={
        <Button type="primary" disabled={!selected.length || loading} onClick={pick}>
          {t('载入所选')} · {selected.length}
        </Button>
      }
    >
      {!table ? (
        <Alert showIcon type="info" message={t('请先绑定打印类型，模型类型还需配置当前表的字段映射。')} />
      ) : (
        <>
          <Space wrap style={{ marginBottom: 16 }}>
            <Select
              {...selectProps}
              style={{ width: 260 }}
              value={name}
              options={collectionOptions(tables)}
              onChange={(v) => {
                setName(v);
                setSelected([]);
                setRows([]);
                setQuery({ page: 1, search: '' });
              }}
            />
            <Input.Search
              key={name}
              placeholder={t('搜索文本或记录 ID')}
              style={{ width: 280 }}
              allowClear
              onSearch={(search) => setQuery({ page: 1, search: search.trim() })}
            />
          </Space>
          <Typography.Paragraph type="secondary">
            {t('仅用于本次预览和试印，业务数据不会保存到模板。')}
          </Typography.Paragraph>
          {error && <Alert type="error" message={error} />}
          <Table
            size="small"
            loading={loading}
            dataSource={rows}
            rowKey="id"
            scroll={{ x: 'max-content' }}
            rowSelection={{
              preserveSelectedRowKeys: true,
              selectedRowKeys: selected.map((row) => row.id),
              onChange: (_, values) => setSelected(values),
            }}
            columns={columns.map((f) => ({
              title: f.label,
              dataIndex: f.value,
              render: (v) => <span>{String(v ?? '').slice(0, 55)}</span>,
            }))}
            pagination={{
              pageSize: 10,
              total,
              current: query.page,
              showSizeChanger: false,
              onChange: (page) => setQuery((q) => ({ ...q, page })),
            }}
          />
        </>
      )}
    </Drawer>
  );
}
