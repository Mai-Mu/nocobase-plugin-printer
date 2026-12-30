import type { PrintType } from './contracts';
import type { BeforeDefinition, HookDefinition, HookInput } from '../../types/print-hooks';

export interface HookCatalog {
  before: BeforeDefinition[];
  after: HookDefinition[];
}

export type HookSource = Pick<PrintType, 'mode' | 'sourceName'>;

/** 保存执行时的绑定，不把函数或当前打印类型表作为补打的依赖。 */
export interface HookBinding extends HookSource {
  typeCode: string;
  beforeHook?: string;
  afterHook?: string;
  input: HookInput;
  sceneCode?: string;
}

export function supportsType(hook: HookDefinition, type: HookSource) {
  if (!hook.collections && !hook.models) return true;
  return (type.mode === 'DATABASE' ? hook.collections : hook.models)?.includes(type.sourceName) === true;
}

/** 同一来源按前置返回顺序编号。ordinal 为该来源所有份的连续张号，不受模板分组影响。 */
export interface LabelOrigin {
  splitIndex: number;
  copyIndex: number;
  ordinal: number;
}
