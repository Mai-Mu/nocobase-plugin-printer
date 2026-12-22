import { configurePrintPanel } from './table-pages';
import { runtime } from './runtime.generated';

type Engine = Window & {
  createLabel: (template: unknown, data: unknown, configure: (panel: any) => void) => HTMLElement[];
};
let frame: HTMLIFrameElement;
let cleanup: ReturnType<typeof setTimeout>;

// 设计器和操作面板均为 React 组件。这里的离屏文档只负责隔离第三方排版引擎。
// 脚本仅来自构建时锁定的依赖，模板数据经 preparePreview 处理后作为参数传递。
function renderer() {
  if (!frame?.isConnected) {
    frame = document.createElement('iframe');
    frame.setAttribute('aria-hidden', 'true');
    frame.tabIndex = -1;
    frame.style.cssText = 'position:fixed;left:-10000px;top:0;width:1200px;height:900px;visibility:hidden;border:0;';
    document.body.appendChild(frame);
    const doc = frame.contentDocument;
    const script = doc.createElement('script');
    script.textContent = runtime;
    doc.head.appendChild(script);
  }
  return frame.contentWindow as Engine;
}

export async function renderLabel(
  template: any,
  data: unknown,
  t: (key: string) => string = (key) => key,
): Promise<HTMLElement[]> {
  clearTimeout(cleanup);
  try {
    const nodes = renderer().createLabel(template, data, (panel) =>
      configurePrintPanel(panel, template.panels[0].printElements, t),
    );
    if (!nodes?.length) throw new Error('HiPrint');
    return nodes;
  } finally {
    // 同一批量任务复用引擎，空闲后连同它的窗口级监听器和缓存一起销毁。
    cleanup = setTimeout(() => frame?.remove(), 1500);
  }
}
