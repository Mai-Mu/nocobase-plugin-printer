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
  HistoryOutlined,
  InboxOutlined,
  MoreOutlined,
  PlusOutlined,
  PrinterOutlined,
  QrcodeOutlined,
  RollbackOutlined,
  SearchOutlined,
  SettingOutlined,
  UploadOutlined,
} from '@ant-design/icons';
import { Alert, Button, Dropdown, Input, Modal, Pagination, Space, Spin, Select, Typography, message } from 'antd';
import { EmptyState, Tag, useKitTheme } from '@orchisky/client-kit/client';
import { useT } from '../locale';
import { blank, configOf, Draft, errorText, LibraryAPI, pageSize, Saved, Summary } from '../library-derive';
import { parseTemplate } from '../engine/template';
import sample from '../samples/label-100x70.json';
import data from '../samples/print-data.json';
import { miniData, miniTemplate } from '../samples/label-5x5';
import { exampleData, shipment, shipmentData } from '../samples/example-data';

type DesignSession = { Editor: typeof import('./Editor').default; draft: Draft };
const TemplateOptions = React.lazy(() => import('./TemplateOptions').then((m) => ({ default: m.TemplateOptions })));
const TemplateCopy = React.lazy(() => import('./TemplateCopy').then((m) => ({ default: m.TemplateCopy })));
const VersionHistory = React.lazy(() => import('./VersionHistory'));

function savedDraft(record: Saved, t: ReturnType<typeof useT>): Draft {
  if (record.archived) throw new Error(t('Library.ArchivedReadOnly'));
  const { source, template } = parseTemplate(JSON.stringify(record.template), t);
  return { record, source, parsedTemplate: template, name: record.name, data: exampleData(template) };
}

