import type { Id, PrintGroup } from './contracts';

/** 入口接收工单 ID，打印类型、匹配规则和计次仍以序列号表为准。 */
export interface SerialConfig {
  sourceCollection: string;
  fieldName: string;
  groupField?: string;
  labelField?: string;
  labelTitle?: string;
}

export interface SerialPreview {
  /** 普通前置拆分复用逐张选择，不显示工单维度。 */
  split?: boolean;
  labelTitle?: string;
  groups: { sourceId: Id; title: string; labels: { id: Id; text: string; copies?: number }[] }[];
}

/** 同一个序列号可能按场景设置重复多张。用源 ID 与从 1 开始的张号定位，不能拿拼版纸张号代替。 */
export interface LabelChoice {
  id: Id;
  copy: number;
}

export function singleLabel(groups: PrintGroup[], choice: LabelChoice): PrintGroup | undefined {
  if (
    !choice ||
    !Number.isSafeInteger(choice.copy) ||
    choice.copy < 1 ||
    (typeof choice.id !== 'string' && !Number.isSafeInteger(choice.id))
  )
    return;
  let copy = 0;
  for (const group of groups) {
    if (group.category !== 'LABEL' || !group.ids) continue;
    for (const [i, id] of group.ids.entries()) {
      if (String(id) !== String(choice.id)) continue;
      // 同一来源的整箱和尾箱可以分到不同模板。展示和提交都按分组前确定的序号定位。
      if ((group.origins?.[i].ordinal ?? ++copy) !== choice.copy) continue;
      const { display, origins, ...rest } = group;
      return { ...rest, ids: [id], data: [group.data[i]], ...(origins && { origins: [origins[i]] }) };
    }
  }
}
