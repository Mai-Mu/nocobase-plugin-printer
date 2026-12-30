import React, { useState } from 'react';
import { Help } from '../Help';
import {
  DatabaseOutlined,
  DeleteOutlined,
  FileTextOutlined,
  LinkOutlined,
  EditOutlined,
  PlusOutlined,
  ImportOutlined,
  SearchOutlined,
  SwapRightOutlined,
} from '@ant-design/icons';
import {
  Alert,
  Button,
  Form,
  Input,
  Modal,
  Popconfirm,
  Radio,
  Select,
  Space,
  Table,
  Tabs,
  Tooltip,
  Typography,
  message,
} from 'antd';
import { Tag, useKitTheme } from '@orchisky/client-kit/client';
import { validPath } from '../../common/resolve';
import type { PrinterAPI, PrinterCollection, Settings, ModelField, MappingDetail } from '../../common/contracts';
import { useT } from '../locale';
import { errorText, pageSize } from '../library-derive';
import { FieldTreeSelect } from '../FieldTreeSelect';
import { collectionOptions, codeOptions, findField, modelTree, selectProps } from '../fields-derive';
import { drawerForm, drawerGrid, DrawerSection, ManagementDrawer } from './ManagementDrawer';
import { catalogRows, modelScopes } from './catalog-derive';
import { HookFields, HookSummary } from './HookFields';
import type { CatalogFilter, ModelScope } from './catalog-derive';

type Props = {
  api: PrinterAPI;
  settings: Settings;
  collections: PrinterCollection[];
  refresh: () => void;
} & ({ kind: 'type' | 'model'; scope?: never } | { kind: 'mapping'; scope: ModelScope });

function fieldTypes(t: (key: string) => string) {
  return [
    ['string', t('文本')],
    ['integer', t('整数')],
    ['float', t('小数')],
    ['boolean', t('布尔值')],
    ['date', t('日期')],
    ['object', t('对象')],
    ['array', t('明细数组')],
  ].map(([value, label]) => ({ value, label }));
}

