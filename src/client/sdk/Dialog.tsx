import React, { useEffect, useRef, useState } from 'react';
import type { PrinterAPI } from '../../common/contracts';
import type { SceneInfo, Receipt, Match } from '../../../sdk/web/types';
import { printBusiness } from '../print';
import { ensurePrintHelper } from '../silent/connection';
import { errorText } from '../library-derive';
import { useT } from '../locale';
import { ChooseTemplate } from '../actions/Preview';
import BusinessDialog from '../actions/BusinessDialog';
import type { PreparedJob, PrintRequest } from '../actions/actions-derive';
import type { Runtime, Invocation } from './service';

function newRequestId() {
  return (
    'web-' + Array.from(crypto.getRandomValues(new Uint8Array(16)), (v) => v.toString(16).padStart(2, '0')).join('')
  );
}

type Selection = {
  scene: SceneInfo;
  request: PrintRequest;
  matches: Match[];
  api: PrinterAPI;
  issue: (request: PrintRequest, job?: PreparedJob) => Promise<void>;
};

// 和已有业务按钮共用预览、切换及分页。服务器只接受场景授权范围内的参数。
export default function Dialog({ call, runtime, close }: { call: Invocation; runtime: Runtime; close: () => void }) {
  const t = useT();
  const [job, setJob] = useState<Selection>();
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const { input } = call;
  useEffect(() => {
    const ctrl = new AbortController();
    const { signal } = ctrl;
    const fail = (error: unknown) => {
      if (signal.aborted) return;
      close();
      call.reject(Object.assign(new Error(errorText(error)), { cause: error }));
    };
    async function start() {
      const { scene, matches } = await runtime.printer.match(input, signal);
      if (signal.aborted) return;
      const manual = scene.printMode === 'manual';
      if (manual && !matches.length) throw new Error(t('SDK.NoCommon'));
      const draft: PrintRequest = {
        collectionName: scene.collectionName,
        typeCode: scene.typeCode,
        printMode: scene.printMode,
        source: scene.code,
        ids: input.recordIds || [],
        previewFields: input.recordIds ? scene.previewFields : [],
        templateCode: input.templateCode ?? (manual && scene.preview ? matches[0]?.code : undefined),
      };
      const { requestId, ...base } = input;
      // 类型/模板简写只用于首次定位。后续选择不能跳到另一条恰好版本号相同的场景。
      const values = (choice: PrintRequest) => ({
        ...base,
        sceneCode: scene.code,
        revision: scene.revision,
        templateCode: choice.templateCode,
        ...(choice.selection && { selection: choice.selection }),
      });
      const api: PrinterAPI = {
        post: async <T,>(action: string, choice: PrintRequest, abort?: AbortSignal) => {
          if (action === 'match') return matches as T;
          return runtime.post<T>('prepare', values(choice), abort);
        },
        download: (choice: any, abort) =>
          runtime.download(
            {
              ...values(choice),
              snapshot: choice.snapshot,
              output: { ...choice.output, scope: scene.scope },
            },
            abort,
          ),
      };

      async function issue(choice: PrintRequest, prepared?: PreparedJob) {
        if (lock.current || signal.aborted) return;
        lock.current = true;
        setBusy(true);
        let receipt: Receipt;
        const id = requestId ?? newRequestId();
        try {
          if (!prepared && scene.printServer === true) await ensurePrintHelper(t);
          signal.throwIfAborted();
          const batch = prepared ?? (await api.post<PreparedJob>('prepare', choice, signal));
          signal.throwIfAborted();
          const localJobs = await printBusiness(
            batch.groups,
            t,
            async () => {
              signal.throwIfAborted();
              receipt = await runtime.post<Receipt>(
                'issue',
                { ...values(choice), snapshot: batch.snapshot, requestId: id },
                signal,
              );
              // 重放只取原平台回执，不能再次调起浏览器或向助手下发。
              if (receipt.replayed) throw new Error(t('SDK.Replayed'));
            },
            scene.printServer === true,
          );
          if (!signal.aborted) {
            close();
            call.resolve({ ...receipt, status: 'submitted', ...(localJobs && { localJobs }) });
          }
        } catch (error) {
          if (signal.aborted) return;
          const text =
            (receipt && !receipt.replayed
              ? t(scene.printServer ? 'Helper.Recorded' : '已生成打印记录，请从记录中补打') + ' · '
              : '') + errorText(error);
          close();
          call.reject(Object.assign(new Error(text), { requestId: id, receipt, cause: error }));
        }
      }
      if (scene.preview || (manual && !input.templateCode))
        setJob({ scene: { ...scene, count: scene.count && !!input.recordIds }, request: draft, matches, api, issue });
      else await issue(draft);
    }
    void start().catch(fail);
    return () => ctrl.abort();
  }, [call, runtime, t, input, close]);

  if (!job) return null;
  function cancel() {
    if (lock.current) return;
    close();
    call.resolve({ status: 'cancelled' });
  }
  return job.scene.preview ? (
    <BusinessDialog
      api={job.api}
      scene={job.scene}
      printServer={job.scene.printServer === true}
      initial={job}
      busy={busy}
      onClose={cancel}
      onPrint={job.issue}
    />
  ) : (
    <ChooseTemplate
      matches={job.matches}
      busy={busy}
      onClose={cancel}
      onSelect={(code) => job.issue({ ...job.request, templateCode: code })}
    />
  );
}
