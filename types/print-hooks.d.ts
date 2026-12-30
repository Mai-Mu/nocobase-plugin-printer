/** 业务插件只需 import type。声明直接随安装包发布，不依赖打印插件的编译选项。 */
import type { Context } from '@nocobase/actions';

type Id = string | number;

export type HookInput = 'records' | 'data';

export interface HookField {
  /** 合并到打印数据顶层的字段名。 */
  name: string;
  title: string;
  type?: 'string' | 'number' | 'integer' | 'boolean' | 'date' | 'datetime';
}

/** 仅发布声明信息，服务端函数不会发送给浏览器。 */
export interface HookDefinition {
  code: string;
  name: string;
  /** 省略时只接收按 ID 取数。 */
  inputs?: HookInput[];
  /** 两个范围都省略时通用。按表名或模型编码精确匹配。 */
  collections?: string[];
  models?: string[];
  /** 依赖的业务字段路径。模型类型填写模型路径，关联示例为 order.supplierCode。 */
  inputFields?: string[];
}

export interface BeforeDefinition extends HookDefinition {
  /** 供模板和匹配规则选择。需要复用同名原始列时也要声明 inputFields。 */
  outputFields?: HookField[];
}

type Awaitable<T> = T | Promise<T>;
export type PrintData = Record<string, any>;

export interface HookContext {
  ctx: Context;
  /** 当前打印事务。后置写主库时复用 transaction 和 context: ctx。 */
  transaction: Context['transaction'];
  input: HookInput;
  typeCode: string;
  /** 按 ID 打印时为实际取数表，直接传入数据时为 input。 */
  collectionName: string;
  sceneCode?: string;
}

export interface BeforeRecord {
  sourceId: Id;
  data: PrintData;
}

/** 同一 sourceId 可返回多次，每条变化只与原行浅合并。 */
export interface PrintPatch {
  sourceId: Id;
  data: PrintData;
}

export interface BeforePrintContext extends HookContext {
  records: BeforeRecord[];
}

export interface AfterPrintDetail {
  /** 通用明细主键，同一份标签补打时沿用。业务单据的明细 ID 请从 data 读取。 */
  detailId: Id;
  /** 归档统一存为字符串。直接传入数据时为 input-1 等临时标识。 */
  sourceId: string;
  /** 同一来源按前置返回顺序编号，从 1 开始。 */
  splitIndex: number;
  /** 当前拆分项的份号，每项分别从 1 开始。 */
  copyIndex: number;
  templateCode: string;
  publishedVersion: number;
  data: PrintData;
}

export type AfterPrintContext = HookContext & {
  batchId: Id;
  batchCode: string;
  /** 本次操作人。补打时 data 中的打印人仍为首次打印人。 */
  printedBy: string;
  /** 只含本次选中并登记的明细，补打时使用历史快照。 */
  details: AfterPrintDetail[];
} & ({ action: 'print'; reprintLogId?: undefined } | { action: 'reprint'; reprintLogId: Id });

/** 一轮处理整批。允许重复调用，仅返回变更，不写库、不发码、不产生外部副作用。 */
export interface BeforePrintHook extends BeforeDefinition {
  handler: (context: BeforePrintContext) => Awaitable<PrintPatch[]>;
}

/** 每次登记调用一次，先写通用记录，后执行业务处理。抛出异常则一并回滚。 */
export interface AfterPrintHook extends HookDefinition {
  handler: (context: AfterPrintContext) => Awaitable<void>;
}

/** 通过当前应用的插件管理器获取。返回值用于业务插件停用时注销本次注册。 */
export interface PrinterHookAPI {
  registerBeforeHook(hook: BeforePrintHook): () => void;
  registerAfterHook(hook: AfterPrintHook): () => void;
}
