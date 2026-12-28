import React, { useEffect, useMemo, useState } from 'react';
import { Help } from '../Help';
import { CodeOutlined, CopyOutlined, PrinterOutlined, RollbackOutlined } from '@ant-design/icons';
import { Alert, Button, Empty, Input, Modal, Pagination, Select, Space, Spin, Timeline, message } from 'antd';
import copy from 'copy-to-clipboard';
import { useKitTheme } from '@orchisky/client-kit/client';
import type { Category, PrinterAPI } from '../../common/contracts';
import type { PublishedDesign } from '../../common/versioning';
import { parsePrintRows } from '../engine/template';
import { errorText, Saved, Summary, unpack } from '../library-derive';
import { useT } from '../locale';
import { LabelPreview, PrintDialog } from '../print';
import { exampleData } from '../samples/example-data';
import { ManagementDrawer } from './ManagementDrawer';

interface Props {
  api: PrinterAPI;
  code: string;
  initialVersion?: number;
  onClose: () => void;
  record?: Summary;
  onRestore?: (value: Saved) => void;
  dirty?: boolean;
  onConflict?: (e: unknown) => void;
}

type Detail = PublishedDesign & { category?: Category };
const pageSize = 10;
const when = (value: string) => (value ? new Date(value).toLocaleString() : '—');

