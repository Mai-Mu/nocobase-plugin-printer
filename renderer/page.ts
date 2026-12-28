// 此入口只打入服务端 Chromium 独立页面，沿用试打印及业务打印的预处理、分页、拼版和检查。
import { printRuns } from '../src/client/print/runs';
import { decodeImages, drawSheets, paginate } from '../src/client/print/sheets';
import { renderLimits, type RenderJob, type RenderPage } from '../src/common/render';
import zh from '../src/locale/zh-CN.json';
import en from '../src/locale/en-US.json';
import { inspectLabel } from './inspect-label';

const colors = { accent: 'Highlight', danger: 'Mark', border: 'CanvasText', shadow: 'none' };

async function layout({ groups, output, sample, locale, inspectLabel: sources }: RenderJob) {
  const messages = locale === 'en' ? en : zh;
  const t = (key: string) => messages[key] || key;
  const signal = new AbortController().signal;
  const frame = document.createElement('iframe');
  frame.style.cssText = 'position:absolute;left:-10000px;top:0;width:1200px;height:900px;border:none';
  document.body.appendChild(frame);
  const doc = frame.contentDocument;
  const pages: RenderPage[] = [];
  let warning: string | undefined;
  let pixels = 0;
  let groupIndex = 0;
  for (const group of groups) {
    try {
      for (const run of printRuns(group, t, sample)) {
        const { width, height } = run.job.plan;
        const page: RenderPage = { width, height };
        if (Math.max(width, height) > renderLimits.sideMm) throw Error(t('Export.SizeLimit'));
        const job =
          group.category === 'DOCUMENT'
            ? await paginate(run.job, run.render, signal, run.ids, t, renderLimits.pages - pages.length)
            : run.job;
        if (pages.length + job.pages > renderLimits.pages) throw Error(t('Export.PageLimit'));
        if (output.format === 'png') {
          const w = (page.widthPx = Math.round((width * output.dpi) / 25.4));
          const h = (page.heightPx = Math.round((height * output.dpi) / 25.4));
          pixels += w * h * job.pages;
          if (
            Math.min(w, h) < 1 ||
            Math.max(w, h) > renderLimits.sidePx ||
            w * h > renderLimits.pixelsPerPage ||
            pixels > renderLimits.pixelsTotal
          ) {
            throw Error(t('Export.PixelLimit'));
          }
        }
        const notice = await drawSheets(frame, job, run.label, run.render, {
          signal,
          colors,
          t,
          ids: run.ids,
          groupIndex: groupIndex++,
        });
        if (notice.error) throw Error(notice.error);
        warning ||= notice.warning;
        for (let i = 0; i < job.pages; i++) pages.push(page);
      }
    } catch (error) {
      return { error: [group.name, error.message].filter(Boolean).join(' · ').slice(0, 500) };
    }
  }

  // 复制每种纸型的 @page 规则，将纸面移到顶层，避免打印时受 iframe 视口裁切。
  const sheets = Array.from(doc.body.children) as HTMLElement[];
  if (!pages.length || sheets.length !== pages.length) return { error: t('Export.PageMismatch') };
  document.head.replaceChildren(...Array.from(doc.head.querySelectorAll('style')));
  document.body.replaceChildren(...sheets);
  if (output.format === 'html') {
    // 仅在屏幕上分隔纸页，打印时仍使用原始毫米尺寸和零边距。
    const style = document.createElement('style');
    style.textContent = `@media screen {
      body { display: grid; justify-content: safe center; gap: 12px; padding: 12px; }
      .sheet { outline: 1px solid GrayText; }
    }`;
    document.head.append(style);
  }
  try {
    await decodeImages(document.body, t);
  } catch (error) {
    return { error: error.message };
  }
  await document.fonts.ready;
  const issues = sources && inspectLabel(sheets[0], sources);
  if (output.format === 'png') {
    // 先放大矢量图再光栅化。每页独立取整，长拼版不累计像素误差。
    const factor = output.dpi / 96;
    const width = Math.max(...pages.map((p) => p.widthPx));
    document.documentElement.style.cssText = 'margin:0;padding:0;background:white';
    document.body.style.cssText = 'position:relative;margin:0;padding:0;width:' + width + 'px';
    let top = 0;
    for (const [i, sheet] of sheets.entries()) {
      Object.assign(sheet.style, {
        position: 'absolute',
        left: '0px',
        top: top + 'px',
        transform: 'scale(' + factor + ')',
        transformOrigin: 'top left',
      });
      for (const svg of Array.from(sheet.querySelectorAll<SVGSVGElement>('.print-matrix svg'))) {
        svg.style.shapeRendering = 'crispEdges';
      }
      top += pages[i].heightPx;
    }
    document.body.style.height = top + 'px';
  }
  return { pages, warning, issues };
}

Object.assign(window, { layout });