const itemStyle: React.CSSProperties = { margin: 0, minWidth: 0 };
export function Catalog(props: Props) {
  const { kind, api, scope, collections, refresh } = props;
  const settings = scope ? { ...props.settings, types: scope.types, mappings: scope.mappings } : props.settings;
  const groups = React.useMemo(() => (kind === 'model' ? modelScopes(props.settings) : null), [kind, props.settings]);
  const t = useT();
  const ut = useKitTheme();
  const [editing, setEditing] = useState<{ row: any; mappings?: boolean }>();
  const [toast, holder] = message.useMessage();
  const label = { type: t('打印类型'), model: t('数据模型'), mapping: t('业务表映射') }[kind];
  const [filter, setFilter] = useState<CatalogFilter>({});
  const [page, setPage] = useState(1);
  const rows = catalogRows(settings, kind, filter);
  const change = (patch: CatalogFilter) => {
    setFilter((old) => ({ ...old, ...patch }));
    setPage(1);
  };
  const tableName = (name: string) => collections.find((c) => c.name === name)?.title || name;
  const nameOf = (rows: { code: string; name: string }[], code: string) =>
    rows.find((v) => v.code === code)?.name || code;
  function create() {
    if (kind === 'type') setEditing({ row: { mode: 'DATABASE' } });
    else if (kind === 'mapping' && settings.types.length === 1)
      setEditing({ row: { typeCode: settings.types[0].code } });
    else setEditing({ row: {} });
  }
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
    <>
      {holder}
      <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
        <Input
          allowClear
          prefix={<SearchOutlined style={{ color: ut.textMuted }} />}
          value={filter.search ?? ''}
          style={{ flex: '1 1 210px', maxWidth: 288 }}
          maxLength={120}
          placeholder={kind === 'model' ? t('搜索名称、编码或模型字段') : t('搜索名称或编码')}
          onChange={(e) => change({ search: e.target.value })}
        />
        {kind === 'type' && (
          <>
            <Select
              allowClear
              style={{ width: 150 }}
              placeholder={t('数据来源')}
              value={filter.mode}
              onChange={(mode) => change({ mode })}
              options={[
                { value: 'DATABASE', label: t('业务表') },
                { value: 'MODEL', label: t('数据模型') },
              ]}
            />
            <Select
              allowClear
              style={{ width: 160 }}
              placeholder={t('关联模板')}
              value={filter.binding}
              onChange={(binding) => change({ binding })}
              options={[
                { value: 'linked', label: t('已关联模板') },
                { value: 'unlinked', label: t('未关联模板') },
              ]}
            />
          </>
        )}
        {kind === 'model' && (
          <Select
            allowClear
            style={{ width: 160 }}
            placeholder={t('字段类型')}
            value={filter.fieldType}
            onChange={(fieldType) => change({ fieldType })}
            options={fieldTypes(t)}
          />
        )}
        {kind === 'mapping' && (
          <>
            <Select
              {...selectProps}
              allowClear
              style={{ width: 200 }}
              placeholder={t('打印类型')}
              value={filter.typeCode}
              onChange={(typeCode) => change({ typeCode })}
              options={codeOptions(settings.types)}
            />
            <Select
              {...selectProps}
              allowClear
              style={{ width: 200 }}
              placeholder={t('业务表')}
              value={filter.collectionName}
              onChange={(collectionName) => change({ collectionName })}
              options={collectionOptions(collections)}
            />
          </>
        )}
        <Button type="primary" icon={<PlusOutlined />} style={{ marginInlineStart: 'auto' }} onClick={create}>
          {kind === 'mapping' ? t('新增映射') : t('新增') + label}
        </Button>
      </div>
      <Table<any>
        size="small"
        dataSource={rows}
        rowKey="id"
        scroll={{ x: 700 }}
        pagination={{
          pageSize,
          current: Math.min(page, Math.max(1, Math.ceil(rows.length / pageSize))),
          hideOnSinglePage: true,
          showSizeChanger: false,
          onChange: setPage,
        }}
        columns={[
          {
            title: t('名称'),
            dataIndex: 'name',
            render: (name, row) => (
              <Typography.Link strong onClick={() => setEditing({ row })}>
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
                      <Tag
                        tone={row.mode === 'MODEL' ? 'processing' : 'neutral'}
                        label={row.mode === 'MODEL' ? t('数据模型') : t('业务表')}
                        style={{ marginInlineEnd: 8 }}
                      />
                      {row.mode === 'MODEL' ? nameOf(settings.models, row.sourceName) : tableName(row.sourceName)}
                    </>
                  ),
                },
                {
                  title: t('Hook.Title'),
                  render: (_, row) => <HookSummary type={row} hooks={settings.hooks} />,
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
                  {
                    title: (
                      <Tooltip title={t('仅统计单独配置的字段，子字段可沿用父级映射。')}>
                        <span>{t('已映射字段')}</span>
                      </Tooltip>
                    ),
                    render: (_, row) => row.details.length + ' / ' + scope.model.fields.length,
                  },
                ]
              : [
                  { title: t('模型字段'), render: (_, row) => row.fields.length },
                  {
                    title: t('业务表映射'),
                    render: (_, row) => (
                      <Button
                        type="link"
                        size="small"
                        icon={<LinkOutlined />}
                        aria-label={row.name + ' · ' + t('业务表映射')}
                        onClick={() => setEditing({ row, mappings: true })}
                      >
                        {groups.get(row.code).mappings.length}
                      </Button>
                    ),
                  },
                ]),
          {
            title: t('操作'),
            width: 162,
            render: (_, row) => (
              <Space size={0}>
                <Button type="link" icon={<EditOutlined />} onClick={() => setEditing({ row })}>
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
          settings={settings}
          label={label}
          row={editing.row}
          group={groups?.get(editing.row.code)}
          openMappings={editing.mappings}
          onClose={() => setEditing(undefined)}
          onSave={() => {
            setEditing(undefined);
            refresh();
            toast.success(t('已保存'));
          }}
        />
      )}
    </>
  );
}

