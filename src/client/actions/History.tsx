import React, { Suspense, useEffect, useRef, useState } from 'react';
import { EyeOutlined, HistoryOutlined, PrinterOutlined, ReloadOutlined, SearchOutlined } from '@ant-design/icons';
import {
  Alert,
  Button,
  Checkbox,
  Drawer,
  Input,
  Modal,
  Pagination,
  Space,
  Spin,
  Tabs,
  Typography,
  message,
} from 'antd';
import { EmptyState, PageHeader, useKitTheme } from '@orchisky/client-kit/client';
import type { Batch, Id, PrinterAPI, PrintGroup } from '../../common/contracts';
import { errorText, pageSize } from '../library-derive';
import { useT } from '../locale';

const Preview = React.lazy(() => import('./Preview').then((m) => ({ default: m.Preview })));
const when = (value: string) => (value ? new Date(value).toLocaleString() : '—');
const bar: React.CSSProperties = { display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 12 };
const grow: React.CSSProperties = { flex: '1 1 180px', minWidth: 0, overflowWrap: 'anywhere' };

export function History({ api }: { api: PrinterAPI }) {
  const t = useT();
  const ut = useKitTheme();
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState({ page: 1, search: '' });
  const [data, setData] = useState<{ items: Batch[]; total: number }>({ items: [], total: 0 });
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const [batch, setBatch] = useState<Batch>();

  useEffect(() => {
    const timer = setTimeout(
      () => setQuery((q) => (q.search === search.trim() ? q : { search: search.trim(), page: 1 })),
      250,
    );
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    let active = true;
    setPending(true);
    setError('');
    api
      .post<typeof data>('records', { ...query, pageSize })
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
  }, [api, query]);

  return (
    <>
      <PageHeader title={t('打印记录')} subtitle={t('按批次查看打印明细、历史快照和补打履历')} />
      <div style={{ ...bar, marginBottom: 16 }}>
        <Input
          allowClear
          prefix={<SearchOutlined style={{ color: ut.textMuted }} />}
          value={search}
          style={{ width: 320, maxWidth: '70%' }}
          maxLength={120}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={t('搜索批次或打印来源')}
        />
        <Typography.Text type="secondary">
          {t('批次')} · {data.total}
        </Typography.Text>
        <Button
          icon={<ReloadOutlined />}
          aria-label={t('刷新')}
          style={{ marginInlineStart: 'auto' }}
          onClick={() => setQuery((q) => ({ ...q }))}
        />
      </div>
      {error ? (
        <Alert type="error" showIcon message={error} />
      ) : (
        <Spin spinning={pending}>
          {data.items.map((row) => (
            <div key={row.id} style={{ ...bar, borderTop: '1px solid ' + ut.border, paddingBlock: 14 }}>
              <HistoryOutlined style={{ fontSize: 20, color: ut.accent }} />
              <div style={grow}>
                <Typography.Link strong onClick={() => setBatch(row)}>
                  {row.code}
                </Typography.Link>
                <div style={{ color: ut.textSecondary }}>
                  {row.source} · {row.collectionName}
                </div>
              </div>
              <div style={grow}>
                {row.printedBy}
                <div style={{ color: ut.textSecondary }}>{when(row.createdAt)}</div>
              </div>
              <Typography.Text>
                {t('记录')} · {row.count}
              </Typography.Text>
              <Button onClick={() => setBatch(row)}>{t('明细与补打')}</Button>
            </div>
          ))}
          {!pending && !data.items.length && (
            <EmptyState icon={<HistoryOutlined />} title={query.search ? t('未找到匹配的批次') : t('暂无打印记录')} />
          )}
          <Pagination
            style={{ marginBlock: 16 }}
            hideOnSinglePage
            showSizeChanger={false}
            pageSize={pageSize}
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
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const details = item?.details || [];
  const logs = item?.logs || [];
  const line = { ...bar, borderTop: '1px solid ' + ut.border, paddingBlock: 14 };

  useEffect(() => {
    let active = true;
    setError('');
    api
      .post<Batch>('record', { id: batch.id })
      .then((result) => {
        if (active) setItem(result);
      })
      .catch((e) => {
        if (active) setError(errorText(e));
      });
    return () => {
      active = false;
    };
  }, [api, batch.id, version]);

  function reprint(detailIds: Id[]) {
    if (!detailIds.length || lock.current) return;
    modal.confirm({
      title: t('按历史快照补打') + ' · ' + detailIds.length,
      content: t('补打使用当时的模板和数据。提交后将写入补打履历，取消浏览器打印不会撤销记录。'),
      okText: t('确认补打'),
      cancelText: t('取消'),
      async onOk() {
        if (lock.current) return;
        lock.current = true;
        setBusy(true);
        try {
          const { printBusiness } = await import('../print');
          const { groups } = await api.post<{ groups: PrintGroup[] }>('reprint', { id: batch.id, detailIds });
          setSelected([]);
          setPreview(undefined);
          setLogPage(1);
          setVersion((v) => v + 1);
          await printBusiness(groups, t);
        } catch (e) {
          message.error(errorText(e));
        } finally {
          lock.current = false;
          setBusy(false);
        }
      },
    });
  }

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
        <Button
          disabled={busy || !selected.length}
          style={{ marginInlineStart: 'auto' }}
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
              <div style={{ color: ut.textSecondary }}>
                {t('明细 ID')} {entry.id} · {t('数据 ID')} {entry.sourceId}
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
    <Drawer
      open
      width={760}
      title={t('打印批次') + ' · ' + batch.code}
      onClose={onClose}
      closable={!busy}
      maskClosable={!busy}
      keyboard={!busy}
    >
      {holder}
      <Space size={16} wrap>
        <Typography.Text strong>{batch.source}</Typography.Text>
        {batch.collectionName}{' '}
        <Typography.Text type="secondary">
          {batch.printedBy} · {when(batch.createdAt)}
        </Typography.Text>
      </Space>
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
      {preview != null && (
        <Suspense fallback={<Spin />}>
          <Preview
            history
            busy={busy}
            items={details}
            initialPage={preview}
            onClose={() => setPreview(undefined)}
            onPrint={(index) => reprint([details[index].id])}
          />
        </Suspense>
      )}
    </Drawer>
  );
}
