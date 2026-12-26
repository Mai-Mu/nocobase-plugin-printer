import React, { useEffect, useState } from 'react';
import type { PrinterAPI } from '../../common/contracts';
import { singleLabel } from '../../common/serial';
import { errorText } from '../library-derive';
import { useT } from '../locale';
import { Match, PreparedJob, PrintRequest, previewPages } from './actions-derive';
import { Preview } from './Preview';

interface Session {
  request: PrintRequest;
  matches?: Match[];
  mixed?: boolean;
  job?: PreparedJob;
  items?: ReturnType<typeof previewPages>;
  error?: string;
}

interface Props {
  scene?: Pick<import('../../common/integration').Scene, 'formats' | 'dpi' | 'count'>;
  printServer?: boolean;
  api: PrinterAPI;
  initial: Pick<Session, 'request' | 'matches'>;
  busy: boolean;
  onPrint: (request: PrintRequest, job: PreparedJob) => void;
  onClose: () => void;
}

export default function BusinessDialog({ api, initial, busy, onPrint, onClose, scene, printServer }: Props) {
  const t = useT();
  const [session, setSession] = useState<Session>(initial);
  const { request, matches, mixed, job, items, error } = session;
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    function commit(update: Partial<Session>) {
      if (!signal.aborted) setSession((current) => (current.request === request ? { ...current, ...update } : current));
    }
    async function prepare() {
      try {
        const job = await api.post<PreparedJob>('prepare', request, signal);
        if (signal.aborted) return;
        const items = previewPages(job.groups, request.previewFields, job.serial);
        if (!items.length) throw new Error(t('没有可打印的数据'));
        commit({
          job,
          items,
          ...(job.matches && { matches: job.matches }),
          ...(request.printMode === 'auto' && !request.templateCode && { mixed: job.groups.length > 1 }),
        });
      } catch (e) {
        if (signal.aborted) return;
        commit({ error: errorText(e) });
        // 首选模板缺少必填值时，仍可改用其他整批适用的模板。正常预览不额外查询候选。
        if (request.printMode === 'auto' && !request.templateCode && e?.response?.status === 400) {
          const alternatives = await api.post<Match[]>('match', request, signal).catch(() => undefined);
          if (alternatives?.length) commit({ matches: alternatives, mixed: true });
        }
      }
    }
    void prepare();
    return () => controller.abort();
  }, [api, request, t]);

  function select(code?: string) {
    // 一次更换请求、预览和快照，不允许用上一次排版结果提交新选择。
    setSession({ request: { ...request, templateCode: code || undefined }, matches, mixed });
  }

  return (
    <Preview
      items={items}
      selection={
        matches?.length
          ? {
              matches,
              mixed,
              code: request.templateCode ?? (mixed ? '' : job?.groups[0].code),
              onSelect: select,
            }
          : undefined
      }
      error={error}
      onRetry={() => select(request.templateCode)}
      count={scene?.count}
      scene={!!scene}
      printServer={printServer}
      exportSource={
        job &&
        (!scene || scene.formats.length > 0) &&
        (() => ({
          download: api.download,
          formats: scene?.formats,
          defaultDpi: scene?.dpi,
          name: job.groups.length === 1 ? job.groups[0].name : t('Export.BusinessName'),
          values: () => ({ ...request, kind: 'business', snapshot: job.snapshot }),
        }))
      }
      collectionName={job?.collectionName ?? request.collectionName}
      busy={busy}
      onClose={onClose}
      onPrint={() => job && onPrint(request, job)}
      onPrintCurrent={
        job?.serial &&
        ((selection) => {
          const group = singleLabel(job.groups, selection);
          if (group) onPrint({ ...request, selection }, { ...job, groups: [group] });
        })
      }
    />
  );
}
