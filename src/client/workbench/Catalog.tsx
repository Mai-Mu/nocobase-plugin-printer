import React, { useState } from 'react';
import {
  DeleteOutlined,
  EditOutlined,
  PlusOutlined,
  ImportOutlined,
  ReloadOutlined,
  SwapRightOutlined,
} from '@ant-design/icons';
import {
  Alert,
  Button,
  Drawer,
  Form,
  Input,
  Popconfirm,
  Radio,
  Select,
  Space,
  Table,
  Tag,
  Typography,
  message,
} from 'antd';
import { PageHeader, useKitTheme } from '@orchisky/client-kit/client';
import { validPath } from '../../common/resolve';
import type { PrinterAPI, PrinterCollection, Settings, ModelField, MappingDetail } from '../../common/contracts';
import { useT } from '../locale';
import { errorText } from '../library-derive';
import { collectionOptions, codeOptions, fieldOptions, selectProps } from '../fields-derive';

interface Props {
  api: PrinterAPI;
  settings: Settings;
  collections: PrinterCollection[];
  refresh: () => void;
  kind: 'type' | 'model' | 'mapping';
}
const grid: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(2,minmax(0,1fr))', gap: 16 };
export function Catalog(props: Props) {
  const { kind, api, settings, collections, refresh } = props;
  const t = useT();
  const ut = useKitTheme();
  const [editing, setEditing] = useState<any>();
  const [toast, holder] = message.useMessage();
  const label = { type: t('打印类型'), model: t('数据模型'), mapping: t('模型映射') }[kind];
  const sub = {
    type: t('一个打印类型可以关联多个模板，按业务记录匹配模板。'),
    model: t('定义可复用的打印字段，支持嵌套对象和明细数组。'),
    mapping: t('为模型打印类型选择一张业务表，建立字段对应关系。'),
  }[kind];
  const rows = { type: settings.types, model: settings.models, mapping: settings.mappings }[kind];
  const tableName = (name: string) => collections.find((c) => c.name === name)?.title || name;
  const nameOf = (rows: { code: string; name: string }[], code: string) =>
    rows.find((v) => v.code === code)?.name || code;
  async function remove(id: string | number) {
    try {
      await api.post('deleteSetting', { kind, id });
      refresh();
      toast.success(t('已删除'));
    } catch (e) {
      toast.error(errorText(e));
    }
  }
  return (
    <section
      style={{
        background: ut.surface,
        border: '1px solid ' + ut.border,
        borderRadius: ut.radius,
        boxShadow: ut.shadow,
        padding: 22,
      }}
    >
      {holder}
      <PageHeader
        title={label}
        subtitle={sub}
        extra={
          <Space>
            <Button aria-label={t('Refresh')} icon={<ReloadOutlined />} onClick={refresh} />
            <Button type="primary" icon={<PlusOutlined />} onClick={() => setEditing({ mode: 'DATABASE' })}>
              {t('新增')}
              {label}
            </Button>
          </Space>
        }
      />
      <Table<any>
        size="middle"
        dataSource={rows}
        rowKey="id"
        scroll={{ x: 700 }}
        pagination={{ hideOnSinglePage: true }}
        columns={[
          {
            title: t('名称'),
            dataIndex: 'name',
            render: (name, row) => (
              <Typography.Link strong onClick={() => setEditing(row)}>
                {name}
              </Typography.Link>
            ),
          },
          { title: t('编码'), dataIndex: 'code', render: (v) => <span style={{ fontFamily: ut.fontMono }}>{v}</span> },
          ...(kind === 'type'
            ? [
                {
                  title: t('数据来源'),
                  render: (_, row) => (
                    <>
                      <Tag>{row.mode === 'MODEL' ? t('数据模型') : t('业务表')}</Tag>
                      {row.mode === 'MODEL' ? nameOf(settings.models, row.sourceName) : tableName(row.sourceName)}
                    </>
                  ),
                },
                {
                  title: t('关联模板'),
                  render: (_, row) => settings.templates.filter((v) => v.typeCode === row.code).length,
                },
              ]
            : kind === 'mapping'
              ? [
                  { title: t('打印类型'), render: (_, row) => nameOf(settings.types, row.typeCode) },
                  { title: t('业务表'), render: (_, row) => tableName(row.collectionName) },
                  { title: t('映射字段'), render: (_, row) => row.details.length },
                ]
              : [{ title: t('模型字段'), render: (_, row) => row.fields.length }]),
          {
            title: t('操作'),
            width: 162,
            render: (_, row) => (
              <Space size={0}>
                <Button type="link" icon={<EditOutlined />} onClick={() => setEditing(row)}>
                  {t('编辑')}
                </Button>
                <Popconfirm title={t('确定删除此配置？')} onConfirm={() => remove(row.id)}>
                  <Button danger type="text" icon={<DeleteOutlined />}>
                    {t('Delete')}
                  </Button>
                </Popconfirm>
              </Space>
            ),
          },
        ]}
      />
      {editing && (
        <Edit
          {...props}
          label={label}
          row={editing}
          onClose={() => setEditing(undefined)}
          onSave={() => {
            setEditing(undefined);
            refresh();
            toast.success(t('已保存'));
          }}
        />
      )}
    </section>
  );
}

