import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { Inspector } from '../Inspector';
import { ColumnSettings } from '../ColumnSettings';
import { ElementView } from '../ElementView';
import { kindOf, patchItem } from '../designer-derive';
import { preparePreview } from '../../engine/template';
import { elementNode } from '../../engine/element-view';
import { paintCode } from '../../engine/code-view';
import { editElement, storeElement } from '../../../common/design-model';

vi.mock('@nocobase/client', () => ({ Plugin: class {} }));
vi.mock('../../locale', () => ({ useT: () => String }));

afterEach(cleanup);

it('普通文本切换成码图时为码图保留整行，切回后恢复文本默认值，显式设置优先', () => {
  const text = { id: 'txt', type: 'text', options: { height: 14, fontSize: 9 } };
  const code = patchItem(text, { textType: 'qrcode' });
  expect(code.options.hideTitle).toBe(true);
  expect(patchItem(code, { textType: 'text' }).options.hideTitle).toBeUndefined();
  const manual = patchItem(code, { hideTitle: false });
  expect(patchItem(manual, { textType: 'text' }).options.hideTitle).toBe(false);
});

it('二维码能切换回文本并保留绑定', async () => {
  const item = patchItem(
    { id: 'qr', type: 'qrcode', options: { field: 'code', qrcodeType: 'datamatrix' } },
    { textType: 'text' },
  );
  expect(kindOf(item)).toBe('text');
  const result = await preparePreview(
    { boards: [{ width: 50, height: 50, items: [item] }] },
    { code: '007' },
    String,
    true,
  );
  expect(result.template.boards[0].items[0].type).toBe('text');
});

it('条形码能切换成 Data Matrix', async () => {
  const item = patchItem(
    { id: 'bar', type: 'barcode', options: { field: 'code' } },
    { textType: 'qrcode', qrcodeType: 'datamatrix' },
  );
  const result = await preparePreview(
    { boards: [{ width: 50, height: 50, items: [item] }] },
    { code: '007' },
    String,
    true,
  );
  expect(result.template.boards[0].items[0].matrix.value).toBe('007');
});

it('高级页只显示当前打印类型的专属属性，切回 QR Code 后仍保留容错率', async () => {
  const form = (textType: string, qrcodeType?: string) => (
    <Inspector
      item={{
        id: 'test',
        type: textType,
        options: { qrcodeType, qrCodeLevel: 2, barcodeMode: 'EAN13' },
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
  expect(screen.getByLabelText('Template.Quiet').getAttribute('placeholder')).toBe('10');
  for (const key of ['条形码格式', '条码文本模式', '条码宽度', '条码自动增宽'])
    expect(screen.getByText(key)).toBeTruthy();
  expect(screen.queryByText('二维码容错率')).toBeNull();
  rerender(form('qrcode', 'datamatrix'));
  expect(screen.getByLabelText('Template.Quiet').getAttribute('placeholder')).toBe('1');
  expect(screen.getByText('二维码类型')).toBeTruthy();
  expect(screen.queryByText('转大小写')).toBeNull();
  expect(screen.queryByText('二维码容错率')).toBeNull();
  expect(screen.queryByText('条码宽度')).toBeNull();
  rerender(form('qrcode'));
  expect(screen.getByLabelText('Template.Quiet').getAttribute('placeholder')).toBe('0');
  expect(screen.getByText('二维码容错率')).toBeTruthy();
  expect(screen.getByTitle('H')).toBeTruthy();
});

it.each([
  [undefined, 0],
  [0, 0],
  [1, 1],
  [4, 4],
])('独立二维码静区为 %s 时，画布、保存重开和打印的码元位置一致', async (quietZone, expected) => {
  const item = {
    id: 'qr',
    type: 'qrcode',
    options: { width: 84.3, height: 82.85, hideTitle: true, testData: 'DEMO-QR', quietZone },
  };
  const { container } = render(<ElementView item={item} />);
  const stored = storeElement(item);
  expect(stored.quietZone).toBe(quietZone);
  const result = await preparePreview(
    { boards: [{ width: 100, height: 70, items: [editElement(stored, 100)] }] },
    {},
    String,
    true,
  );
  const printed = elementNode(document, result.template.boards[0].items[0], String);
  const side = 21 + 2 * expected;
  const canvas = container.querySelector('svg[data-code="qr"]');
  const output = printed.querySelector('svg[data-code="qr"]');
  expect(canvas.getAttribute('viewBox')).toBe(`0 0 ${side} ${side}`);
  expect(canvas.querySelector('path').getAttribute('d')).toMatch(new RegExp(`^M${expected} ${expected}h7`));
  expect(output.getAttribute('viewBox')).toBe(canvas.getAttribute('viewBox'));
  expect(output.querySelector('path').getAttribute('d')).toBe(canvas.querySelector('path').getAttribute('d'));
});

it('表格中的 QR 码在单元格边框内仍保留四格静区', () => {
  const cell = document.createElement('div');
  paintCode(cell, 'qrcode', 'DEMO-QR', { height: 60, hideTitle: true }, String, undefined, true);
  expect(cell.querySelector('svg').getAttribute('viewBox')).toBe('0 0 29 29');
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

it('Data Matrix 的画布和业务拼接得到同一轮廓，同画板的 QR 码不受影响', async () => {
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
  const item = { id: 'matrix', type: 'qrcode', options };
  render(<ElementView item={item} />);
  const svg = await screen.findByLabelText('Data Matrix');
  const other = { ...item, id: 'qr', options: { ...options, qrcodeType: undefined } };
  const result = await preparePreview(
    { boards: [{ width: 30, height: 30, items: [item, other] }] },
    { code: '007' },
    String,
    true,
  );
  const [matrix, qr] = result.template.boards[0].items;
  expect(matrix.matrix.value).toBe(options.testData);
  expect(matrix.matrix.path).toBe(svg.querySelector('path').getAttribute('d'));
  expect(qr.matrix).toBeUndefined();
  expect(qr.type).toBe('qrcode');
});
