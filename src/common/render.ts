import type { PrintGroup } from './contracts';

export const exportDpis = [203, 300, 600] as const;
export const outputFormats = ['png', 'pdf', 'html'] as const;
export type OutputFormat = (typeof outputFormats)[number];
export const fileTypes = {
  pdf: 'application/pdf',
  png: 'image/png',
  html: 'text/html',
  zip: 'application/zip',
} as const;
export const htmlPolicy =
  "default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'";
export interface RenderOutput {
  format: OutputFormat;
  encoding: 'binary' | 'base64';
  dpi?: (typeof exportDpis)[number];
  scope: 'sheet' | 'label';
}

// 只在服务端完成取数、鉴权、快照核对之后构造。浏览器进程不接收凭证、查询条件或页面标识。
export interface RenderJob {
  groups: PrintGroup[];
  // 外部导出仍由 readOutput 校验固定档位。只读试排按纸张长边限制像素。
  output: RenderOutput | { format: 'png'; encoding: 'binary'; scope: 'label'; dpi: number };
  sample?: { copies: number };
  inspectLabel?: number[];
  locale: 'zh' | 'en';
  timeZone?: string;
}

export type LabelIssue =
  | { kind: 'wrap'; element: number; lines: number; unwrappedWidthMm: number }
  | { kind: 'overflow'; element: number; minWidthMm: number; minHeightMm: number }
  | { kind: 'overlap'; element: number; other: number };

export interface RenderPage {
  width: number;
  height: number;
  widthPx?: number;
  heightPx?: number;
}

export interface RenderResult {
  pages: RenderPage[];
  files: Buffer[];
  warning?: string;
  issues?: LabelIssue[];
}

// 5 列 × 1000 张为 200 页。像素总额和单页上限分别限制长单据和大纸型的峰值。
export const renderLimits = {
  records: 1000,
  pages: 1000,
  panels: 32,
  elements: 500,
  sideMm: 1500,
  sidePx: 12000,
  pixelsPerPage: 36000000,
  pixelsTotal: 160000000,
  inputBytes: 12 * 1024 * 1024,
  outputBytes: 32 * 1024 * 1024,
  timeoutMs: 90000,
  idleMs: 30000,
  queue: 6,
};
