import type { Settings, PrinterCollection, Category } from '../../common/contracts';
import { codeOptions, selectProps } from '../fields-derive';
import React, { useEffect, useRef, useState } from 'react';
import {
  BarcodeOutlined,
  CopyOutlined,
  DeleteOutlined,
  EditOutlined,
  FileAddOutlined,
  FileTextOutlined,
  MoreOutlined,
  PlusOutlined,
  PrinterOutlined,
  QrcodeOutlined,
  ReloadOutlined,
  SearchOutlined,
  SettingOutlined,
  UploadOutlined,
} from '@ant-design/icons';
import {
  Alert,
  Button,
  Dropdown,
  Input,
  Modal,
  Pagination,
  Space,
  Spin,
  Select,
  Tag,
  Tooltip,
  Typography,
  message,
} from 'antd';
import { EmptyState, PageHeader, useKitTheme } from '@orchisky/client-kit/client';
import { useT } from '../locale';
import { blank, configOf, Draft, errorText, LibraryAPI, pageSize, Saved, Summary } from '../library-derive';
import { parseTemplate } from '../engine/template';
import sample from '../samples/label-100x70.json';
import data from '../samples/print-data.json';
import { miniData, miniTemplate } from '../samples/label-5x5';
import { exampleData } from '../samples/example-data';

const Editor = React.lazy(() => import('./Editor'));
const TemplateOptions = React.lazy(() => import('./TemplateOptions').then((m) => ({ default: m.TemplateOptions })));

