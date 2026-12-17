import type { PrintGroup } from '../../common/contracts';
import { parseTemplate } from '../engine/template';
import { defaults, loadLayout, planSheet, printJob, Translate } from './layout-derive';
import { drawSheets, labelRenderer, paginate } from './sheets';

export function unwrapPrintGroup(group: PrintGroup, t: Translate) {
  const source = typeof group.template === 'string' ? group.template : JSON.stringify(group.template);
  return parseTemplate(source, t).template;
}

// 独立任务的末页不合并。多画板单据按记录依次打印整份；标签按画板各自拼版。
export function printRuns(group: PrintGroup, t: Translate) {
  const { panels } = unwrapPrintGroup(group, t);
  const documentMode = group.category === 'DOCUMENT';
  if (!group.data.length) throw new Error(t('Print.NoData'));
  const chunks = documentMode && panels.length > 1 ? group.data.map((row) => [row]) : [group.data];
  return chunks.flatMap((rows) =>
    panels.map((panel: any) => {
      const label = { width: Number(panel.width), height: Number(panel.height) };
      if (!panel.printElements.length) throw new Error(t('Print.NoContent'));
      const layout = documentMode ? defaults(label) : loadLayout(label, group.layout);
      const job = printJob(planSheet(label, layout, t), 'batch', rows, 1, t);
      return { label, job, render: labelRenderer(panel, t, { documentMode, business: true }) };
    }),
  );
}

export async function printBusiness(groups: PrintGroup[], t: Translate): Promise<void> {
  if (!groups.length) throw new Error(t('Print.NoData'));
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
          const job = group.category === 'DOCUMENT' ? await paginate(run.job, run.render, controller.signal) : run.job;
          const { error } = await drawSheets(frame, job, run.label, run.render, {
            signal: controller.signal,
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
    const win = frame.contentWindow;
    if (!win) throw new Error(t('Print.Unavailable'));
    win.addEventListener('afterprint', cleanup, { once: true });
    win.print();
  } catch (error) {
    cleanup();
    throw error;
  }
}
