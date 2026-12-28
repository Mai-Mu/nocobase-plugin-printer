import type { Paper, Translate } from '../print/layout-derive';
import { paperStyle } from '../print/sheets';
import printService, { type PrintResult } from './print-service';
import { defaultPrinter, ensurePrintHelper, type Helper } from './connection';

// server-print 3.0 采用 Engine.IO 默认 1,000,000 字节上限，并将 HTML 编码为 data: URL。
// 分别为消息信封、设备名和 URL 前缀留余量。只在已排版的纸张之间分包。
const maxPacket = 980000;
const maxUrl = 1950000;
const end = '</body></html>';

function header(paper: Paper) {
  // 图片已经内嵌。单据只包含排好版的静态页面，不传业务参数、链接、登录态或模板脚本。
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:"><style>${paperStyle(paper)}</style></head><body>`;
}

function lengths(text: string) {
  return {
    bytes: new TextEncoder().encode(JSON.stringify(text)).byteLength,
    url: encodeURIComponent(text).length,
  };
}

export type LocalJob = { printer: string; jobId?: string; firstPage: number; lastPage: number };

type Packet = {
  group: number;
  width: number;
  height: number;
  bytes: number;
  url: number;
  html: string;
  firstPage: number;
  lastPage: number;
};

export async function prepareSilentPrint(t: Translate, service: Helper = printService) {
  await ensurePrintHelper(t, service);
  const packets: Packet[] = [];
  let page = 0;
  let submitted = false;

  function append(sheet: HTMLElement, paper: Paper, group: number) {
    const width = Math.round(paper.width * 1000);
    const height = Math.round(paper.height * 1000);
    if (![width, height].every((n) => Number.isSafeInteger(n) && n > 0)) throw new Error(t('Print.InvalidSize'));
    page++;
    const html = sheet.outerHTML;
    const { bytes, url } = lengths(html);
    let packet = packets[packets.length - 1];
    if (
      !packet ||
      packet.group !== group ||
      packet.width !== width ||
      packet.height !== height ||
      packet.bytes + bytes > maxPacket ||
      packet.url + url > maxUrl
    ) {
      const start = header(paper);
      packet = { group, width, height, html: start, ...lengths(start + end), firstPage: page, lastPage: page };
      if (packet.bytes + bytes > maxPacket || packet.url + url > maxUrl) {
        throw new Error(t('Helper.LargePage', { page }));
      }
      packets.push(packet);
    }
    packet.bytes += bytes;
    packet.url += url;
    packet.html += html;
    packet.lastPage = page;
  }

  async function submit(beforePrint: () => Promise<void>): Promise<LocalJob[]> {
    if (submitted) throw new Error(t('SDK.Replayed'));
    if (!packets.length) throw new Error(t('Print.NoData'));
    submitted = true;
    // 排版可能耗时，正式落账前再次检查助手，整批锁定同一台本机打印机。
    const printer = await defaultPrinter(t, service);
    const jobs: LocalJob[] = [];
    await beforePrint();
    for (const { html, width, height, firstPage, lastPage } of packets) {
      const at = t('Helper.Pages', { printer, first: firstPage, last: lastPage, total: page, done: firstPage - 1 });
      // 任务已经落账。失败或结果不明都停在当前包，既不重放也不回退到浏览器。
      if (!service.isConnected) throw new Error(at + ' · ' + t('Helper.NotSent'));
      let result: PrintResult;
      try {
        result = await service.print(html + end, {
          printer,
          copies: 1,
          silent: true,
          pageSize: { width, height },
          landscape: width > height,
          margins: { marginType: 'none' },
        });
      } catch (error) {
        throw new Error(at + ' · ' + t('Helper.Unknown') + (error?.code ? ' (' + error.code + ')' : ''));
      }
      if (result?.success !== true) throw new Error(at + ' · ' + (result?.message || t('Helper.Unknown')));
      jobs.push({ printer, jobId: result.jobId, firstPage, lastPage });
    }
    return jobs;
  }
  return { append, submit };
}
