import type { Kind } from './designer-derive';

export const matrixTypes = { qrcode: 'QR Code', datamatrix: 'Data Matrix' };

// 和纸面排版器的缺省值对应。空字符串选项代表省略该属性。
const defaults = {
  fit: 'fill',
  tableHeaderRepeat: 'page',
  hideTitle: 'false',
  fixed: 'false',
  dataType: '',
  fontWeight: 'normal',
  fontStyle: 'normal',
  textDecoration: 'none',
  textAlign: 'left',
  textContentVerticalAlign: 'top',
  textContentWrap: '',
  borderLeft: 'false',
  borderRight: 'false',
  borderTop: 'false',
  borderBottom: 'false',
  borderStyle: 'solid',
  textType: 'text',
  barcodeMode: 'CODE128',
  barTextMode: 'text',
  barAutoWidth: 'false',
  qrcodeType: 'qrcode',
  qrCodeLevel: '0',
  pageBreak: 'false',
  showInPage: 'all',
  unShowInPage: '',
  axis: '',
  upperCase: '',
};
export type ChoiceKey = keyof typeof defaults;

export function defaultChoice(key: ChoiceKey, kind: Kind) {
  if (['borderLeft', 'borderRight', 'borderTop', 'borderBottom'].includes(key)) {
    if (kind === 'rect' || kind === 'oval') return 'true';
    if ((key === 'borderLeft' && kind === 'vline') || (key === 'borderTop' && kind === 'hline')) return 'true';
  }
  return defaults[key];
}

export function choicePatch(key: ChoiceKey, value?: string, dataType?: string) {
  if (key === 'dataType' && value !== dataType) {
    // 日期格式、布尔映射和拼接 JSON 共用 format，切换时不能把前一种规则交给另一种解释。
    return {
      dataType: value || undefined,
      format: value === 'number' ? 2 : undefined,
      boolean: undefined,
      dateScript: undefined,
    };
  }
  if (!value) return { [key]: undefined };
  if (key === 'qrCodeLevel') return { [key]: Number(value) };
  if (value === 'true' || value === 'false') return { [key]: value === 'true' };
  return { [key]: value };
}
