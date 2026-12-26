import React, { useRef, useState } from 'react';
import { usePlugin } from '@nocobase/client';
import { Button, message, type ButtonProps } from 'antd';
import type { Printer, PrintRequest, PrintResult } from './types';

export * from './types';
const name = '@orchisky/plugin-printer';

function service(plugin: { printer?: Printer }): Printer {
  if (!plugin?.printer) throw new Error('PRINTER_PLUGIN_UNAVAILABLE');
  return plugin.printer;
}

/** 在 React 组件中使用。复用当前应用的身份、语言、数据权限和预览窗口。 */
export function usePrinter(): Printer {
  return service(usePlugin<{ printer: Printer }>(name));
}

/** 在自定义插件事件中使用，传入当前平台的 app 实例。 */
export function getPrinter(app: { pm: { get(name: string): unknown } }): Printer {
  return service(app.pm.get(name) as { printer: Printer });
}

export type PrinterButtonProps = PrintRequest & {
  children?: React.ReactNode;
  buttonProps?: Omit<ButtonProps, 'onClick' | 'loading' | 'children'>;
  onResult?: (result: PrintResult) => void;
  onError?: (error: unknown) => void;
};

export function PrinterButton({ children, buttonProps, onResult, onError, ...input }: PrinterButtonProps) {
  const printer = usePrinter();
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  async function click() {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    try {
      const result = await printer.print(input);
      onResult?.(result);
    } catch (error) {
      if (onError) onError(error);
      else message.error((error as Error)?.message || 'PRINTER_REQUEST_FAILED');
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  return (
    <Button {...buttonProps} loading={busy} onClick={click}>
      {children ?? printer.label}
    </Button>
  );
}
