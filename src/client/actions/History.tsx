import { reprintGroups } from '../../common/reprint';
import React, { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { EyeOutlined, HistoryOutlined, PrinterOutlined, SearchOutlined } from '@ant-design/icons';
import {
  Alert,
  Button,
  Checkbox,
  DatePicker,
  Form,
  Input,
  Modal,
  Pagination,
  Select,
  Spin,
  Tabs,
  Typography,
  message,
} from 'antd';
import { EmptyState, useKitTheme } from '@orchisky/client-kit/client';
import type { Batch, CompactBatch, Id, PrinterAPI, PrinterCollection, ReprintLog } from '../../common/contracts';
import { collectionOptions, selectProps } from '../fields-derive';
import { errorText, pageSize as listPageSize } from '../library-derive';
import { drawerForm, drawerGrid, DrawerSection, ManagementDrawer } from '../workbench/ManagementDrawer';
import { PrintMethod } from '../silent/PrintMethod';
import { Help } from '../Help';
import { useT } from '../locale';
import { ExportButtons } from '../print/ExportButtons';
import { historyPages, restoreBatch } from './actions-derive';

const Preview = React.lazy(() => import('./Preview').then((m) => ({ default: m.Preview })));
const VersionHistory = React.lazy(() => import('../workbench/VersionHistory'));
const when = (value: string) => (value ? new Date(value).toLocaleString() : '—');
const bar: React.CSSProperties = { display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 12 };
const grow: React.CSSProperties = { flex: '1 1 180px', minWidth: 0, overflowWrap: 'anywhere' };

interface RecordQuery {
  page: number;
  search: string;
  collectionName?: string;
  printedAt?: [string, string];
}

export function History({
  api,
  revision,
  collections,
}: {
  api: PrinterAPI;
  revision: number;
  collections: PrinterCollection[];
}) {
  const t = useT();
  const ut = useKitTheme();
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState<RecordQuery>({ page: 1, search: '' });
  const [data, setData] = useState<{ items: Batch[]; total: number }>({ items: [], total: 0 });
  const [error, setError] = useState('');
  const [pending, setPending] = useState(true);
  const [batch, setBatch] = useState<Batch>();

  useEffect(() => {
    const timer = setTimeout(
      () => setQuery((q) => (q.search === search.trim() ? q : { ...q, search: search.trim(), page: 1 })),
      250,
    );
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    let active = true;
    setPending(true);
    setError('');
    api
      .post<typeof data>('records', { ...query, pageSize: listPageSize })
      .then((result) => {
        if (!active) return;
        setData(result);
        setPending(false);
      })
      .catch((e) => {
        if (!active) return;
        setError(errorText(e));
        setPending(false);
      });
    return () => {
      active = false;
    };
  }, [api, query, revision]);

  const cell: React.CSSProperties = {
    padding: '8px 10px',
    textAlign: 'start',
    overflow: 'hidden',
    whiteSpace: 'nowrap',
    textOverflow: 'ellipsis',
  };
  const header = { ...cell, color: ut.textSecondary, fontWeight: 600 };
  const filtering = query.search || query.collectionName || query.printedAt;
  return (
    <>
      <div style={{ ...bar, gap: 8, marginBottom: 12 }}>
        <Input
          allowClear
          prefix={<SearchOutlined style={{ color: ut.textMuted }} />}
          value={search}
          style={{ flex: '1 1 210px', maxWidth: 300 }}
          maxLength={120}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={t('搜索批次、打印来源或打印人')}
        />
        <Select
          {...selectProps}
          allowClear
          style={{ width: 200, maxWidth: '100%' }}
          value={query.collectionName}
          options={collectionOptions(collections)}
          placeholder={t('业务表')}
          onChange={(collectionName) => setQuery((q) => ({ ...q, page: 1, collectionName }))}
        />
        <DatePicker.RangePicker
          style={{ maxWidth: '100%' }}
          placeholder={[t('开始日期'), t('结束日期')]}
          onChange={(range) => {
            const printedAt: RecordQuery['printedAt'] =
              range?.[0] && range[1]
                ? [range[0].startOf('day').toISOString(), range[1].endOf('day').toISOString()]
                : undefined;
            setQuery((q) => ({ ...q, page: 1, printedAt }));
          }}
        />
      </div>
      {error ? (
        <Alert type="error" showIcon message={error} />
      ) : (
        <Spin spinning={pending}>
          <div style={{ overflowX: 'auto' }}>
            <table
              aria-label={t('打印记录')}
              style={{ width: '100%', minWidth: 980, tableLayout: 'fixed', borderCollapse: 'collapse' }}
            >
              <thead style={{ background: ut.surfaceSubtle }}>
                <tr>
                  <th style={{ ...header, width: 208 }}>{t('打印批次')}</th>
                  <th style={header}>{t('打印来源')}</th>
                  <th style={header}>{t('业务表')}</th>
                  <th style={header}>{t('打印人')}</th>
                  <th style={{ ...header, width: 198 }}>{t('打印时间')}</th>
                  <th style={{ ...header, width: 115, textAlign: 'end' }}>{t('Printer.Record count')}</th>
                  <th style={{ ...header, width: 179, textAlign: 'end' }}>{t('操作')}</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((row) => (
                  <tr key={row.id} style={{ borderBottom: '1px solid ' + ut.border }}>
                    <td style={cell}>
                      <Typography.Link strong style={{ fontFamily: ut.fontMono }} onClick={() => setBatch(row)}>
                        {row.code}
                      </Typography.Link>
                    </td>
                    <td style={cell} title={row.source}>
                      {row.source}
                    </td>
                    <td style={{ ...cell, color: ut.textSecondary }} title={row.collectionName}>
                      {row.collectionName}
                    </td>
                    <td style={cell} title={row.printedBy}>
                      {row.printedBy}
                    </td>
                    <td style={{ ...cell, fontVariantNumeric: 'tabular-nums' }} title={when(row.createdAt)}>
                      {when(row.createdAt)}
                    </td>
                    <td style={{ ...cell, textAlign: 'end', fontVariantNumeric: 'tabular-nums' }}>{row.count}</td>
                    <td style={{ ...cell, textAlign: 'end' }}>
                      <Button onClick={() => setBatch(row)}>{t('明细与补打')}</Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!pending && !data.items.length && (
            <EmptyState icon={<HistoryOutlined />} title={filtering ? t('未找到匹配的批次') : t('暂无打印记录')} />
          )}
          <Pagination
            style={{ marginTop: 12 }}
            align="end"
            showTotal={(total) => t('批次') + ' · ' + total}
            showSizeChanger={false}
            pageSize={listPageSize}
            current={query.page}
            total={data.total}
            onChange={(page) => setQuery((q) => ({ ...q, page }))}
          />
        </Spin>
      )}
      {batch && <BatchDrawer key={batch.id} api={api} batch={batch} onClose={() => setBatch(undefined)} />}
    </>
  );
}

function BatchDrawer({ api, batch, onClose }: { api: PrinterAPI; batch: Batch; onClose: () => void }) {
  const pageSize = 12;
  const t = useT();
  const ut = useKitTheme();
  const [modal, holder] = Modal.useModal();
  const [item, setItem] = useState<Batch>();
  const [error, setError] = useState('');
  const [version, setVersion] = useState(0);
  const [selected, setSelected] = useState<Id[]>([]);
  const [page, setPage] = useState(1);
  const [logPage, setLogPage] = useState(1);
  const [preview, setPreview] = useState<number>();
  const [published, setPublished] = useState<{ code: string; publishedVersion: number }>();
  const [printing, setBusy] = useState(false);
  const [exporting, setExporting] = useState(false);
  const busy = printing || exporting;
  const lock = useRef(false);
  const details = item?.details || [];
  const snapshots = useMemo(() => historyPages(item?.details || []), [item?.details]);
  const logs = item?.logs || [];
  const line = { ...bar, borderTop: '1px solid ' + ut.border, paddingBlock: 14 };

  useEffect(() => {
    let active = true;
    setError('');
    api
      .post<Batch | CompactBatch>('record', { id: batch.id, compact: true })
      .then((result) => {
        if (active) setItem(restoreBatch(result, t));
      })
      .catch((e) => {
        if (active) setError(errorText(e));
      });
    return () => {
      active = false;
    };
  }, [api, batch.id, version, t]);

  function reprint(detailIds: Id[]) {
    if (!detailIds.length || lock.current) return;
    let printServer = false;
    modal.confirm({
      width: 520,
      title: t('按历史快照补打') + ' · ' + detailIds.length,
      content: (
        <div style={{ display: 'grid', gap: 8 }}>
          <div>
            {t('Helper.Method')}
            <Help
              title={
                t('补打使用当时的模板和数据。提交后将写入补打履历，取消浏览器打印不会撤销记录。') +
                ' ' +
                t('Helper.Hint')
              }
            />
          </div>
          <PrintMethod
            onChange={(value) => {
              printServer = value;
            }}
          />
        </div>
      ),
      okText: t('确认补打'),
      cancelText: t('取消'),
      async onOk() {
        if (lock.current) return;
        lock.current = true;
        setBusy(true);
        let recorded = false;
        const silent = printServer;
        try {
          const { printBusiness } = await import('../print');
          const byId = new Map(details.map((entry) => [String(entry.id), entry]));
          const selectedRows = detailIds.map((id) => byId.get(String(id)));
          if (selectedRows.some((row) => !row)) throw new Error(t('Print record not found'));
          await printBusiness(
            reprintGroups(selectedRows),
            t,
            async () => {
              const { logs } = await api.post<{ logs?: ReprintLog[] }>('reprint', {
                id: batch.id,
                detailIds,
                logsOnly: true,
              });
              recorded = true;
              setSelected([]);
              setPreview(undefined);
              setLogPage(1);
              if (logs) setItem((prev) => prev && { ...prev, logs });
              else setVersion((v) => v + 1); // 旧服务端只返回打印分组，需重新获取履历。
            },
            silent,
          );
        } catch (e) {
          message.error((recorded && silent ? t('Helper.Reprinted') + ' · ' : '') + errorText(e));
        } finally {
          lock.current = false;
          setBusy(false);
        }
      },
    });
  }

  const historySource = (ids: Id[]) => ({
    download: api.download,
    name: t('历史快照') + '-' + batch.id + '-' + ids.length,
    values: () => ({ kind: 'history', recordId: batch.id, detailIds: ids }),
  });
  const exportIds = details.filter((d) => !selected.length || selected.includes(d.id)).map((d) => d.id);
  const detailView = (
    <>
      <div style={{ ...bar, marginBottom: 12 }}>
        <Checkbox
          checked={!!details.length && selected.length === details.length}
          indeterminate={!!selected.length && selected.length < details.length}
          disabled={busy || !details.length}
          onChange={(e) => setSelected(e.target.checked ? details.map((d) => d.id) : [])}
        >
          {t('全选')} ({details.length})
        </Checkbox>
        <span style={{ marginInlineStart: 'auto', color: ut.textSecondary }}>
          {t(selected.length ? 'Export.Selection' : 'Export.All')} ({exportIds.length})
        </span>
        <ExportButtons
          {...historySource(exportIds)}
          description={t('Export.History')}
          disabled={busy || !exportIds.length}
          onBusy={setExporting}
        />
        <Button
          disabled={busy || !selected.length}
          onClick={() => reprint(details.filter((d) => selected.includes(d.id)).map((d) => d.id))}
        >
          {t('补打选中')} ({selected.length})
        </Button>
        <Button
          icon={<PrinterOutlined />}
          type="primary"
          disabled={busy || !details.length}
          onClick={() => reprint(details.map((d) => d.id))}
        >
          {t('整批补打')}
        </Button>
      </div>
      {details.slice((page - 1) * pageSize, page * pageSize).map((entry, i) => {
        const index = (page - 1) * pageSize + i;
        return (
          <div key={entry.id} style={line}>
            <Checkbox
              aria-label={t('选择记录') + ' ' + entry.id}
              checked={selected.includes(entry.id)}
              disabled={busy}
              onChange={(e) =>
                setSelected((list) => (e.target.checked ? [...list, entry.id] : list.filter((id) => id !== entry.id)))
              }
            />
            <div style={grow}>
              <Typography.Text strong>{entry.name}</Typography.Text> · {entry.code}
              {entry.publishedVersion > 0 ? (
                <Button
                  size="small"
                  type="link"
                  title={t('Library.ViewVersion')}
                  style={{ fontFamily: ut.fontMono }}
                  disabled={busy}
                  onClick={() => setPublished({ code: entry.code, publishedVersion: entry.publishedVersion })}
                >
                  V{entry.publishedVersion}
                </Button>
              ) : (
                <Typography.Text type="secondary"> · {t('Library.UnknownVersion')}</Typography.Text>
              )}
              <div style={{ color: ut.textSecondary }}>
                {t('明细 ID')} {entry.id} · {t('数据 ID')} {entry.sourceId}
                {item?.hookBinding &&
                  entry.category === 'LABEL' &&
                  entry.splitIndex != null &&
                  entry.copyIndex != null && (
                    <> · {t('Hook.HistoryPosition', { split: entry.splitIndex, copy: entry.copyIndex })}</>
                  )}
              </div>
            </div>
            <Button icon={<EyeOutlined />} onClick={() => setPreview(index)} disabled={busy}>
              {t('历史快照')}
            </Button>
            <Button disabled={busy} onClick={() => reprint([entry.id])}>
              {t('补打')}
            </Button>
          </div>
        );
      })}
      <Pagination
        hideOnSinglePage
        showSizeChanger={false}
        current={page}
        total={details.length}
        pageSize={pageSize}
        onChange={setPage}
      />
    </>
  );

  const logView = (
    <>
      {!logs.length && <EmptyState icon={<HistoryOutlined />} title={t('暂无补打履历')} />}
      {logs.slice((logPage - 1) * pageSize, logPage * pageSize).map((log) => (
        <div key={log.id} style={line}>
          <div style={grow}>
            <Typography.Text strong>{log.printedBy}</Typography.Text> · {when(log.createdAt)}
            <div style={{ color: ut.textSecondary }}>
              {t('明细 ID')} · {log.detailIds.join(', ')}
            </div>
          </div>
          {t('补打')} · {log.count}
        </div>
      ))}
      <Pagination
        hideOnSinglePage
        showSizeChanger={false}
        current={logPage}
        total={logs.length}
        pageSize={pageSize}
        onChange={setLogPage}
      />
    </>
  );

  return (
    <ManagementDrawer title={t('打印批次') + ' · ' + batch.code} busy={busy} onClose={onClose}>
      {holder}
      <DrawerSection first title={t('基本信息')} icon={<HistoryOutlined />}>
        <Form {...drawerForm} component="div">
          <div style={drawerGrid}>
            {[
              [t('打印来源'), batch.source],
              [t('业务表'), batch.collectionName],
              [t('打印人'), batch.printedBy],
              [t('打印时间'), when(batch.createdAt)],
            ].map(([name, value]) => (
              <Form.Item key={name} label={name} style={{ margin: 0, minWidth: 0, overflowWrap: 'anywhere' }}>
                <Typography.Text>{value || '—'}</Typography.Text>
              </Form.Item>
            ))}
          </div>
        </Form>
      </DrawerSection>
      <DrawerSection>
        {error ? (
          <Alert
            type="error"
            showIcon
            message={error}
            action={<Button onClick={() => setVersion((v) => v + 1)}>{t('重试')}</Button>}
          />
        ) : !item ? (
          <Spin />
        ) : (
          <Tabs
            items={[
              { key: 'details', label: t('打印明细') + ' (' + details.length + ')', children: detailView },
              { key: 'logs', label: t('补打履历') + ' (' + logs.length + ')', children: logView },
            ]}
          />
        )}
      </DrawerSection>
      {published && (
        <Suspense fallback={<Spin fullscreen />}>
          <VersionHistory
            api={api}
            code={published.code}
            initialVersion={published.publishedVersion}
            onClose={() => setPublished(undefined)}
          />
        </Suspense>
      )}
      {preview != null && (
        <Suspense fallback={<Spin />}>
          <Preview
            history
            busy={busy}
            items={snapshots}
            exportSource={(index) => historySource([details[index].id])}
            initialPage={preview}
            onClose={() => setPreview(undefined)}
            onPrint={(index) => reprint([details[index].id])}
          />
        </Suspense>
      )}
    </ManagementDrawer>
  );
}
