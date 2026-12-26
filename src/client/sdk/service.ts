import type { APIClient } from '@nocobase/client';
import type { Printer, PrintRequest, PrintResult, RecordId, FileRequest, FileResult } from '../../../sdk/web/types';

export type Invocation = {
  input: PrintRequest;
  resolve: (receipt: PrintResult) => void;
  reject: (reason: unknown) => void;
};

export function createPrinter(client: Pick<APIClient, 'request'>, t: (key: string) => string) {
  let invoke: (call: Invocation) => void;
  let current: Invocation;
  const post = async <T>(action: string, data: object, signal?: AbortSignal): Promise<T> => {
    const reply = await client.request<{ data: T }>({
      method: 'post',
      url: 'printerSdk:' + action,
      data,
      signal,
      timeout: 105000,
      skipNotify: true,
    });
    return reply.data.data;
  };
  const request = (input: PrintRequest) => ({ timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, ...input });
  async function file(action: 'render' | 'submit', input: FileRequest, signal?: AbortSignal) {
    const body = { ...request(input), output: { ...input.output, encoding: 'base64' } };
    return post<FileResult>(action, body, signal);
  }
  async function print(input: string | PrintRequest, ids?: RecordId[]): Promise<PrintResult> {
    if (!invoke) throw new Error(t('SDK.Unavailable'));
    if (current) throw new Error(t('SDK.Busy'));
    const target: PrintRequest = typeof input === 'string' ? { sceneCode: input, recordIds: ids } : input;
    // 拷贝调用时的数据。预览中的表单更新不会改变这次已经选定的任务。
    const copy = JSON.parse(JSON.stringify(request(target)));
    try {
      return await new Promise<PrintResult>((resolve, reject) => {
        current = { input: copy, resolve, reject };
        invoke(current);
      });
    } finally {
      current = undefined;
    }
  }
  const printer: Printer = {
    get label() {
      return t('Print.Submit');
    },
    print,
    scenes: (signal) => post('scenes', {}, signal),
    match: (input, signal) => post('match', request(input), signal),
    render: (input, signal) => file('render', input, signal),
    submit: (input, signal) => file('submit', input, signal),
    status: (requestId, signal) => post('status', { requestId }, signal),
  };
  return {
    printer,
    post,
    download: (data: object, signal: AbortSignal) =>
      client.request<Blob>({
        method: 'post',
        url: 'printerSdk:render',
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
