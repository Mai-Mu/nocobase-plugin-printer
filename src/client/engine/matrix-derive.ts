import { datamatrix, drawingSVG } from 'bwip-js';

export type MatrixGraphic = { value: string; viewBox: string; path: string };

// 只在选择 Data Matrix 时加载编码器。保留 1 个码元的静区，按 SVG 坐标缩放到任意纸张尺寸。
export function encodeMatrix(value: string, t: (key: string) => string, quietZone = 1): MatrixGraphic {
  if (!value.trim()) throw new Error(t('Print.MissingCode'));
  try {
    const svg = datamatrix(
      { bcid: 'datamatrix', text: value, scale: 1, paddingwidth: 2 * quietZone, paddingheight: 2 * quietZone },
      drawingSVG(),
    );
    // 只提取几何信息。码值不进入 HTML，设计器和打印使用完全相同的轮廓。
    const root = new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement;
    const viewBox = root.getAttribute('viewBox');
    const path = root.querySelector('path')?.getAttribute('d');
    if (viewBox && path) return { value, viewBox, path };
  } catch {
    // 编码器会在超出符号容量时抛错，交给外层补充画板、元素或明细行号。
  }
  throw new Error(t('Print.InvalidDataMatrix'));
}
