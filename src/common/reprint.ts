import type { PrintGroup, RecordDetail } from './contracts';

// 排版和补打归档均按所选明细顺序分组，多条同模板的标签可共用一张底纸。
export function reprintGroups(details: RecordDetail[]) {
  const groups = new Map<string, PrintGroup>();
  for (const { sourceId, code, name, category, template, layout, data, publishedVersion } of details) {
    if (!groups.has(code))
      groups.set(code, { code, name, category, template, layout, publishedVersion, data: [], ids: [] });
    groups.get(code).data.push(data);
    groups.get(code).ids.push(sourceId);
  }
  return [...groups.values()];
}
