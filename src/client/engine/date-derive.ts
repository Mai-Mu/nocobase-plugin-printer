type Translate = (key: string) => string;
const noTranslation: Translate = (key) => key;
const dayMs = 86400000;

// 仅日期按本地日历构造。带时区的时刻按打印电脑当地时间拆分，避免让沙箱猜测时区。
export function dateParts(value: any) {
  if (value == null || value === '') return null;
  const calendar = typeof value === 'string' && /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  const date = calendar ? new Date(value + 'T00:00:00') : new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  const year = date.getFullYear();
  const day = date.getDate();
  const month = date.getMonth() + 1;
  const weekday = date.getDay() || 7;
  const thursday = new Date(Date.UTC(year, month - 1, day + 4 - weekday));
  const weekYear = thursday.getUTCFullYear();
  const week = Math.ceil(((thursday.getTime() - Date.UTC(weekYear, 0, 1)) / dayMs + 1) / 7);
  const dayOfYear = Math.floor((Date.UTC(year, month - 1, day) - Date.UTC(year, 0, 1)) / dayMs) + 1;
  return {
    year,
    month,
    day,
    hour: date.getHours(),
    minute: date.getMinutes(),
    second: date.getSeconds(),
    weekday,
    week,
    weekYear,
    dayOfYear,
  };
}

// 厂商扩展字符保持原有周码与年月日字母表，含 w 的格式按周四所在年份计算。
export function dateText(value: any, format?: string, t: Translate = noTranslation) {
  const parts = dateParts(value);
  if (!parts) return '';
  const pattern = format || 'yyyy-MM-dd';
  if (typeof pattern !== 'string') throw new Error(t('Unsupported date format'));
  const { day, month, hour, minute, second, weekday, week } = parts;
  const year = pattern.includes('w') ? parts.weekYear : parts.year;
  const encode = (chars: string) => (day < 10 ? String(day) : chars[day - 10]);
  const tokens = {
    yyyy: year,
    yy: String(year).slice(-2),
    y: year % 10,
    M: month,
    d: day,
    H: hour,
    m: minute,
    s: second,
    E: '日一二三四五六'[weekday % 7],
    e: weekday,
    w: week,
    q: Math.ceil(month / 3),
    N: String.fromCharCode(65 + ((((year - 2011) % 26) + 26) % 26)),
    X: month.toString(16).toUpperCase(),
    x: 'ABCDEFGHIJKL'[month - 1],
    n: 'ABCDEFGHJKLM'[month - 1],
    P: encode('ABCDEFGHIJKLMNOPQRSTUV'),
    p: encode('ABCDEFGHJKLMNPRSTVWXYZ'),
    v: encode('ABCDEFGHJKLMNPQRSTWXYZ'),
  };
  return pattern.replace(/yyyy|yy|MM|dd|HH|mm|ss|ww|[yMdHmsEewqNXxnPpv]/g, (token) =>
    token.length === 2 && token !== 'yy' ? String(tokens[token[0]]).padStart(2, '0') : String(tokens[token]),
  );
}

export const datePatterns = [
  'yyyy-MM-dd',
  'yyyy-MM-dd HH:mm:ss',
  'yyyy-MM-dd HH:mm',
  'yyyy/MM/dd',
  'yyyy年MM月dd日',
  'yyyyMMdd',
  'yyMMdd',
  'yyyyMMddHHmmss',
  'HH:mm:ss',
  'HH:mm',
  'yyyy-MM',
  'MM-dd',
  'yyyy-ww',
  'yyww',
  'yww',
  'NXP',
  'Nxv',
  'Nnp',
];
export const exampleDateScript =
  'function(value, parts) {\n  return String(parts.weekYear).slice(-2) + String(parts.week).padStart(2, "0");\n}';

export async function formatDateValue(value: any, spec: Record<string, any>, t: Translate = noTranslation) {
  if (!spec.dateScript) return dateText(value, spec.format, t);
  if (value == null || value === '') return '';
  try {
    if (typeof spec.dateScript !== 'string' || !spec.dateScript.trim()) throw new Error(t('Date.ScriptRequired'));
    const { runLabelFunction } = await import('./label-functions');
    const result = await runLabelFunction(spec.dateScript, ['value', 'parts'], [value, dateParts(value)], t);
    if (typeof result.value !== 'string' && typeof result.value !== 'number') throw new Error(t('Date.ResultRequired'));
    return String(result.value);
  } catch (error) {
    throw new Error(t('Date.Advanced') + ' · ' + (error.message || String(error)));
  }
}
