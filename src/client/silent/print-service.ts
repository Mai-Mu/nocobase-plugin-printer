/* eslint-disable @typescript-eslint/no-explicit-any */
// 对齐 server-print release/3.0 与 plugin-mom-print release/3.0.0 的 PrintHelper SDK（协议 v2）。
// 宿主只负责启动和提示。保持请求、事件、超时和页面单例约定，两个插件可按任意顺序加载。
import { io, type Socket } from 'socket.io-client';
import { message } from 'antd';

const SDK_PROTOCOL_VERSION = 2;
const RESPONSE_EVENTS = ['printResult', 'printers', 'rawPrinters', 'status', 'printerStatus', 'printerPapers'] as const;

interface PendingRequest {
  socket: Socket;
  responseEvent: string;
  finish: (data?: any, error?: Error) => void;
}

function requestError(code: string, message: string): Error & { code: string } {
  return Object.assign(new Error(message), { code });
}

// 非 HTTPS 页面也能生成请求号。
function createRequestId(): string {
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}

export interface PrintResult {
  success: boolean;
  message?: string;
  jobId?: string;
  [key: string]: any;
}

export interface PrintOptions {
  printer?: string;
  copies?: number;
  pageSize?: string | { width: number; height: number };
  landscape?: boolean;
  silent?: boolean;
  margins?: {
    marginType?: 'default' | 'none' | 'printableArea' | 'custom';
    top?: number;
    bottom?: number;
    left?: number;
    right?: number;
  };
}

export interface PrinterStatus {
  exists: boolean;
  status?: string;
  isDefault?: boolean;
  message?: string;
  defaultPrinter?: string;
  [key: string]: any;
}

// 避免与同时安装的 MOM 插件重复声明带私有字段的 Window 类型。
type HelperWindow = { PrintService?: typeof PrintService; printService?: PrintService };
let connectedText = '打印服务已连接';

export class PrintService {
  readonly protocolVersion = SDK_PROTOCOL_VERSION;
  private pendingRequests = new Map<string, PendingRequest>();
  private url: string;
  private socket: Socket | null;
  isConnected: boolean;
  private connectPromise: Promise<void> | null;
  private resolveConnection: (() => void) | null = null;
  private rejectConnection: ((error: Error) => void) | null = null;
  private removeManagerListeners: (() => void) | null = null;
  init(): this {
    return this;
  }

  constructor(url = 'http://localhost:18765') {
    this.url = url;
    this.socket = null;
    this.isConnected = false;
    this.connectPromise = null;
  }

  // 配置服务地址（如果在不同环境地址不同）
  setConfig(url: string) {
    if (url === this.url) return;
    this.disconnect();
    this.url = url;
  }

  /**
   * 建立连接（幂等操作，可重复调用）
   * @param {boolean} forceRetry 是否强制重试（即使之前失败过）
   */
  connect(forceRetry = false): Promise<void> {
    if (forceRetry) this.disconnect();
    if (this.socket?.connected) return Promise.resolve();
    if (this.connectPromise) return this.connectPromise;

    const pending = new Promise<void>((resolve, reject) => {
      this.resolveConnection = resolve;
      this.rejectConnection = reject;
    });
    this.connectPromise = pending;
    // 允许后台调用不等待；显式 await 仍收到原 Promise 的失败。
    void pending.catch(() => {});

    try {
      this.openSocket();
    } catch (error) {
      // 某些浏览器策略在创建连接时同步抛错。独立结束本次等待，不影响宿主加载。
      this.settleConnection(error);
      this.disconnect();
    }
    return pending;
  }

