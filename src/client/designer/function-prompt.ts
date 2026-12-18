import { activeParts } from './bindings-derive';
import { Item, kindOf, names } from './designer-derive';

type Hook = 'formatter' | 'styler';

export function signature(item: Item, hook: Hook) {
  if (hook === 'styler') return 'function(value,options,target,templateData){}';
  return ['image', 'html'].includes(kindOf(item))
    ? 'function(value,options,templateData){}'
    : 'function(title,value,options,templateData,target){}';
}

// 提示词只带字段结构，避免把样例、函数源码和业务记录复制给外部工具。
export function functionPrompt(item: Item, hook: Hook, t: (key: string) => string) {
  const kind = kindOf(item);
  const parts = activeParts(item.options);
  const paths = parts
    ? parts.filter((p) => p.type === 'field').map((p) => p.field)
    : [item.options.field ?? item.printElementType?.field];
  const title = t(hook === 'formatter' ? '格式化函数' : '样式函数');
  const result =
    hook === 'styler'
      ? t('Prompt.style')
      : kind === 'table' || kind === 'emptyTable'
        ? t('Prompt.table')
        : kind === 'image'
          ? t('Prompt.image')
          : t('Prompt.text');
  return [
    t('Prompt.request') + ' ' + title + ' (' + hook + ')',
    t(names[kind]) + ' · ' + (parts ? t('多字段拼接') : t('字段名')) + ' ' + JSON.stringify(paths.filter(Boolean)),
    signature(item, hook),
    t('Prompt.arguments'),
    parts && t('Prompt.sequence'),
    result,
    t('Prompt.runtime'),
    t('Prompt.requirement'),
  ]
    .filter(Boolean)
    .join('\n');
}
