import type { DownloadFile } from '../../common/contracts';
import type { OutputFormat } from '../../common/render';

export type ExportSource = {
  download?: DownloadFile;
  name: string;
  values: () => Record<string, unknown>;
  formats?: OutputFormat[];
  defaultDpi?: number;
};

export function fileName(title: string, ext: 'png' | 'pdf' | 'zip') {
  const safe = Array.from(title.replace(/[\\/:*?"<>|\p{Cc}]/gu, '_').trim())
    .slice(0, 100)
    .join('');
  return (safe.replace(/[. ]+$/, '') || 'print') + '.' + ext;
}

export async function exportFile(
  { download, values, name }: ExportSource,
  format: OutputFormat,
  dpi: number,
  signal: AbortSignal,
  t: (key: string) => string,
) {
  const output = { format, encoding: 'binary', scope: 'sheet', ...(format === 'png' ? { dpi } : {}) };
  const input = { ...values(), timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, output };
  let result: Awaited<ReturnType<DownloadFile>>;
  try {
    result = await download(input, signal);
  } catch (error) {
    const blob = error?.response?.data;
    if (typeof blob?.text !== 'function') throw error;
    let message: string;
    try {
      message = JSON.parse(await blob.text())?.errors?.[0]?.message;
    } catch {
      // 代理或登录页也可能返回 HTML，不把原始响应当作提示。
    }
    throw new Error(message || t('Export.RenderFailed'));
  }
  signal.throwIfAborted();
  const type = result.data?.type?.split(';')[0];
  const ext = format === 'png' && type === 'application/zip' ? 'zip' : format;
  if (!result.data?.size || type !== { pdf: 'application/pdf', png: 'image/png', zip: 'application/zip' }[ext]) {
    throw new Error(t('Export.RenderFailed'));
  }
  const url = URL.createObjectURL(result.data);
  const link = document.createElement('a');
  link.download = fileName(name, ext);
  link.href = url;
  document.body.append(link);
  try {
    link.click();
  } finally {
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
  const warning = result.headers?.['x-printer-warning'];
  return warning && decodeURIComponent(warning);
}