export default function VersionHistory({
  api,
  code,
  initialVersion,
  record,
  onClose,
  onRestore,
  dirty,
  onConflict,
}: Props) {
  const t = useT();
  const ut = useKitTheme();
  const [query, setQuery] = useState({ page: 1, locate: initialVersion });
  const [selected, setSelected] = useState(initialVersion);
  const [latest, setLatest] = useState(record?.publishedVersion);
  const [list, setList] = useState<{ versions: PublishedDesign[]; count: number }>();
  const [error, setError] = useState('');
  const [restoring, setRestoring] = useState(false);
  const [modal, holder] = Modal.useModal();
  const [toast, toastHolder] = message.useMessage();

  useEffect(() => {
    let active = true;
    setError('');
    setList(undefined);
    api
      .post<typeof list>('versions', { code, page: query.page, pageSize })
      .then((result) => {
        if (!active) return;
        if (query.page === 1) setLatest(result.versions[0]?.publishedVersion);
        // 打印记录可以直接定位较旧版本，只补取所在页的摘要，不逐页请求或读取其他版本正文。
        if (query.locate && result.count >= query.locate) {
          const page = Math.floor((result.count - query.locate) / pageSize) + 1;
          if (page !== query.page) return setQuery({ page, locate: undefined });
        }
        setList(result);
        setSelected((current) =>
          result.versions.some((version) => version.publishedVersion === current)
            ? current
            : result.versions[0]?.publishedVersion,
        );
      })
      .catch((e) => {
        if (active) setError(errorText(e));
      });
    return () => {
      active = false;
    };
  }, [api, code, query]);

  function restore() {
    modal.confirm({
      title: t('Version.RestoreConfirm', { version: selected }),
      content: (
        <>
          <p>{t('Version.RestoreHint')}</p>
          {(record.hasDraft || dirty) && <Alert showIcon type="warning" message={t('Version.Overwrite')} />}
        </>
      ),
      okText: t('Version.Restore'),
      okButtonProps: { danger: !!(record.hasDraft || dirty) },
      cancelText: t('Cancel'),
      onOk: async () => {
        setRestoring(true);
        try {
          const saved = await api.post<Saved>('restoreVersion', {
            id: record.id,
            version: record.version,
            publishedVersion: selected,
          });
          onRestore(saved);
          onClose();
        } catch (e) {
          if (onConflict && (e?.response?.status ?? e?.status) === 409) onConflict(e);
          else toast.error(errorText(e));
        } finally {
          setRestoring(false);
        }
      },
    });
  }

  return (
    <ManagementDrawer busy={restoring} title={t('Library.Versions') + ' · ' + (record?.name || code)} onClose={onClose}>
      {holder}
      {toastHolder}
      <div style={{ height: '100%', display: 'flex', gap: 20, flexWrap: 'wrap' }}>
        <aside style={{ flex: '1 1 230px', minWidth: 0, display: 'flex', flexDirection: 'column', maxHeight: '100%' }}>
          <div style={{ overflow: 'auto', flex: 1, minHeight: 130, padding: '12px 6px 0' }}>
            {error ? (
              <Alert
                type="error"
                message={error}
                action={<Button onClick={() => setQuery({ ...query })}>{t('Retry')}</Button>}
              />
            ) : !list ? (
              <Spin />
            ) : list.count === 0 ? (
              <Empty description={t('Library.Unpublished')} />
            ) : (
              <Timeline
                key={query.page}
                items={list.versions.map((row) => {
                  const active = row.publishedVersion === selected;
                  return {
                    color: active ? ut.accent : ut.borderStrong,
                    children: (
                      <button
                        type="button"
                        aria-pressed={active}
                        onClick={() => setSelected(row.publishedVersion)}
                        style={{
                          display: 'grid',
                          gap: 3,
                          width: '100%',
                          padding: '6px 10px',
                          textAlign: 'left',
                          font: 'inherit',
                          color: ut.text,
                          overflowWrap: 'anywhere',
                          cursor: 'pointer',
                          background: active ? ut.token.colorPrimaryBg : 'transparent',
                          border: '1px solid ' + (active ? ut.accent : 'transparent'),
                          borderRadius: ut.radiusSm,
                        }}
                      >
                        <strong style={{ color: active ? ut.accent : ut.text }}>
                          V{row.publishedVersion}
                          {row.publishedVersion === latest && ' · ' + t('Version.Current')}
                        </strong>
                        <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {row.note}
                        </span>
                        <span style={{ fontSize: 12, color: ut.textSecondary }}>
                          {row.publishedBy} · {when(row.createdAt)}
                        </span>
                      </button>
                    ),
                  };
                })}
              />
            )}
          </div>
          {list && list.count > pageSize && (
            <Pagination
              simple
              style={{ marginTop: 8, alignSelf: 'center' }}
              current={query.page}
              total={list.count}
              pageSize={pageSize}
              showSizeChanger={false}
              onChange={(page) => setQuery({ page, locate: undefined })}
            />
          )}
        </aside>
        <section
          style={{ display: 'flex', flexDirection: 'column', gap: 10, flex: '3 1 455px', minWidth: 0, minHeight: 340 }}
        >
          {selected && (
            <VersionPreview
              key={code + ':' + selected}
              api={api}
              code={code}
              category={record?.category}
              publishedVersion={selected}
              onRestore={record && !record.archived && onRestore && selected < latest ? restore : undefined}
            />
          )}
        </section>
      </div>
    </ManagementDrawer>
  );
}

