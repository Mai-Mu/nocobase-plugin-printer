import { dateText } from './date-derive';
import { readFormatParts } from '../../common/resolve';

// 绑定标题时自动追加一个全角冒号。只归一化渲染副本，保留模板和函数收到的原始标题。
export function boundTextTitle(title: string) {
  return title.trimEnd().replace(/[:：]+$/, '');
}

export function designText(options: Record<string, any>, title: string, field?: string) {
  let parts: Record<string, any>[];
  try {
    parts = readFormatParts(options);
  } catch {
    // 手写拼接 JSON 尚未完成时仍允许继续编辑，正式试印时再报告错误。
    return title;
  }
  if (!field && !parts.length) return title;
  const caption = options.hideTitle ? '' : boundTextTitle(title);
  const value = parts.length
    ? parts
        .map((part) =>
          part.type === 'string' ? (part.value ?? '') : '{' + (part.field ?? part.var ?? part.system ?? '') + '}',
        )
        .join('')
    : options.dataType === 'datetime' && !options.dateScript && (!options.format || typeof options.format === 'string')
      ? dateText(options.testData, options.format)
      : (options.testData ?? '');
  return (caption ? caption + '：' : '') + value;
}