function Edit({
  api,
  kind,
  row,
  label,
  collections,
  settings,
  onClose,
  onSave,
}: Props & { row: any; label: string; onClose: () => void; onSave: () => void }) {
  const t = useT();
  const ut = useKitTheme();
  const [form] = Form.useForm();
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const mode = Form.useWatch('mode', form) ?? row.mode;
  const typeCode = Form.useWatch('typeCode', form);
  const collectionName = Form.useWatch('collectionName', form);
  const [from, setFrom] = useState<string>();
  const [paths, setPaths] = useState<string[]>([]);
  const modelCode = settings.types.find((item) => item.code === typeCode)?.sourceName;
  const fields = settings.models.find((item) => item.code === modelCode)?.fields || [];
  const sources = collectionOptions(collections);
  const options = fieldOptions(
    collections.find((item) => item.name === (kind === 'model' ? from : collectionName))?.fields || [],
  );
  const required = [{ required: true, message: t('请填写此项') }];
  const typeList = [
    ['string', t('文本')],
    ['integer', t('整数')],
    ['float', t('小数')],
    ['boolean', t('布尔值')],
    ['date', t('日期')],
    ['object', t('对象')],
    ['array', t('明细数组')],
  ].map(([value, label]) => ({ value, label }));
  const modelOptions = fields.map((f) => ({ value: f.path, label: f.title + ' · ' + f.path }));
  function importFields() {
    const rows: ModelField[] = form.getFieldValue('fields') || [];
    const selected = options.filter(
      (o) =>
        paths.some((p) => p === o.value || p.startsWith(o.value + '.')) && !rows.some((row) => row.path === o.value),
    );
    const additions = selected.map(({ value, field }) => ({
      path: value,
      title: field.label,
      type: field.multiple
        ? 'array'
        : field.target
          ? 'object'
          : typeList.some((o) => o.value === field.type)
            ? field.type
            : 'string',
    }));
    form.setFieldValue('fields', [...rows, ...additions]);
    setPaths([]);
  }
  function pair() {
    const rows: MappingDetail[] = form.getFieldValue('details') || [];
    const additions = fields
      .filter((f) => !rows.some((row) => row.modelField === f.path) && options.some((o) => o.value === f.path))
      .map((f) => ({ modelField: f.path, collectionField: f.path }));
    form.setFieldValue('details', [...rows, ...additions]);
    if (!additions.length) setError(t('没有可新增的同名字段'));
    else setError('');
  }
  async function save(values: any) {
    setError('');
    const items = kind === 'model' ? values.fields : values.details;
    if (kind !== 'type') {
      if (!items?.length) return setError(t('请至少添加一个字段'));
      const keys = items.map((o) => (kind === 'model' ? o.path : o.modelField));
      if (!keys.every(validPath) || keys.length !== new Set(keys).size)
        return setError(t('请检查字段路径是否有效且唯一'));
    }
    setSaving(true);
    try {
      await api.post('saveSetting', { kind, item: { ...values, id: row.id } });
      onSave();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setSaving(false);
    }
  }
  return (
    <Drawer
      open
      title={(row.id ? t('编辑') : t('新增')) + label}
      width={kind === 'type' ? 500 : 820}
      onClose={onClose}
      maskClosable={false}
      extra={
        <Space>
          <Button onClick={onClose}>{t('Cancel')}</Button>
          <Button type="primary" loading={saving} onClick={() => form.submit()}>
            {t('Save')}
          </Button>
        </Space>
      }
    >
      {error && <Alert showIcon type="error" message={error} style={{ marginBottom: 12 }} />}
      <Form form={form} layout="vertical" initialValues={row} onFinish={save} autoComplete="off">
        <div style={grid}>
          <Form.Item name="name" label={t('名称')} rules={required}>
            <Input maxLength={120} />
          </Form.Item>
          <Form.Item name="code" label={t('编码')} rules={required}>
            <Input maxLength={120} disabled={!!row.id} />
          </Form.Item>
        </div>
        {kind === 'type' && (
          <>
            <Form.Item label={t('数据来源')} name="mode" rules={required}>
              <Radio.Group
                optionType="button"
                buttonStyle="solid"
                options={[
                  { value: 'DATABASE', label: t('业务表') },
                  { value: 'MODEL', label: t('数据模型') },
                ]}
                onChange={() => form.setFieldValue('sourceName', undefined)}
              />
            </Form.Item>
            <Form.Item label={mode === 'MODEL' ? t('数据模型') : t('业务表')} name="sourceName" rules={required}>
              <Select {...selectProps} options={mode === 'MODEL' ? codeOptions(settings.models) : sources} />
            </Form.Item>
            <Typography.Text type="secondary">
              {mode === 'MODEL' ? t('保存后请在模型映射中关联业务表。') : t('设计模板时可直接选择此表及其关联字段。')}
            </Typography.Text>
          </>
        )}
        {kind === 'model' && (
          <>
            <Typography.Paragraph type="secondary">
              {t('从业务表导入字段或手动添加。用点号表示嵌套路径，明细的父字段选明细数组。')}
            </Typography.Paragraph>
            <div style={{ ...grid, gridTemplateColumns: '1fr 1.5fr auto', marginBottom: 20 }}>
              <Select
                {...selectProps}
                placeholder={t('业务表')}
                options={sources}
                onChange={(v) => {
                  setFrom(v);
                  setPaths([]);
                }}
              />
              <Select
                {...selectProps}
                mode="multiple"
                placeholder={t('选择字段')}
                value={paths}
                onChange={setPaths}
                maxTagCount="responsive"
                options={options}
              />
              <Button icon={<ImportOutlined />} disabled={!paths.length} onClick={importFields}>
                {t('导入字段')}
              </Button>
            </div>
          </>
        )}
        {kind === 'mapping' && (
          <div style={grid}>
            <Form.Item label={t('打印类型')} name="typeCode" rules={required}>
              <Select
                {...selectProps}
                options={codeOptions(settings.types.filter((o) => o.mode === 'MODEL'))}
                onChange={() => form.setFieldValue('details', [])}
              />
            </Form.Item>
            <Form.Item label={t('业务表')} name="collectionName" rules={required}>
              <Select {...selectProps} options={sources} onChange={() => form.setFieldValue('details', [])} />
            </Form.Item>
          </div>
        )}
        {kind !== 'type' && (
          <Form.List name={kind === 'model' ? 'fields' : 'details'}>
            {(list, { add, remove }) => (
              <>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    borderTop: '1px solid ' + ut.border,
                    paddingBlock: 12,
                  }}
                >
                  <strong>
                    {kind === 'model' ? t('模型字段') : t('映射字段')} · {list.length}
                  </strong>
                  {kind === 'mapping' && (
                    <Button disabled={!fields.length || !options.length} onClick={pair}>
                      {t('匹配同名字段')}
                    </Button>
                  )}
                </div>
                {list.map(({ key, name }) => (
                  <div
                    key={key}
                    style={{
                      display: 'grid',
                      gridTemplateColumns: kind === 'model' ? '1.3fr 1fr 125px auto' : '1fr auto 1fr auto',
                      gap: 10,
                      alignItems: 'baseline',
                    }}
                  >
                    {kind === 'model' ? (
                      <>
                        <Form.Item style={{ marginBottom: 12 }} name={[name, 'path']} rules={required}>
                          <Input placeholder={t('字段路径')} />
                        </Form.Item>
                        <Form.Item style={{ marginBottom: 12 }} name={[name, 'title']} rules={required}>
                          <Input placeholder={t('字段标题')} />
                        </Form.Item>
                        <Form.Item style={{ marginBottom: 12 }} name={[name, 'type']} rules={required}>
                          <Select options={typeList} />
                        </Form.Item>
                      </>
                    ) : (
                      <>
                        <Form.Item style={{ marginBottom: 12 }} name={[name, 'modelField']} rules={required}>
                          <Select {...selectProps} options={modelOptions} placeholder={t('模型字段')} />
                        </Form.Item>
                        <SwapRightOutlined style={{ color: ut.textMuted }} />
                        <Form.Item style={{ marginBottom: 12 }} name={[name, 'collectionField']} rules={required}>
                          <Select {...selectProps} options={options} placeholder={t('业务表字段')} />
                        </Form.Item>
                      </>
                    )}
                    <Button
                      aria-label={t('Delete')}
                      type="text"
                      danger
                      icon={<DeleteOutlined />}
                      onClick={() => remove(name)}
                    />
                  </div>
                ))}
                <Button
                  block
                  type="dashed"
                  icon={<PlusOutlined />}
                  onClick={() => add(kind === 'model' ? { type: 'string' } : {})}
                >
                  {t('添加字段')}
                </Button>
              </>
            )}
          </Form.List>
        )}
      </Form>
    </Drawer>
  );
}