export function Library({
  api,
  settings,
  collections,
  refresh,
  revision,
  linkedCode,
  onLinked,
}: {
  api: LibraryAPI;
  settings: Settings;
  collections: PrinterCollection[];
  refresh: () => void;
  revision: number;
  linkedCode?: string;
  onLinked?: () => void;
}) {
  const t = useT();
  const ut = useKitTheme();
  const [modal, modalHolder] = Modal.useModal();
  const [toast, toastHolder] = message.useMessage();
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState({ page: 1, search: '' });
  const [filters, setFilters] = useState<{
    category?: Category;
    typeCode?: string;
    enabled?: boolean;
    archived?: boolean;
    unpublished?: boolean;
  }>({});
  function filter(change: typeof filters) {
    setFilters((f) => ({ ...f, ...change }));
    setQuery((q) => ({ ...q, page: 1 }));
  }
  const [rows, setRows] = useState<Summary[]>([]);
  const [total, setTotal] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [session, setSession] = useState<DesignSession>();
  const [optionsRecord, setOptionsRecord] = useState<Saved>();
  const [copyRecord, setCopyRecord] = useState<Summary>();
  const [history, setHistory] = useState<Summary>();
  const input = useRef<HTMLInputElement>(null);
  const filtering = !!query.search || Object.values(filters).some((value) => value != null);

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
        const lastPage = Math.max(1, Math.ceil(meta.count / pageSize));
        if (query.page > lastPage) {
          setQuery((q) => ({ ...q, page: lastPage }));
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
  }, [api, query, filters, revision]);

  const perform = React.useCallback(
    async (fn: () => Promise<void>, signal?: AbortSignal) => {
      setBusy(true);
      try {
        await fn();
      } catch (e) {
        if (!signal?.aborted) toast.error(errorText(e));
      } finally {
        if (!signal?.aborted) setBusy(false);
      }
    },
    [toast],
  );

  const design = React.useCallback(
    (prepare: () => Draft | Promise<Draft>, signal?: AbortSignal) => {
      return perform(async () => {
        // 编辑器代码与模板详情并行加载，失败留在列表，重试时重新取最新记录。
        const [{ default: Editor }, draft] = await Promise.all([import('./Editor'), prepare()]);
        if (!signal?.aborted) setSession({ Editor, draft });
      }, signal);
    },
    [perform],
  );

  // 链接只消费一次，按编码从服务端取详情，避免依赖列表当前页或重复打开已关闭的编辑器。
  useEffect(() => {
    if (!linkedCode) return;
    const controller = new AbortController();
    const { signal } = controller;
    void design(async () => savedDraft(await api.get({ code: linkedCode }, signal), t), signal).then(() => {
      if (!signal.aborted) onLinked?.();
    });
    return () => controller.abort();
  }, [linkedCode, api, onLinked, design, t]);

  function edit(row: Summary) {
    return design(async () => savedDraft(await api.get(row.id), t));
  }

  function archive(row: Summary) {
    return perform(async () => {
      const { id, version } = row;
      const { bindings } = await api.post<{ bindings: string[] }>('archiveImpact', { id, version });
      modal.confirm({
        title: t('Library.Archive') + ' · ' + row.name,
        width: 510,
        content: (
          <>
            <div>{t('Library.ArchiveHint')}</div>
            {bindings.length > 0 && (
              <Alert
                style={{ marginTop: 12 }}
                type="warning"
                message={t('Library.BindingImpact')}
                description={
                  <ul style={{ paddingInlineStart: 18, margin: 0, maxHeight: '35vh', overflow: 'auto' }}>
                    {bindings.map((path, index) => (
                      <li key={index} style={{ overflowWrap: 'anywhere' }}>
                        {path}
                      </li>
                    ))}
                  </ul>
                }
              />
            )}
          </>
        ),
        okText: t('Library.ConfirmArchive'),
        okButtonProps: { danger: true },
        cancelText: t('Cancel'),
        onOk: async () => {
          try {
            await api.post('archive', { id, version, bindings });
            toast.success(t('Library.Archived'));
          } catch (e) {
            toast.error(errorText(e));
          }
          // 绑定关系或模板版本变化时也关闭旧确认框，下次归档重新检查。
          refresh();
        },
      });
    });
  }

  function unarchive(row: Summary) {
    modal.confirm({
      title: t('Library.Unarchive') + ' · ' + row.name,
      content: t('Library.UnarchiveHint'),
      okText: t('Library.Unarchive'),
      cancelText: t('Cancel'),
      onOk: async () => {
        try {
          await api.post('unarchive', { id: row.id, version: row.version });
          toast.success(t('Library.Unarchived'));
        } catch (e) {
          toast.error(errorText(e));
        }
        refresh();
      },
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

  function openShipment() {
    return design(() => ({
      name: t('Template.Shipment'),
      source: structuredClone(shipment),
      data: JSON.stringify(shipmentData, null, 2),
      config: { category: 'DOCUMENT' },
    }));
  }
  function openSample(mini: boolean) {
    return design(() => ({
      name: t(mini ? 'QR sample' : 'Delivery sample'),
      source: structuredClone(mini ? miniTemplate : sample),
      data: JSON.stringify(mini ? miniData : data, null, 2),
    }));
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
            onClick: () => design(() => blank(t('Untitled label'))),
          },
          {
            key: 'document',
            icon: <FileTextOutlined />,
            label: t('单据') + ' · A4',
            onClick: () => design(() => blank(t('未命名单据'), 'DOCUMENT')),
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
    <Space wrap size={6} style={{ marginInlineStart: 'auto' }}>
      <Dropdown
        menu={{
          items: [
            {
              key: 'delivery',
              label: t('Delivery sample'),
              icon: <BarcodeOutlined />,
              onClick: () => openSample(false),
            },
            { key: 'shipment', label: t('Template.Shipment'), icon: <FileTextOutlined />, onClick: openShipment },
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
    <>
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
            design(async () => {
              const { source, template } = parseTemplate(await file.text(), t);
              return {
                name: file.name.replace(/\.(txt|json)$/i, '').slice(0, 120),
                source,
                parsedTemplate: template,
                data: exampleData(template),
              };
            });
        }}
      />
      {error ? (
        <Alert type="error" showIcon message={error} action={<Button onClick={refresh}>{t('Retry')}</Button>} />
      ) : (
        <>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10, flexWrap: 'wrap' }}>
            <Input
              allowClear
              prefix={<SearchOutlined style={{ color: ut.textMuted }} />}
              style={{ flex: '1 1 180px', maxWidth: 260, minWidth: 0 }}
              value={search}
              maxLength={120}
              placeholder={t('Search by name or code')}
              onChange={(e) => setSearch(e.target.value)}
            />
            <Select
              {...selectProps}
              allowClear
              style={{ flex: '1 1 138px', maxWidth: 190, minWidth: 0 }}
              value={filters.typeCode}
              onChange={(typeCode) => filter({ typeCode })}
              placeholder={t('全部打印类型')}
              options={codeOptions(settings.types)}
            />
            <Select
              allowClear
              style={{ width: 114 }}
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
              style={{ minWidth: 106 }}
              aria-label={t('状态')}
              value={filters.archived ? 'archived' : filters.unpublished ? 'unpublished' : filters.enabled?.toString()}
              onChange={(value) =>
                filter({
                  enabled: value === 'true' || value === 'false' ? value === 'true' : undefined,
                  unpublished: value === 'unpublished' ? true : undefined,
                  archived: value === 'archived' ? true : undefined,
                })
              }
              placeholder={t('状态')}
              options={[
                { value: 'true', label: t('启用') },
                { value: 'false', label: t('停用') },
                { value: 'unpublished', label: t('Library.Unpublished') },
                { value: 'archived', label: t('Library.Archived') },
              ]}
            />
            {tools}
          </div>
          <Spin spinning={busy || !loaded}>
            {rows.length
              ? rows.map((row) => (
                  <div
                    key={row.id}
                    style={{
                      borderTop: '1px solid ' + ut.border,
                      paddingBlock: 6,
                      display: 'flex',
                      alignItems: 'center',
                      gap: 10,
                      flexWrap: 'wrap',
                    }}
                  >
                    <div
                      style={{
                        width: 28,
                        height: 28,
                        display: 'grid',
                        placeItems: 'center',
                        fontSize: 16,
                        color: ut.accent,
                        background: ut.accentWeak,
                        borderRadius: ut.radiusSm,
                      }}
                    >
                      <PrinterOutlined />
                    </div>
                    <div style={{ flex: '1 1 235px', minWidth: 0, display: 'flex', alignItems: 'center', gap: 10 }}>
                      <Typography.Link
                        strong
                        ellipsis
                        title={row.name}
                        style={{ minWidth: 0, fontSize: 14 }}
                        disabled={!!row.unsupported && !row.publishedVersion}
                        onClick={() => (row.archived || row.unsupported ? setHistory(row) : edit(row))}
                      >
                        {row.name}
                      </Typography.Link>
                      <div
                        title={row.code}
                        style={{
                          color: ut.textMuted,
                          fontFamily: ut.fontMono,
                          fontSize: 12,
                          flexShrink: 0,
                          maxWidth: '60%',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {row.code}
                      </div>
                    </div>
                    <div style={{ minWidth: 148, display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
                      {row.publishedVersion > 0 ? (
                        <>
                          <Button
                            type="link"
                            size="small"
                            style={{ fontFamily: ut.fontMono, paddingInline: 2 }}
                            title={t('Library.Versions')}
                            onClick={() => setHistory(row)}
                          >
                            V{row.publishedVersion}
                          </Button>
                          {row.archived ? (
                            <Tag tone="neutral" label={t('Library.Archived')} />
                          ) : (
                            <Tag
                              tone={row.enabled ? 'success' : 'neutral'}
                              label={row.enabled ? t('启用') : t('停用')}
                            />
                          )}
                          {row.hasDraft && <Tag tone="warning" label={t('Library.HasDraft')} />}
                        </>
                      ) : (
                        <Tag tone="warning" label={t('Library.Unpublished')} />
                      )}
                    </div>
                    <div style={{ flex: '0 1 155px', minWidth: 0, display: 'flex', alignItems: 'center', gap: 6 }}>
                      <Tag
                        tone={row.enabled === false ? 'neutral' : 'processing'}
                        label={row.category === 'DOCUMENT' ? t('单据') : t('标签')}
                      />
                      <Typography.Text type="secondary" ellipsis={{ tooltip: true }}>
                        {settings.types.find((o) => o.code === row.typeCode)?.name || t('未绑定')}
                      </Typography.Text>
                    </div>
                    {row.unsupported && <Typography.Text type="warning">{t('Template.Version')}</Typography.Text>}
                    {row.width && (
                      <span style={{ minWidth: 110, fontVariantNumeric: 'tabular-nums' }}>
                        {row.width} × {row.height} mm
                      </span>
                    )}
                    {row.archived ? (
                      <Space size={6} style={{ marginInlineStart: 'auto' }}>
                        <Button icon={<HistoryOutlined />} onClick={() => setHistory(row)}>
                          {t('Library.Versions')}
                        </Button>
                        <Button icon={<RollbackOutlined />} onClick={() => unarchive(row)}>
                          {t('Library.Unarchive')}
                        </Button>
                      </Space>
                    ) : (
                      <Space size={6} style={{ marginInlineStart: 'auto' }}>
                        <Button disabled={row.unsupported} icon={<EditOutlined />} onClick={() => edit(row)}>
                          {t('Design')}
                        </Button>
                        <Button
                          disabled={row.unsupported}
                          icon={<SettingOutlined />}
                          onClick={() =>
                            perform(async () => {
                              const saved = await api.get(row.id);
                              if (saved.archived) throw new Error(t('Library.ArchivedReadOnly'));
                              setOptionsRecord(saved);
                            })
                          }
                        >
                          {t('设置')}
                        </Button>
                        <Dropdown
                          trigger={['click']}
                          menu={{
                            items: [
                              row.publishedVersion > 0
                                ? {
                                    key: 'history',
                                    icon: <HistoryOutlined />,
                                    label: t('Library.Versions'),
                                    onClick: () => setHistory(row),
                                  }
                                : null,
                              {
                                key: 'copy',
                                disabled: row.unsupported,
                                icon: <CopyOutlined />,
                                label: t('Duplicate'),
                                onClick: () => setCopyRecord(row),
                              },
                              row.publishedVersion > 0
                                ? {
                                    key: 'archive',
                                    icon: <InboxOutlined />,
                                    label: t('Library.Archive'),
                                    onClick: () => archive(row),
                                  }
                                : {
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
                    )}
                  </div>
                ))
              : loaded && (
                  <EmptyState
                    icon={<FileAddOutlined />}
                    title={filtering ? t('No matches') : t('No templates yet')}
                    hint={!filtering && t('Choose an example to start designing')}
                    action={
                      !filtering && (
                        <Space wrap>
                          <Button icon={<BarcodeOutlined />} onClick={() => openSample(false)}>
                            {t('Delivery sample')}
                          </Button>
                          <Button icon={<FileTextOutlined />} onClick={openShipment}>
                            {t('Template.Shipment')}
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
              align="end"
              showTotal={() => t('每页 {{size}} 条', { size: pageSize })}
              showSizeChanger={false}
              style={{ marginTop: 6, paddingTop: 12, borderTop: '1px solid ' + ut.border }}
              current={query.page}
              pageSize={pageSize}
              total={total}
              onChange={(page) => setQuery((q) => ({ ...q, page }))}
            />
          </Spin>
        </>
      )}
      {history && (
        <React.Suspense fallback={<Spin fullscreen />}>
          <VersionHistory
            api={api}
            code={history.code}
            record={history}
            onClose={() => setHistory(undefined)}
            onRestore={
              history.archived
                ? undefined
                : () => {
                    setHistory(undefined);
                    refresh();
                  }
            }
            onConflict={(e) => {
              setHistory(undefined);
              toast.error(errorText(e));
              refresh();
            }}
          />
        </React.Suspense>
      )}
      {copyRecord && (
        <React.Suspense fallback={<Spin fullscreen />}>
          <TemplateCopy
            row={copyRecord}
            api={api}
            onClose={() => setCopyRecord(undefined)}
            onCopied={() => {
              setCopyRecord(undefined);
              toast.success(t('Template copied'));
              setSearch('');
              setFilters({});
              setQuery({ page: 1, search: '' });
              refresh();
            }}
          />
        </React.Suspense>
      )}
      {optionsRecord && (
        <React.Suspense fallback={<Spin fullscreen />}>
          <TemplateOptions
            saved
            unpublished={!optionsRecord.publishedVersion}
            name={optionsRecord.name}
            config={configOf(optionsRecord)}
            template={optionsRecord.publishedTemplate ?? optionsRecord.template}
            settings={settings}
            collections={collections}
            onClose={() => setOptionsRecord(undefined)}
            onApply={async (config, name) => {
              await api.write('update', { ...config, id: optionsRecord.id, version: optionsRecord.version, name });
              setOptionsRecord(undefined);
              toast.success(t('Library.SettingsSaved'));
              refresh();
            }}
          />
        </React.Suspense>
      )}
      {session && (
        <session.Editor
          api={api}
          initial={session.draft}
          settings={settings}
          collections={collections}
          onBack={() => {
            setSession(undefined);
            refresh();
          }}
        />
      )}
    </>
  );
}