  private openSocket() {
    if (!this.socket) {
      const metadata = {
        title: typeof document !== 'undefined' ? document.title : '',
        url: typeof location !== 'undefined' ? location.origin : '',
        userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : '',
      };
      const socket = io(this.url, {
        transports: ['websocket'],
        query: { clientInfo: JSON.stringify(metadata) },
        reconnection: true,
        reconnectionAttempts: 5,
        reconnectionDelay: 1000,
        reconnectionDelayMax: 5000,
        timeout: 2000,
        autoConnect: false,
      });
      this.socket = socket;
      for (const event of RESPONSE_EVENTS) {
        socket.on(event, (response: { requestId?: string; data?: any; error?: { code: string; message: string } }) => {
          if (!response || typeof response.requestId !== 'string') return;
          const pending = this.pendingRequests.get(response.requestId);
          if (!pending || pending.socket !== socket || pending.responseEvent !== event) return;
          pending.finish(
            response.data,
            response.error ? requestError(response.error.code, response.error.message) : undefined,
          );
        });
      }
      socket.on('connect', () => {
        this.isConnected = true;
        this.settleConnection();
        message.success(connectedText);
      });
      socket.on('connect_error', (error: Error) => {
        this.isConnected = false;
        if (!socket.active) this.settleConnection(error);
      });
      socket.on('disconnect', (reason: Socket.DisconnectReason) => {
        this.isConnected = false;
        this.cancelRequests(socket);
        // 服务端主动断开需再次 connect；网络故障由 Manager 自动重连。
        if (!socket.active) this.settleConnection(new Error(reason));
      });
      // 重连事件属于 Manager，不属于 Socket。
      const onReconnectFailed = () => {
        this.isConnected = false;
        this.settleConnection(new Error('Print service reconnection failed'));
      };
      socket.io.on('reconnect_failed', onReconnectFailed);
      this.removeManagerListeners = () => socket.io.off('reconnect_failed', onReconnectFailed);
    }
    // Socket.connect 会尊重 Manager 的自动重连退避，耗尽后也能重新启动。
    this.socket.connect();
  }

  private settleConnection(error?: Error) {
    const resolve = this.resolveConnection;
    const reject = this.rejectConnection;
    this.connectPromise = null;
    this.resolveConnection = null;
    this.rejectConnection = null;
    if (error) reject?.(error);
    else resolve?.();
  }

  private async request<T>(event: string, data: any, timeout: number): Promise<T> {
    const socket = this.socket;
    if (!socket?.connected) {
      return Promise.reject(requestError('SERVICE_DISCONNECTED', '打印服务未连接，请求未发送'));
    }
    const requestId = createRequestId();
    const responseEvent = event === 'print' ? 'printResult' : event;
    return new Promise<T>((resolve, reject) => {
      const finish = (result?: T, error?: Error) => {
        if (!this.pendingRequests.has(requestId)) return;
        clearTimeout(timer);
        this.pendingRequests.delete(requestId);
        if (error) reject(error);
        else resolve(result as T);
      };
      const timer = setTimeout(
        () =>
          finish(
            undefined,
            requestError(
              'REQUEST_TIMEOUT',
              event === 'print' ? '打印结果未知，请核实后再重试（等待响应超时）' : 'Request timeout',
            ),
          ),
        timeout,
      );
      this.pendingRequests.set(requestId, { socket, responseEvent, finish });
      try {
        socket.emit(event, { requestId, data });
        // 心跳刚过期时 emit 可能仍然入队。移除这条消息，避免恢复连接时重放。
        const buffered = socket.sendBuffer.findIndex((packet) => packet.data?.[1]?.requestId === requestId);
        if (buffered !== -1) {
          socket.sendBuffer.splice(buffered, 1);
          finish(undefined, requestError('SERVICE_DISCONNECTED', '打印服务未连接，请求未发送'));
        }
      } catch (error) {
        finish(
          undefined,
          requestError(
            'REQUEST_SEND_FAILED',
            event === 'print' ? '打印结果未知，请核实后再重试（发送异常）' : String(error),
          ),
        );
      }
    });
  }

  private cancelRequests(socket: Socket) {
    for (const pending of this.pendingRequests.values()) {
      if (pending.socket !== socket) continue;
      pending.finish(
        undefined,
        requestError(
          'SERVICE_DISCONNECTED',
          pending.responseEvent === 'printResult'
            ? '打印结果未知，请核实后再重试（连接已断开）'
            : 'Service disconnected',
        ),
      );
    }
  }

  /**
   * 核心方法：打印 HTML
   */
  async print(html: string, options: PrintOptions = {}): Promise<PrintResult> {
    const { printer: printerName = '', copies = 1, pageSize, margins, landscape, silent = true } = options;

    // 连接成功后才发送打印任务。
    try {
      await this.ensureConnected(5000); // 等待5秒连接
    } catch (e) {
      // 连接失败，提示用户检查服务
      return {
        success: false,
        message: '连接打印服务失败，请检查 PrintHelper 是否已启动',
      };
    }

    if (!this.socket) {
      return {
        success: false,
        message: 'Socket instance missing',
      };
    }

    return this.request<PrintResult>(
      'print',
      {
        html,
        printer: printerName,
        copies,
        pageSize,
        margins,
        landscape,
        silent,
      },
      60000,
    );
  }

