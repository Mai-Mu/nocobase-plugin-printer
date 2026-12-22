import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { Inspector } from '../Inspector';
import { ColumnSettings } from '../ColumnSettings';
import { ElementView } from '../ElementView';
import { kindOf, patchItem } from '../designer-derive';
import { preparePreview } from '../../engine/template';

vi.mock('@nocobase/client', () => ({ Plugin: class {} }));
vi.mock('../../locale', () => ({ useT: () => String }));

afterEach(cleanup);

it('普通文本切换成码图时为码图保留整行，切回后恢复文本默认值，显式设置优先', () => {
  const text = { printElementType: { type: 'text' }, options: { height: 14, fontSize: 9 } };
  const code = patchItem(text, { textType: 'qrcode' });
  expect(code.options.hideTitle).toBe(true);
  expect(patchItem(code, { textType: 'text' }).options.hideTitle).toBeUndefined();
  const manual = patchItem(code, { hideTitle: false });
  expect(patchItem(manual, { textType: 'text' }).options.hideTitle).toBe(false);
});

it('旧模板中仅有 tid 的二维码也能切换回文本', async () => {
  const item = patchItem(
    { tid: 'defaultModule.qrcode', options: { field: 'code', qrcodeType: 'datamatrix' } },
    { textType: 'text' },
  );
  expect(kindOf(item)).toBe('text');
  const result = await preparePreview(
    { panels: [{ width: 50, height: 50, printElements: [item] }] },
    { code: '007' },
    String,
    true,
  );
  expect(result.template.panels[0].printElements[0].options.textType).toBe('text');
});

it('旧模板的条形码也能切换成 Data Matrix', async () => {
  const item = patchItem(
    { tid: 'defaultModule.barcode', options: { field: 'code' } },
    { textType: 'qrcode', qrcodeType: 'datamatrix' },
  );
  const result = await preparePreview(
    { panels: [{ width: 50, height: 50, printElements: [item] }] },
    { code: '007' },
    String,
    true,
  );
  expect(result.template.panels[0].printElements[0].matrix.value).toBe('007');
});

it('高级页只显示当前打印类型的专属属性，切回 QR Code 后仍保留容错率', async () => {
  const form = (textType: string, qrcodeType?: string) => (
    <Inspector
      item={{
        printElementType: { type: 'text' },
        options: { textType, qrcodeType, qrCodeLevel: 2, barcodeMode: 'EAN13' },
      }}
      layoutLocked={false}
      fields={[]}
      onBack={vi.fn()}
      onDelete={vi.fn()}
      onUpdate={vi.fn()}
    />
  );
  const { rerender } = render(form('text'));
  fireEvent.click(screen.getByRole('tab', { name: '高级' }));
  await screen.findByText('打印类型');
  expect(screen.queryByText('条形码格式')).toBeNull();
  expect(screen.queryByText('二维码类型')).toBeNull();
  expect(screen.getByText('转大小写')).toBeTruthy();
  rerender(form('barcode'));
  for (const key of ['条形码格式', '条码文本模式', '条码宽度', '条码自动增宽'])
    expect(screen.getByText(key)).toBeTruthy();
  expect(screen.queryByText('二维码容错率')).toBeNull();
  rerender(form('qrcode', 'datamatrix'));
  expect(screen.getByText('二维码类型')).toBeTruthy();
  expect(screen.queryByText('转大小写')).toBeNull();
  expect(screen.queryByText('二维码容错率')).toBeNull();
  expect(screen.queryByText('条码宽度')).toBeNull();
  rerender(form('qrcode'));
  expect(screen.getByText('二维码容错率')).toBeTruthy();
  expect(screen.getByTitle('H')).toBeTruthy();
});

it('表格列按码制显隐容错率，保留其他通用属性', () => {
  const column = (tableQRCodeType?: string) => (
    <ColumnSettings column={{ tableTextType: 'qrcode', tableQRCodeType }} table={{}} onChange={vi.fn()} />
  );
  const { rerender } = render(column());
  expect(screen.getByText('二维码容错率')).toBeTruthy();
  rerender(column('datamatrix'));
  expect(screen.getByText('Data Matrix')).toBeTruthy();
  expect(screen.queryByText('二维码容错率')).toBeNull();
  expect(screen.getByText('显示码值')).toBeTruthy();
});

it('Data Matrix 的画布和业务拼接得到同一轮廓，旧二维码不受影响', async () => {
  const options = {
    width: 32,
    height: 32,
    textType: 'qrcode',
    qrcodeType: 'datamatrix',
    hideTitle: true,
    dataType: 'format',
    testData: '物料-007',
    format: JSON.stringify([
      { type: 'string', value: '物料-' },
      { type: 'field', field: 'code' },
    ]),
  };
  const item = { printElementType: { type: 'text' }, options };
  render(<ElementView item={item} />);
  const svg = await screen.findByLabelText('Data Matrix');
  const old = { ...item, options: { ...options, qrcodeType: undefined } };
  const result = await preparePreview(
    { panels: [{ width: 30, height: 30, printElements: [item, old] }] },
    { code: '007' },
    String,
    true,
  );
  const [matrix, qr] = result.template.panels[0].printElements;
  expect(matrix.matrix.value).toBe(options.testData);
  expect(matrix.matrix.path).toBe(svg.querySelector('path').getAttribute('d'));
  expect(qr.matrix).toBeUndefined();
  expect(qr.options.textType).toBe('qrcode');
});
