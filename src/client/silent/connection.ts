import type { Translate } from '../print/layout-derive';
import printService, { type PrintService } from './print-service';

export type Helper = Pick<PrintService, 'ensureConnected' | 'isConnected' | 'getStatus' | 'print'>;

export async function ensurePrintHelper(t: Translate, service: Helper = printService) {
  try {
    await service.ensureConnected(5000);
  } catch {
    throw new Error(t('Helper.Unavailable'));
  }
}

export async function defaultPrinter(t: Translate, service: Helper = printService) {
  await ensurePrintHelper(t, service);
  // status 必须按 v2 信封返回。旧助手即使能握手也不能继续计次。
  const status = await service.getStatus();
  if (!status || status.running !== true || !service.isConnected) throw new Error(t('Helper.NoStatus'));
  if (typeof status.defaultPrinter !== 'string' || !status.defaultPrinter.trim())
    throw new Error(t('Helper.NoPrinter'));
  return status.defaultPrinter;
}
