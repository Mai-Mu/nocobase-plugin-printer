import type {
  AfterPrintHook,
  BeforePrintHook,
  PrintPatch,
  PrinterHookAPI,
} from '@orchisky/plugin-printer/types/print-hooks';

// 对应业务表 packingOrders，按件拆分。若业务已按箱落库，可只注册后置并改用箱记录上的实际数量。
export const splitPackages: BeforePrintHook = {
  code: 'packing.split.v1',
  name: '按最小包装拆分',
  collections: ['packingOrders'],
  inputFields: ['qty', 'packSize'],
  outputFields: [
    { name: 'labelQty', title: '本箱数量', type: 'integer' },
    { name: 'cartonIndex', title: '箱序号', type: 'integer' },
    { name: 'cartonCount', title: '总箱数', type: 'integer' },
    { name: 'isTail', title: '尾箱', type: 'boolean' },
  ],
  handler({ ctx, records }) {
    const result: PrintPatch[] = [];
    for (const { sourceId, data } of records) {
      const { qty, packSize } = data;
      // 本例源表使用整数列。小数单位需按业务精度换算后另行处理。
      if (!Number.isSafeInteger(qty) || qty <= 0 || !Number.isSafeInteger(packSize) || packSize <= 0) {
        ctx.throw(400, '记录 ' + sourceId + ' 的数量和最小包装须为正整数');
      }
      const cartonCount = Math.ceil(qty / packSize);
      if (result.length + cartonCount > 1000) ctx.throw(413, '拆分后超过 1000 张，请分批打印');
      for (let i = 0; i < cartonCount; i++) {
        const labelQty = Math.min(packSize, qty - i * packSize);
        result.push({
          sourceId,
          data: { labelQty, cartonIndex: i + 1, cartonCount, isTail: labelQty < packSize },
        });
      }
    }
    return result;
  },
};

export const recordPackages: AfterPrintHook = {
  code: 'packing.record.v1',
  name: '登记装箱打印流水',
  collections: ['packingOrders'],
  inputFields: ['materialCode', 'supplierCode', 'labelQty'],
  async handler(event) {
    const { ctx, transaction, action, batchId, batchCode, reprintLogId, printedBy, details } = event;
    const rows = details.map(({ detailId, sourceId, splitIndex, copyIndex, data }) => {
      const { materialCode, supplierCode, labelQty } = data;
      if (!materialCode || !supplierCode || !Number.isSafeInteger(labelQty) || labelQty <= 0) {
        ctx.throw(400, '记录 ' + sourceId + ' 缺少有效的物料、供应商或本箱数量');
      }
      return {
        eventKey: [action, detailId, reprintLogId ?? 0].join('-'),
        action,
        batchId,
        batchCode,
        detailId,
        reprintLogId: reprintLogId ?? null,
        sourceId,
        splitIndex,
        copyIndex,
        materialCode,
        supplierCode,
        labelQty,
        printedBy,
      };
    });
    // 任何写入异常都交给打印事务处理，不启动新事务，不吞错。
    const repo = ctx.db.getRepository('packingPrintEvents');
    for (const values of rows) await repo.create({ context: ctx, transaction, values });
  },
};

export function registerPackingHooks(printer: PrinterHookAPI) {
  const removeBefore = printer.registerBeforeHook(splitPackages);
  try {
    const removeAfter = printer.registerAfterHook(recordPackages);
    return () => {
      removeAfter();
      removeBefore();
    };
  } catch (error) {
    removeBefore();
    throw error;
  }
}
