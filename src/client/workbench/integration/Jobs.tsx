import React, { useEffect, useState } from 'react';
import { Alert, Table, Typography } from 'antd';
import { Tag } from '@orchisky/client-kit/client';
import type { PrinterAPI } from '../../../common/contracts';
import type { JobStatus } from '../../../common/integration';
import { errorText } from '../../library-derive';
import { useT } from '../../locale';
import { Help } from '../../Help';
import { Toolbar } from './shared';

type Job = JobStatus & { owner: string; channel: string; attempts: number; revision: number; createdAt: string };
export function Jobs({ api, revision }: { api: PrinterAPI; revision: number }) {
  const t = useT();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [data, setData] = useState<{ items: Job[]; total: number }>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const ctrl = new AbortController();
    const timer = setTimeout(
      async () => {
        setBusy(true);
        setError('');
        try {
          const result = await api.post<{ items: Job[]; total: number }>(
            'integrationJobs',
            { page, pageSize: 20, search },
            ctrl.signal,
          );
          if (!ctrl.signal.aborted) setData(result);
        } catch (e) {
          if (!ctrl.signal.aborted) setError(errorText(e));
        } finally {
          if (!ctrl.signal.aborted) setBusy(false);
        }
      },
      search ? 250 : 0,
    );
    return () => {
      ctrl.abort();
      clearTimeout(timer);
    };
  }, [api, revision, page, search]);
  return (
    <>
      <Toolbar
        value={search}
        change={(v) => {
          setSearch(v.slice(0, 120));
          setPage(1);
        }}
        placeholder={t('SDK.SearchJob')}
      />
      {error && <Alert showIcon type="error" message={error} />}
      <Table<Job>
        rowKey="jobId"
        size="small"
        loading={busy}
        dataSource={data?.items}
        scroll={{ x: 970 }}
        pagination={{
          current: page,
          pageSize: 20,
          total: data?.total,
          showSizeChanger: false,
          hideOnSinglePage: true,
          onChange: setPage,
        }}
        columns={[
          { title: t('SDK.Time'), width: 170, render: (_, r) => new Date(r.createdAt).toLocaleString() },
          {
            title: t('SDK.Caller'),
            width: 155,
            render: (_, r) => (
              <>
                {r.owner}
                <br />
                <Typography.Text type="secondary">
                  {t(r.channel === 'debug' ? 'SDK.Debug' : 'SDK.' + r.channel)} · {r.action}
                </Typography.Text>
              </>
            ),
          },
          { title: t('SDK.Scene'), width: 150, render: (_, r) => r.sceneCode + ' · r' + r.revision },
          {
            title: (
              <>
                {t('SDK.Reference')}
                <Help title={t('SDK.JobsHint')} />
              </>
            ),
            render: (_, r) => (
              <div style={{ overflowWrap: 'anywhere' }}>
                {r.requestId}
                <br />
                <Typography.Text type="secondary">{r.jobId}</Typography.Text>
              </div>
            ),
          },
          { title: t('SDK.Attempts'), dataIndex: 'attempts', width: 76 },
          {
            title: t('状态'),
            width: 110,
            render: (_, r) => (
              <Tag
                tone={r.status === 'completed' ? 'success' : r.status === 'failed' ? 'danger' : 'processing'}
                label={t('SDK.' + r.status) + (r.errorStatus ? ' · ' + r.errorStatus : '')}
              />
            ),
          },
          {
            title: t('SDK.Result'),
            width: 160,
            render: (_, r) =>
              r.result ? (
                <>
                  {r.result.copies} {t('SDK.CopiesUnit')}{' '}
                  {r.result.pageCount ? ' · ' + r.result.pageCount + ' ' + t('SDK.Pages') : ''}
                  <br />
                  {r.result.templates.map((v) => v.code + ' V' + v.publishedVersion).join(', ')}
                  {r.result.batchId && (
                    <div>
                      {t('SDK.Batch')} {r.result.batchId}
                    </div>
                  )}
                </>
              ) : (
                '—'
              ),
          },
        ]}
      />
    </>
  );
}
