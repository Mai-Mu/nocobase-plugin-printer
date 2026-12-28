import type { APIClient } from '@nocobase/client';
import type { Id } from '../../common/contracts';
import type { LocalJob } from '../silent/output';

type SceneRequest = {
  sceneCode: string;
  recordIds: Id[];
  expectedCollection?: string;
  requestId?: string;
};

export type Receipt = {
  requestId: string;
  jobId: string;
  sceneCode: string;
  copies: number;
  batchId: Id;
  replayed: boolean;
};
type PrintResult = { status: 'cancelled' } | (Receipt & { status: 'submitted'; localJobs?: LocalJob[] });

export type Invocation = {
  input: SceneRequest & { timeZone: string };
  resolve: (receipt: PrintResult) => void;
  reject: (reason: unknown) => void;
};

export function createPrinter(client: Pick<APIClient, 'request'>, t: (key: string) => string) {
  let invoke: (call: Invocation) => void;
  let current: Invocation;
  const post = async <T>(
    action: 'scenes' | 'match' | 'prepare' | 'issue',
    data: object,
    signal?: AbortSignal,
  ): Promise<T> => {
    const reply = await client.request<{ data: T }>({
      method: 'post',
      url: 'printerScene:' + action,
      data,
      signal,
      timeout: 105000,
      skipNotify: true,
    });
    return reply.data.data;
  };
  async function print(input: SceneRequest): Promise<PrintResult> {
    if (!invoke) throw new Error(t('SDK.Unavailable'));
    if (current) throw new Error(t('SDK.Busy'));
    const copy = {
      ...input,
      recordIds: [...input.recordIds],
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    };
    try {
      return await new Promise<PrintResult>((resolve, reject) => {
        current = { input: copy, resolve, reject };
        invoke(current);
      });
    } finally {
      current = undefined;
    }
  }
  return {
    print,
    post,
    download: (data: object, signal: AbortSignal) =>
      client.request<Blob>({
        method: 'post',
        url: 'printerScene:render',
        data,
        responseType: 'blob',
        timeout: 105000,
        signal,
        skipNotify: true,
      }),
    bind(onPrint: typeof invoke) {
      invoke = onPrint;
      return () => {
        if (invoke !== onPrint) return;
        invoke = undefined;
        current?.reject(new Error(t('SDK.Unavailable')));
      };
    },
  };
}
export type Runtime = ReturnType<typeof createPrinter>;
