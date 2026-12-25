import type { PrintGroup } from '../../common/contracts';
import { parseTemplate } from '../engine/template';
import { defaults, loadLayout, planSheet, printJob, Translate } from './layout-derive';
import { businessRenderers, drawSheets, labelRenderer, paginate } from './sheets';

export function unwrapPrintGroup(group: PrintGroup, t: Translate) {
  const source = typeof group.template === 'string' ? group.template : JSON.stringify(group.template);
  return parseTemplate(source, t).template;
}

// 独立任务的末页不合并。多画板单据按记录依次打印整份；标签按画板各自拼版。
export function printRuns(group: PrintGroup, t: Translate, sample?: { copies: number }) {
  const { panels } = unwrapPrintGroup(group, t);
  const documentMode = group.category === 'DOCUMENT';
  if (!group.data.length) throw new Error(t('Print.NoData'));
  const chunks = documentMode && panels.length > 1 ? group.data.map((row) => [row]) : [group.data];
  // 设计器按当前画板和样例数据试印，可以使用组件的测试值。正式模板不能回退到测试值。
  const renderers = sample
    ? panels.map((panel: any) => labelRenderer(panel, t, { documentMode }))
    : businessRenderers(panels, t, documentMode);
  return chunks.flatMap((rows, index) =>
    panels.map((panel: any, panelIndex: number) => {
      const label = { width: Number(panel.width), height: Number(panel.height) };
      if (!panel.printElements.length) throw new Error(t('Print.NoContent'));
      const layout = documentMode ? defaults(label) : loadLayout(label, group.layout);
      const job = printJob(planSheet(label, layout, t), 'batch', rows, sample?.copies ?? 1, t);
      return {
        label,
        job,
        ids: chunks.length === 1 ? group.ids : group.ids?.slice(index, index + 1),
        render: renderers[panelIndex],
      };
    }),
  );
}

export async function printBusiness(
  groups: PrintGroup[],
  t: Translate,
  beforePrint: () => Promise<void>,
): Promise<void> {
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
          const job =
            group.category === 'DOCUMENT'
              ? await paginate(run.job, run.render, controller.signal, run.ids, t)
              : run.job;
          const { error } = await drawSheets(frame, job, run.label, run.render, {
            signal: controller.signal,
            ids: run.ids,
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
