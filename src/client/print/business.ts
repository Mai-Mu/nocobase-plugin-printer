import type { PrintGroup } from '../../common/contracts';
import { prepareSilentPrint } from '../silent/output';
import type { Translate } from './layout-derive';
import { printRuns } from './runs';
import { drawSheets, paginate } from './sheets';

export { printRuns, unwrapPrintGroup } from './runs';

export async function printBusiness(
  groups: PrintGroup[],
  t: Translate,
  beforePrint: () => Promise<void>,
  printServer = false,
) {
  if (!groups.length) throw new Error(t('Print.NoData'));
  const local = printServer ? await prepareSilentPrint(t) : undefined;
  const frame = document.createElement('iframe');
  frame.title = t('Print.Document');
  frame.tabIndex = -1;
  frame.style.cssText = 'position:fixed;top:0;left:-10000px;width:1px;height:1px;border:0';
  const controller = new AbortController();
  const cleanup = () => {
    controller.abort();
    frame.remove();
  };
  document.body.append(frame);
  let groupIndex = 0;
  try {
    for (const group of groups) {
      try {
        for (const run of printRuns(group, t)) {
          const job =
            group.category === 'DOCUMENT'
              ? await paginate(run.job, run.render, controller.signal, run.ids, t)
              : run.job;
          const { error } = await drawSheets(frame, job, run.label, run.render, {
            signal: controller.signal,
            ids: run.ids,
            onSheet: local?.append,
            t,
            groupIndex: groupIndex++,
            colors: { accent: 'Highlight', danger: 'Mark', border: 'CanvasText', shadow: 'none' },
          });
          if (error) throw new Error(error);
        }
      } catch (error) {
        throw new Error(group.name + ' · ' + error.message);
      }
    }
    if (local) {
      frame.remove();
      return await local.submit(beforePrint);
    }
    const win = frame.contentWindow;
    if (!win || typeof win.print !== 'function') throw new Error(t('Print.Unavailable'));
    // 全部纸页和资源就绪后才提交计次。继续使用这份文档，不再执行模板脚本。
    await beforePrint();
    win.addEventListener('afterprint', cleanup, { once: true });
    win.print();
  } catch (error) {
    cleanup();
    throw error;
  }
}