function VersionPreview({
  api,
  code,
  publishedVersion,
  category,
  onRestore,
}: {
  api: PrinterAPI;
  code: string;
  publishedVersion: number;
  category?: Category;
  onRestore?: () => void;
}) {
  const t = useT();
  const ut = useKitTheme();
  const [detail, setDetail] = useState<Detail>();
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [index, setIndex] = useState(0);
  const [printing, setPrinting] = useState(false);
  const [dialog, setDialog] = useState<'json' | 'sample'>();
  const [sample, setSample] = useState<string>();
  const [editing, setEditing] = useState('');
  const [toast, holder] = message.useMessage();
  useEffect(() => {
    let active = true;
    setError('');
    api
      .post<Detail>('versionDetail', { code, publishedVersion })
      .then((value) => {
        if (active) setDetail(value);
      })
      .catch((e) => {
        if (active) setError(errorText(e));
      });
    return () => {
      active = false;
    };
  }, [api, code, publishedVersion, attempt]);

  const design = useMemo(() => {
    if (!detail) return;
    try {
      const template = unpack(detail.template, t);
      return { panels: template.boards, data: exampleData(template) };
    } catch (e) {
      return { error: errorText(e) };
    }
  }, [detail, t]);
  const rows = useMemo(() => design?.data && parsePrintRows(sample ?? design.data, t).slice(0, 1), [design, sample, t]);

  if (error)
    return (
      <Alert
        type="error"
        message={error}
        action={<Button onClick={() => setAttempt(attempt + 1)}>{t('Retry')}</Button>}
      />
    );
  if (!detail) return <Spin />;
  const panel = design.panels?.[index];
  const rendering = { category: detail.category ?? category ?? 'LABEL', panel, data: rows };
  const readOnly = dialog === 'json';
  const title = t(readOnly ? 'Template JSON' : 'Sample data');

  function confirm() {
    if (readOnly) {
      // 历史档案按原样复制。旧格式可查阅，但不能试印、恢复或作为 V1 保存。
      if (copy(JSON.stringify(detail.template))) toast.success(t('Copied'));
      else toast.error(t('Copy failed'));
      return;
    }
    try {
      if (!parsePrintRows(editing, t).length) throw new Error(t('No sample record to preview'));
      setSample(editing);
      setDialog(undefined);
    } catch (e) {
      toast.error(errorText(e));
    }
  }

  return (
    <>
      {holder}
      <Space wrap>
        <strong>V{publishedVersion}</strong>
        <span style={{ color: ut.textSecondary }}>
          {detail.publishedBy} · {when(detail.createdAt)}
        </span>
      </Space>
      <div style={{ overflowWrap: 'anywhere', whiteSpace: 'pre-wrap', maxHeight: 88, overflow: 'auto' }}>
        {detail.note}
      </div>
      <Space wrap>
        {design.panels?.length > 1 && (
          <Select
            aria-label={t('画板')}
            value={index}
            onChange={setIndex}
            options={design.panels.map((_, value) => ({ value, label: t('画板') + ' ' + (value + 1) }))}
          />
        )}
        <Button icon={<CodeOutlined />} onClick={() => setDialog('json')}>
          {t('Template JSON')}
        </Button>
        <Button disabled={!panel} icon={<PrinterOutlined />} onClick={() => setPrinting(true)}>
          {t('Export.Trial')}
        </Button>
        {onRestore && (
          <Button type="primary" disabled={!panel} icon={<RollbackOutlined />} onClick={onRestore}>
            {t('Version.Restore')}
          </Button>
        )}
      </Space>
      <Help title={t('Version.OriginalPaper')} />
      {panel ? <LabelPreview key={index} {...rendering} sheet={0} /> : <Alert type="error" message={design.error} />}
      {printing && (
        <PrintDialog
          mode="trial"
          download={api.download}
          exportName={code + ' - V' + publishedVersion + ' - ' + t('画板') + ' ' + (index + 1)}
          {...rendering}
          onClose={() => setPrinting(false)}
          onSaveLayout={async () => undefined}
          onLoadData={() => {
            setEditing(sample ?? design.data);
            setDialog('sample');
          }}
        />
      )}
      {dialog && (
        <Modal
          open
          title={'V' + publishedVersion + ' · ' + title}
          width={740}
          onCancel={() => setDialog(undefined)}
          okText={t(readOnly ? 'Copy JSON' : 'Apply')}
          okButtonProps={{ icon: readOnly ? <CopyOutlined /> : undefined }}
          cancelText={t(readOnly ? '关闭' : 'Cancel')}
          onOk={confirm}
        >
          <Input.TextArea
            aria-label={title}
            readOnly={readOnly}
            value={readOnly ? JSON.stringify(detail.template, null, 2) : editing}
            onChange={(e) => setEditing(e.target.value)}
            spellCheck={false}
            style={{ height: 'min(54vh, 540px)', fontFamily: ut.fontMono, fontSize: 13 }}
          />
        </Modal>
      )}
    </>
  );
}