  /**
   * 获取打印机列表
   */
  async getPrinters(): Promise<any[]> {
    try {
      await this.ensureConnected(2000); // 列表获取等待时间短一点
    } catch {
      return [];
    }

    if (!this.socket) return [];

    return this.request<any[]>('printers', null, 2000).catch(() => []);
  }

  /**
   * 获取原始打印机列表 (包含 Electron 完整信息)
   */
  async getPrintersAsync(): Promise<any[]> {
    try {
      await this.ensureConnected(2000);
    } catch {
      return [];
    }

    if (!this.socket) return [];

    return this.request<any[]>('rawPrinters', null, 2000).catch(() => []);
  }

  /**
   * 获取服务状态
   * @returns {Promise<Object>}
   */
  async getStatus(): Promise<PrinterStatus | null> {
    try {
      await this.ensureConnected(2000);
    } catch (e) {
      return null;
    }

    if (!this.socket) return null;

    return this.request<PrinterStatus>('status', null, 3000).catch(() => null);
  }

  /**
   * 获取指定打印机的详细状态（如：Ready, Offline, Error）
   * @param {string} [printerName] 打印机名称（若不传，自动查询默认打印机）
   * @returns {Promise<Object>} { exists: boolean, status: string, isDefault: boolean }
   */
  async getPrinterStatus(printerName?: string): Promise<PrinterStatus> {
    try {
      await this.ensureConnected(2000);
    } catch (e) {
      return { exists: false, message: 'Service not connected' };
    }

    // 如果没有参数，先查询默认打印机
    if (!printerName) {
      const status = await this.getStatus();
      if (status && status.defaultPrinter) {
        printerName = status.defaultPrinter;
      } else {
        return { exists: false, message: 'No default printer found' };
      }
    }

    if (!this.socket) return { exists: false, message: 'Socket not initialized' };

    return this.request<PrinterStatus>('printerStatus', { printerName }, 3000).catch((error: Error) => ({
      exists: false,
      message: error.message,
    }));
  }

  /**
   * 获取打印机支持的纸张列表
   * @param {string} printerName 打印机名称
   */
  async getPrinterPapers(printerName: string): Promise<string[]> {
    try {
      await this.ensureConnected(2000);
    } catch {
      return [];
    }

    if (!this.socket) return [];

    return this.request<string[]>('printerPapers', { printerName }, 5000).catch(() => []);
  }
  /** 等待连接，默认 5 秒；等待超时不打断其他调用共享的后台连接。 */
  ensureConnected(timeout = 5000): Promise<void> {
    if (!Number.isFinite(timeout) || timeout <= 0) {
      return Promise.reject(new Error('Invalid connection timeout'));
    }
    const pending = this.connect();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Connection wait timeout')), timeout);
      pending
        .then(() => {
          clearTimeout(timer);
          resolve();
        })
        .catch((error) => {
          clearTimeout(timer);
          reject(error);
        });
    });
  }

  /**
   * 断开连接
   */
  disconnect() {
    this.removeManagerListeners?.();
    this.removeManagerListeners = null;
    if (this.socket) {
      this.cancelRequests(this.socket);
      this.socket.removeAllListeners();
      this.socket.disconnect();
      this.socket = null;
    }
    this.isConnected = false;
    this.settleConnection(new Error('Print service connection cancelled'));
  }
}

// 同协议版本复用单例；升级时先断开旧实例，避免继续运行旧请求逻辑。
const host = typeof window !== 'undefined' ? (window as unknown as HelperWindow) : undefined;
const existing = host?.printService;
const compatible =
  existing &&
  existing.protocolVersion === SDK_PROTOCOL_VERSION &&
  typeof existing.ensureConnected === 'function' &&
  typeof existing.init === 'function' &&
  typeof existing.connect === 'function' &&
  typeof existing.print === 'function' &&
  typeof existing.getStatus === 'function';
if (existing && !compatible) existing.disconnect?.();
const printService = compatible ? existing : new PrintService();

// 1. 默认导出单例 (ES Module)
export { printService };
export default printService;

// 2. 挂载到 window，供业务脚本复用。
if (host) {
  if (!compatible || !host.PrintService) host.PrintService = PrintService;
  host.printService = printService;
}

export function registerPrintHelper(t: (key: string) => string) {
  if (!host) return;
  connectedText = t('Helper.Connected');
  // 不等待连接。没有安装助手时，后台重连失败也不干扰浏览器、预览和导出。
  // 另一插件先注册的共享实例也可能同步抛出连接错误。
  void Promise.resolve()
    .then(() => printService.init().connect())
    .catch(() => undefined);
}
