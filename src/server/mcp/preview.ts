import type { Context } from '@nocobase/actions';
import { mcpServerName, type McpIdentity } from '../../common/mcp-identity';
import { renderLimits, type RenderJob } from '../../common/render';
import { RenderFailure, type RenderQueue } from '../render-queue';
import { compileDraft } from './label';
import { previewId, toolError, toolResult } from './target';

// 一次只试排一张。小标签放大以便核对细节，大标签压低分辨率，避免把整份印刷文件送入对话。
const maxEdgePx = 1600;
const maxImageBytes = 1536 * 1024;

export async function previewLabelDraft(
  ctx: Context,
  identity: McpIdentity,
  token: string,
  input: unknown,
  queue: Pick<RenderQueue, 'enqueue'>,
) {
  let draft: ReturnType<typeof compileDraft>;
  const sources: number[] = [];
  try {
    draft = compileDraft(input, sources);
  } catch (error) {
    return toolError(error.message);
  }
  const { name, template, elementCount, warnings } = draft;
  const [{ width, height }] = template.pages;
  const side = Math.max(width, height);
  if (side > renderLimits.sideMm || elementCount > renderLimits.elements) {
    return toolError(
      `单张预览长边不能超过 ${renderLimits.sideMm} mm，拆分边线后最多 ${renderLimits.elements} 个元素。`,
    );
  }
  const dpi = Math.min(1200, Math.floor((maxEdgePx * 25.4) / side));
  if (Math.round((Math.min(width, height) * dpi) / 25.4) < 1)
    return toolError('预览短边不足一个像素，请核对实际宽高。');
  const job: RenderJob = {
    groups: [{ category: 'LABEL', name: '', code: '', template, data: [{}], layout: null }],
    sample: { copies: 1 },
    output: { format: 'png', encoding: 'binary', scope: 'label', dpi },
    locale: 'zh',
    inspectLabel: sources,
  };
  const controller = new AbortController();
  const cancel = () => controller.abort();
  ctx.res.once('close', cancel);
  try {
    const { files, pages, warning, issues } = await queue.enqueue(job, controller.signal);
    if (pages.length !== 1 || files.length !== 1 || !files[0]?.length) return toolError('预览没有生成一张完整标签。');
    if (files[0].length > maxImageBytes) return toolError('预览图片过大，请简化标签后重新预览。');
    const { widthPx, heightPx } = pages[0];
    const result = toolResult({
      identity,
      target: mcpServerName(identity),
      saved: false,
      name,
      previewId: previewId(identity, token, draft),
      widthMm: width,
      heightMm: height,
      widthPx,
      heightPx,
      dpi,
      elementCount,
      issues: issues || [],
      warnings: warning ? [...warnings, warning] : warnings,
    });
    // 图片仅作为原生 MCP 图像块返回。不要将 Base64 重复放入文本或 structuredContent。
    return {
      ...result,
      content: [...result.content, { type: 'image', mimeType: 'image/png', data: files[0].toString('base64') }],
    };
  } catch (error) {
    if (!(error instanceof RenderFailure)) throw error;
    const message = error.detail || ctx.t(error.message, { ns: '@orchisky/plugin-printer' });
    return toolError('标签预览失败，未保存草稿。' + message);
  } finally {
    ctx.res.removeListener('close', cancel);
  }
}