export function Library({
  api,
  settings,
  collections,
  refresh: sync,
}: {
  api: LibraryAPI;
  settings: Settings;
  collections: PrinterCollection[];
  refresh: () => void;
}) {
  const t = useT();
  const ut = useKitTheme();
  const [modal, modalHolder] = Modal.useModal();
  const [toast, toastHolder] = message.useMessage();
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState({ page: 1, search: '' });
  const [filters, setFilters] = useState<{ category?: Category; typeCode?: string; enabled?: boolean }>({});
  function filter(change: typeof filters) {
    setFilters((f) => ({ ...f, ...change }));
    setQuery((q) => ({ ...q, page: 1 }));
  }
  const [rows, setRows] = useState<Summary[]>([]);
  const [total, setTotal] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState<Draft>();
  const [optionsRecord, setOptionsRecord] = useState<Saved>();
  const input = useRef<HTMLInputElement>(null);
  const refresh = () => setQuery((q) => ({ ...q }));

  useEffect(() => {
    const timer = setTimeout(
      () => setQuery((q) => (q.search === search.trim() ? q : { page: 1, search: search.trim() })),
      250,
    );
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setLoaded(false);
    setError('');
    api
      .list(query.page, query.search, signal, filters)
      .then(({ data, meta }) => {
        if (signal.aborted) return;
        if (!data.length && query.page > 1) {
          setQuery((q) => ({ ...q, page: q.page - 1 }));
          return;
        }
        setRows(data);
        setTotal(meta.count);
        setLoaded(true);
      })
      .catch((e) => {
        if (signal.aborted) return;
        setRows([]);
        setError(errorText(e));
        setLoaded(true);
      });
    return () => controller.abort();
  }, [api, query, filters]);

  async function perform(fn: () => Promise<void>) {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  function edit(row: Summary, view: 'design' | 'settings' = 'design') {
    return perform(async () => {
      const record = await api.get(row.id);
      if (view === 'settings') {
        setOptionsRecord(record);
        return;
      }
      const { source, template } = parseTemplate(JSON.stringify(record.template), t);
      setDraft({ record, source, name: record.name, data: exampleData(template) });
    });
  }

  function remove(row: Summary) {
    modal.confirm({
      title: t('Delete this template?'),
      content: row.name + ' · ' + t('Its shared print layout will also be deleted'),
      okText: t('Delete'),
      okButtonProps: { danger: true },
      cancelText: t('Cancel'),
      onOk: async () => {
        try {
          await api.remove(row);
          toast.success(t('Template deleted'));
          refresh();
        } catch (e) {
          toast.error(errorText(e));
          throw e;
        }
      },
    });
  }

  function openSample(mini: boolean) {
    setDraft({
      name: t(mini ? 'QR sample' : 'Delivery sample'),
      source: structuredClone(mini ? miniTemplate : sample),
      data: JSON.stringify(mini ? miniData : data, null, 2),
    });
  }

  const create = (
    <Dropdown
      trigger={['click']}
      menu={{
        items: [
          {
            key: 'label',
            icon: <BarcodeOutlined />,
            label: t('标签') + ' · 100 × 70 mm',
            onClick: () => setDraft(blank(t('Untitled label'))),
          },
          {
            key: 'document',
            icon: <FileTextOutlined />,
            label: t('单据') + ' · A4',
            onClick: () => setDraft(blank(t('未命名单据'), 'DOCUMENT')),
          },
        ],
      }}
    >
      <Button type="primary" icon={<PlusOutlined />}>
        {t('New template')}
      </Button>
    </Dropdown>
  );
  const tools = (
    <Space wrap>
      <Dropdown
        menu={{
          items: [
            {
              key: 'delivery',
              label: t('Delivery sample'),
              icon: <BarcodeOutlined />,
              onClick: () => openSample(false),
            },
            { key: 'mini', label: t('QR sample'), icon: <QrcodeOutlined />, onClick: () => openSample(true) },
          ],
        }}
        trigger={['click']}
      >
        <Button icon={<FileTextOutlined />}>{t('Examples')}</Button>
      </Dropdown>
      <Button icon={<UploadOutlined />} onClick={() => input.current?.click()}>
        {t('Import JSON')}
      </Button>
      {create}
    </Space>
  );

  return (
    <section
      style={{
        background: ut.surface,
        border: '1px solid ' + ut.border,
        borderRadius: ut.radius,
        boxShadow: ut.shadow,
        padding: '18px 22px',
        color: ut.text,
      }}
    >
      {toastHolder}
      {modalHolder}
      <input
        hidden
        ref={input}
        type="file"
        accept=".json,.txt,application/json,text/plain"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file)
            perform(async () => {
              const { source, template } = parseTemplate(await file.text(), t);
              setDraft({
                name: file.name.replace(/\.(txt|json)$/i, '').slice(0, 120),
                source,
                data: exampleData(template),
              });
            });
        }}
      />
      <PageHeader
        title={t('Template library')}
        style={{ alignItems: 'center', marginBottom: 14 }}
        extra={!error && loaded ? tools : null}
      />
      {error ? (
        <Alert type="error" showIcon message={error} action={<Button onClick={refresh}>{t('Retry')}</Button>} />
      ) : (
        <Spin spinning={busy || !loaded}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 12, flexWrap: 'wrap' }}>
            <Input
              allowClear
              prefix={<SearchOutlined style={{ color: ut.textMuted }} />}
              style={{ width: 240, maxWidth: '70%' }}
              value={search}
              maxLength={120}
              placeholder={t('Search by name or code')}
              onChange={(e) => setSearch(e.target.value)}
            />
            <Select
              {...selectProps}
              allowClear
              style={{ width: 198 }}
              value={filters.typeCode}
              onChange={(typeCode) => filter({ typeCode })}
              placeholder={t('全部打印类型')}
              options={codeOptions(settings.types)}
            />
            <Select
              allowClear
              style={{ width: 125 }}
              value={filters.category}
              onChange={(category) => filter({ category })}
              placeholder={t('模板分类')}
              options={[
                { value: 'LABEL', label: t('标签') },
                { value: 'DOCUMENT', label: t('单据') },
              ]}
            />
            <Select
              allowClear
              style={{ width: 112 }}
              value={filters.enabled}
              onChange={(enabled) => filter({ enabled })}
              placeholder={t('状态')}
              options={[
                { value: true, label: t('启用') },
                { value: false, label: t('停用') },
              ]}
            />
            <Typography.Text type="secondary">
              {t('Templates')} · {total}
            </Typography.Text>
            <Tooltip title={t('Refresh')}>
              <Button
                aria-label={t('Refresh')}
                style={{ marginInlineStart: 'auto' }}
                icon={<ReloadOutlined />}
                onClick={refresh}
              />
            </Tooltip>
          </div>
          {rows.length
            ? rows.map((row) => (
                <div
                  key={row.id}
                  style={{
                    borderTop: '1px solid ' + ut.border,
                    padding: '8px 0',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 12,
                    flexWrap: 'wrap',
                  }}
                >
                  <div
                    style={{
                      width: 34,
                      height: 34,
                      display: 'grid',
                      placeItems: 'center',
                      fontSize: 18,
                      color: ut.accent,
                      background: ut.accentWeak,
                      borderRadius: ut.radiusSm,
                    }}
                  >
                    <PrinterOutlined />
                  </div>
                  <div style={{ flex: '1 1 190px', minWidth: 0 }}>
                    <Typography.Link
                      strong
                      ellipsis
                      title={row.name}
                      style={{ display: 'block', width: 'fit-content', maxWidth: '100%', fontSize: 15 }}
                      onClick={() => edit(row)}
                    >
                      {row.name}
                    </Typography.Link>
                    <div
                      title={row.code}
                      style={{
                        color: ut.textMuted,
                        fontFamily: ut.fontMono,
                        fontSize: 12,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {row.code}
                    </div>
                  </div>
                  <div style={{ flex: '0 1 200px', minWidth: 0, display: 'flex', alignItems: 'center', gap: 6 }}>
                    <Tag color={row.enabled === false ? undefined : ut.accent}>
                      {row.category === 'DOCUMENT' ? t('单据') : t('标签')}
                    </Tag>
                    {row.enabled === false ? <Tag>{t('停用')}</Tag> : null}
                    <Typography.Text type="secondary" ellipsis={{ tooltip: true }}>
                      {settings.types.find((o) => o.code === row.typeCode)?.name || t('未绑定')}
                    </Typography.Text>
                  </div>
                  {row.width && (
                    <span style={{ minWidth: 110, fontVariantNumeric: 'tabular-nums' }}>
                      {row.width} × {row.height} mm
                    </span>
                  )}
                  <Space size={6} style={{ marginInlineStart: 'auto' }}>
                    <Button icon={<EditOutlined />} onClick={() => edit(row)}>
                      {t('Design')}
                    </Button>
                    <Button icon={<SettingOutlined />} onClick={() => edit(row, 'settings')}>
                      {t('设置')}
                    </Button>
                    <Dropdown
                      trigger={['click']}
                      menu={{
                        items: [
                          {
                            key: 'copy',
                            icon: <CopyOutlined />,
                            label: t('Duplicate'),
                            onClick: () =>
                              perform(async () => {
                                await api.write('copy', {
                                  id: row.id,
                                  name: row.name.slice(0, 100) + ' · ' + t('Copy'),
                                });
                                toast.success(t('Template copied'));
                                setSearch('');
                                setQuery({ page: 1, search: '' });
                              }),
                          },
                          {
                            key: 'delete',
                            danger: true,
                            icon: <DeleteOutlined />,
                            label: t('Delete'),
                            onClick: () => remove(row),
                          },
                        ],
                      }}
                    >
                      <Button aria-label={t('More')} icon={<MoreOutlined />} />
                    </Dropdown>
                  </Space>
                </div>
              ))
            : loaded && (
                <EmptyState
                  icon={<FileAddOutlined />}
                  title={query.search ? t('No matches') : t('No templates yet')}
                  hint={!query.search && t('Choose an example to start designing')}
                  action={
                    !query.search && (
                      <Space wrap>
                        <Button icon={<BarcodeOutlined />} onClick={() => openSample(false)}>
                          {t('Delivery sample')}
                        </Button>
                        <Button icon={<QrcodeOutlined />} onClick={() => openSample(true)}>
                          {t('QR sample')}
                        </Button>
                      </Space>
                    )
                  }
                />
              )}
          <Pagination
            hideOnSinglePage
            showSizeChanger={false}
            style={{ marginTop: 16 }}
            current={query.page}
            pageSize={pageSize}
            total={total}
            onChange={(page) => setQuery((q) => ({ ...q, page }))}
          />
        </Spin>
      )}
      {optionsRecord && (
        <React.Suspense fallback={<Spin fullscreen />}>
          <TemplateOptions
            directSave
            saved
            name={optionsRecord.name}
            config={configOf(optionsRecord)}
            template={optionsRecord.template}
            settings={settings}
            collections={collections}
            onClose={() => setOptionsRecord(undefined)}
            onApply={async (config, name) => {
              await api.write('update', { ...config, id: optionsRecord.id, version: optionsRecord.version, name });
              setOptionsRecord(undefined);
              toast.success(t('Template saved'));
              sync();
              refresh();
            }}
          />
        </React.Suspense>
      )}
      {draft && (
        <React.Suspense fallback={<Spin fullscreen />}>
          <Editor
            api={api}
            initial={draft}
            settings={settings}
            collections={collections}
            onBack={() => {
              setDraft(undefined);
              sync();
              refresh();
            }}
          />
        </React.Suspense>
      )}
    </section>
  );
}
