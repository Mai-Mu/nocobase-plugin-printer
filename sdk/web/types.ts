/** 可与 index.tsx 一起复制到二开插件。这里只定义公开契约，不需要引入设计器。 */
export type RecordId = string | number;
export type Row = Record<string, unknown>;
export type Source = { recordIds: RecordId[]; data?: never } | { data: Row | Row[]; recordIds?: never };
export type Selector =
  | { sceneCode: string; typeCode?: never; templateCode?: string }
  | { typeCode: string; sceneCode?: never; templateCode?: string }
  | { templateCode: string; sceneCode?: never; typeCode?: never };
export type Target = Selector & Source & { revision?: number; timeZone?: string };
export type PrintRequest = Target & { requestId?: string; expectedCollection?: string };
export type FileOptions = { format?: 'png' | 'pdf'; dpi?: 203 | 300 | 600; scope?: 'label' | 'sheet' };
export type FileRequest = PrintRequest & { output?: FileOptions; selection?: { id: RecordId; copy: number } };
export type SceneInfo = {
  code: string;
  name: string;
  typeCode: string;
  collectionName: string;
  preview: boolean;
  /** Web 正式打印走本机 PrintHelper。缺省沿用浏览器。 */
  printServer?: boolean;
  input: 'records' | 'data' | 'both';
  printMode: 'manual' | 'auto' | 'fixed';
  formats: ('png' | 'pdf')[];
  dpi: 203 | 300 | 600;
  scope: 'label' | 'sheet';
  revision: number;
  count: boolean;
  previewFields: string[];
};
export type Match = { code: string; name: string; count: number; total: number; publishedVersion?: number };
export type SerialPreview = {
  labelTitle?: string;
  groups: { sourceId: RecordId; title: string; labels: { id: RecordId; text: string; copies: number }[] }[];
};
export type Matches = { scene: SceneInfo; matches: Match[]; serial?: SerialPreview };
export type Receipt = {
  requestId: string;
  jobId: string;
  sceneCode: string;
  copies: number;
  batchId?: RecordId;
  replayed: boolean;
};
/** PrintHelper 回执。页号从 1 开始，jobId 来自助手，区别于平台任务号。 */
export type LocalJob = { printer: string; jobId?: string; firstPage: number; lastPage: number };
export type PrintResult = { status: 'cancelled' } | (Receipt & { status: 'submitted'; localJobs?: LocalJob[] });
export type Version = { code: string; publishedVersion?: number };
export type FileResult = Receipt & {
  format: 'png' | 'pdf';
  mimeType: string;
  pageCount: number;
  templates: Version[];
  pages: { width: number; height: number; widthPx?: number; heightPx?: number }[];
  files: { name: string; base64: string }[];
  warning?: string;
  dpi?: number;
  scope: 'label' | 'sheet';
};
export type JobStatus = Pick<Receipt, 'requestId' | 'jobId' | 'sceneCode'> & {
  status: 'processing' | 'completed' | 'failed';
  action: 'render' | 'submit' | 'issue';
  attempts: number;
  errorStatus?: number;
  result?: { batchId?: RecordId; copies: number; pageCount?: number; templates: Version[] };
};
export interface Printer {
  /** 由当前应用的界面语言决定。 */
  readonly label: string;
  /** 默认遵循场景的预览、模板选择、张数和计次规则。 */
  print(sceneCode: string, ids: RecordId[]): Promise<PrintResult>;
  print(request: PrintRequest): Promise<PrintResult>;
  scenes(signal?: AbortSignal): Promise<SceneInfo[]>;
  match(request: Target, signal?: AbortSignal): Promise<Matches>;
  /** 只获取文件，不产生正式打印记录。 */
  render(request: FileRequest, signal?: AbortSignal): Promise<FileResult>;
  /** 由页面自行处理图片或 PDF 的正式提交。请求号应随业务操作持久保存。 */
  submit(request: FileRequest & { requestId: string }, signal?: AbortSignal): Promise<FileResult>;
  status(requestId: string, signal?: AbortSignal): Promise<JobStatus>;
}