function Edit({
  api,
  kind,
  scope,
  refresh,
  row,
  group,
  openMappings,
  label,
  collections,
  settings,
  onClose,
  onSave,
}: Props & {
  row: any;
  label: string;
  group?: ModelScope;
  openMappings?: boolean;
  onClose: () => void;
  onSave: () => void;
}) {
  const t = useT();
  const ut = useKitTheme();
  const [form] = Form.useForm();
  const [tab, setTab] = useState(openMappings ? 'mappings' : 'fields');
  const [dirty, setDirty] = useState(false);
  const [modal, modalHolder] = Modal.useModal();
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const mode = Form.useWatch('mode', form) ?? row.mode;
  const collectionName = Form.useWatch('collectionName', form);
  const [from, setFrom] = useState<string>();
  const [paths, setPaths] = useState<string[]>([]);
  const model = scope?.model;
  const fields = model?.fields || [];
  const modelFields = React.useMemo(() => modelTree(model?.fields ?? []), [model]);
  const modelPaths = React.useMemo(() => new Set(model?.fields.map((f) => f.path)), [model]);
  const sources = collectionOptions(collections);
  const sourceName = kind === 'model' ? from : collectionName;
  const sourceFields = collections.find((item) => item.name === sourceName)?.fields ?? [];
  const required = [{ required: true, message: t('请填写此项') }];
  const typeList = fieldTypes(t);
  function importFields() {
    const rows: ModelField[] = form.getFieldValue('fields') || [];
    // 只补齐所选路径的祖先，按父级在前的顺序导入，避免扫描无关的关联树。
    const selected = new Set<string>();
    for (const path of paths) {
      let prefix = '';
      for (const part of path.split('.')) {
        prefix = prefix ? prefix + '.' + part : part;
        selected.add(prefix);
      }
    }
    for (const row of rows) selected.delete(row.path);
    const additions: ModelField[] = [];
    for (const path of selected) {
      const field = findField(sourceFields, path);
      if (!field) continue;
      additions.push({
        path,
        title: field.label,
        type: field.multiple
          ? 'array'
          : field.target
            ? 'object'
            : typeList.some((o) => o.value === field.type)
              ? field.type
              : 'string',
      });
    }
    form.setFieldValue('fields', [...rows, ...additions]);
    if (additions.length) setDirty(true);
    setPaths([]);
  }
  function pair() {
    const rows: MappingDetail[] = form.getFieldValue('details') || [];
    const existing = new Set(rows.map((row) => row.modelField));
    const additions = fields
      .filter((f) => !existing.has(f.path) && findField(sourceFields, f.path))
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
      if (
        !keys.every(validPath) ||
        keys.length !== new Set(keys).size ||
        (kind === 'mapping' && keys.some((key) => !modelPaths.has(key)))
      )
        return setError(t('请检查字段路径是否有效且唯一'));
    }
    setSaving(true);
    try {
      const item = { ...values, id: row.id };
      if (kind === 'type') {
        item.beforeHook ??= null;
        item.afterHook ??= null;
      }
      await api.post('saveSetting', { kind, item });
      onSave();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setSaving(false);
    }
  }
  const editor = (
    <>
      {error && <Alert showIcon type="error" message={error} style={{ marginBottom: 12 }} />}
      <Form
        {...drawerForm}
        name={'printer-' + kind}
        form={form}
        initialValues={row}
        onFinish={save}
        autoComplete="off"
        disabled={saving}
        onValuesChange={kind === 'model' ? () => setDirty(true) : undefined}
      >
        <DrawerSection first title={t('基本信息')} icon={<FileTextOutlined />}>
          <div style={drawerGrid}>
            <Form.Item name="name" label={t('名称')} rules={required} style={itemStyle}>
              <Input maxLength={120} />
            </Form.Item>
            <Form.Item name="code" label={t('编码')} rules={required} style={itemStyle}>
              <Input maxLength={120} disabled={!!row.id} />
            </Form.Item>
          </div>
        </DrawerSection>
        {kind === 'type' && (
          <DrawerSection title={t('数据来源')} icon={<DatabaseOutlined />}>
            <div style={drawerGrid}>
              <Form.Item label={t('数据来源')} name="mode" rules={required} style={itemStyle}>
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
              <Form.Item
                label={mode === 'MODEL' ? t('数据模型') : t('业务表')}
                name="sourceName"
                style={itemStyle}
                rules={required}
                tooltip={
                  mode === 'MODEL'
                    ? t('保存后，在「数据模型」中打开对应模型，进入「业务表映射」关联业务表。')
                    : t('设计模板时可直接选择此表及其关联字段。')
                }
              >
                <Select {...selectProps} options={mode === 'MODEL' ? codeOptions(settings.models) : sources} />
              </Form.Item>
            </div>
          </DrawerSection>
        )}
        {kind === 'type' && <HookFields mode={mode} hooks={settings.hooks} />}
        {kind === 'model' && (
          <DrawerSection
            title={
              <>
                {t('导入字段')}
                <Help title={t('从业务表导入字段或手动添加。用点号表示嵌套路径，明细的父字段选明细数组。')} />
              </>
            }
            icon={<ImportOutlined />}
          >
            <div style={drawerGrid}>
              <Form.Item label={t('业务表')} style={itemStyle}>
                <Select
                  {...selectProps}
                  placeholder={t('业务表')}
                  options={sources}
                  onChange={(v) => {
                    setFrom(v);
                    setPaths([]);
                  }}
                />
              </Form.Item>
              <Form.Item label={t('选择字段')} style={itemStyle}>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                  <FieldTreeSelect<string[]>
                    key={sourceName}
                    fields={sourceFields}
                    kind="all"
                    style={{ flex: '1 1 140px', minWidth: 0 }}
                    multiple
                    placeholder={t('选择字段')}
                    value={paths}
                    onChange={setPaths}
                    maxTagCount="responsive"
                  />
                  <Button icon={<ImportOutlined />} disabled={!paths.length} onClick={importFields}>
                    {t('导入字段')}
                  </Button>
                </div>
              </Form.Item>
            </div>
          </DrawerSection>
        )}
        {kind === 'mapping' && (
          <DrawerSection title={t('数据来源')} icon={<DatabaseOutlined />}>
            <div style={drawerGrid}>
              <Form.Item label={t('打印类型')} name="typeCode" rules={required} style={itemStyle}>
                <Select
                  {...selectProps}
                  options={codeOptions(settings.types)}
                  onChange={() => form.setFieldValue('details', [])}
                />
              </Form.Item>
              <Form.Item label={t('业务表')} name="collectionName" rules={required} style={itemStyle}>
                <Select {...selectProps} options={sources} onChange={() => form.setFieldValue('details', [])} />
              </Form.Item>
            </div>
          </DrawerSection>
        )}
        {kind !== 'type' && (
          <Form.List name={kind === 'model' ? 'fields' : 'details'}>
            {(list, { add, remove }) => (
              <DrawerSection
                title={(kind === 'model' ? t('模型字段') : t('映射字段')) + ' · ' + list.length}
                icon={kind === 'model' ? <DatabaseOutlined /> : <LinkOutlined />}
                extra={
                  kind === 'mapping' && (
                    <Button disabled={!fields.length || !sourceFields.length} onClick={pair}>
                      {t('匹配同名字段')}
                    </Button>
                  )
                }
              >
                {list.map(({ key, name }) => (
                  <div
                    key={key}
                    style={{
                      display: 'grid',
                      gridTemplateColumns:
                        kind === 'model'
                          ? 'minmax(0,1.3fr) minmax(0,1fr) 125px auto'
                          : 'minmax(0,1fr) auto minmax(0,1fr) auto',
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
                          <FieldTreeSelect
                            fields={modelFields}
                            kind="all"
                            selectable={(_, path) => modelPaths.has(path)}
                            placeholder={t('模型字段')}
                          />
                        </Form.Item>
                        <SwapRightOutlined style={{ color: ut.textMuted }} />
                        <Form.Item style={{ marginBottom: 12 }} name={[name, 'collectionField']} rules={required}>
                          <FieldTreeSelect fields={sourceFields} kind="all" placeholder={t('业务表字段')} />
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
              </DrawerSection>
            )}
          </Form.List>
        )}
      </Form>
    </>
  );
  function close() {
    if (!dirty) return onClose();
    modal.confirm({
      title: t('Discard unsaved changes?'),
      okText: t('Discard'),
      cancelText: t('Continue editing'),
      okButtonProps: { danger: true },
      onOk: onClose,
    });
  }
  const title =
    kind === 'mapping' ? (row.id ? t('编辑映射') : t('新增映射')) : (row.id ? t('编辑') : t('新增')) + label;
  function mappings() {
    if (!row.id) return <Alert showIcon type="info" message={t('请先保存数据模型，再在「打印类型」中选择此模型。')} />;
    if (!group?.types.length)
      return (
        <Alert
          showIcon
          type="info"
          message={t('还没有打印类型使用此模型。请先在「打印类型」中将数据来源设为「数据模型」，并选择此模型。')}
        />
      );
    return (
      <>
        {dirty && (
          <Alert
            type="info"
            showIcon
            style={{ marginBottom: 12 }}
            message={t('映射使用已保存的模型字段。当前修改保留在「模型字段」中。')}
          />
        )}
        <Catalog
          kind="mapping"
          scope={group}
          api={api}
          collections={collections}
          settings={settings}
          refresh={refresh}
        />
      </>
    );
  }
  return (
    <ManagementDrawer
      title={kind === 'model' && row.id ? title + ' · ' + row.name : title}
      busy={saving}
      onClose={close}
      onSave={tab === 'fields' ? () => form.submit() : undefined}
    >
      {modalHolder}
      {kind === 'model' ? (
        <Tabs
          activeKey={tab}
          onChange={setTab}
          items={[
            { key: 'fields', label: t('模型字段'), children: editor },
            {
              key: 'mappings',
              label: t('业务表映射') + ' (' + (group?.mappings.length ?? 0) + ')',
              disabled: saving,
              children: mappings(),
            },
          ]}
        />
      ) : (
        editor
      )}
    </ManagementDrawer>
  );
}
