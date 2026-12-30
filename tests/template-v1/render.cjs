// 从已构建的渲染驱动和页面读取最终产物，真实回读码值。不会连接业务服务或打印机。
const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict');
const { test } = require('node:test');
const { PNG } = require('pngjs');
const zxing = require('html5-qrcode/third_party/zxing-js.umd');
const { PDFDocument } = require('pdf-lib');
const { chromium } = require('playwright-core');
const root = path.resolve(process.env.PRINTER_RENDER_ROOT || path.join(__dirname, '../..'));
const server = path.join(root, 'dist/server');
const { RenderQueue } = require(path.join(server, 'render-queue.js'));
const box = require(path.join(root, 'docs/examples/BOX_PRINT.json'));
const delivery = require(path.join(root, 'docs/examples/DELIVERY_LABEL.json'));
const shipment = require(path.join(root, 'docs/examples/DELIVERY_NOTE.json'));
const expected = {
  boxCode: 'BOX-001',
  tracking:
    'DEMO-PN-0248;202650;DEMO001;202650;000025;DEMO SERIES A;BDEMO0012026121100042CN;Demo Plant A;DEMO-SKU-0086',
  linearCode: 'DEMO-PN-0248000025BDEMO0012026121100042CN',
};
const examples = {
  BOX_PRINT: {
    category: 'LABEL',
    template: box,
    data: [require(path.join(root, 'docs/examples/BOX_PRINT.data.json'))],
  },
  DELIVERY_LABEL: {
    category: 'LABEL',
    template: delivery,
    data: [require(path.join(root, 'docs/examples/DELIVERY_LABEL.data.json'))],
  },
  DELIVERY_NOTE: {
    category: 'DOCUMENT',
    template: shipment,
    data: [
      {
        number: 'DH-20261211-018',
        items: Array.from({ length: 95 }, (_, i) => ({
          sku: {
            code: 'M-' + String(i + 1).padStart(4, '0'),
            name: ['铝合金定位板', '无卤接插件', '精密轴承', '联轴器', '耐磨绝缘套管', '不锈钢安装支架'][i % 6],
          },
          quantity: (i % 13) + 1,
        })),
      },
    ],
  },
};
function job(group, format = 'pdf', dpi = 300) {
  return {
    groups: [{ name: '打印测试', code: 'TEST', ...group }],
    output: { format, encoding: 'binary', scope: 'sheet', ...(format === 'png' ? { dpi } : {}) },
    locale: 'zh',
    timeZone: 'Asia/Shanghai',
  };
}
function save(file, bytes) {
  if (process.env.PRINTER_TEST_SAMPLES !== '1') return;
  const out = path.join(__dirname, '../../.cache/v1-proofs');
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, file), bytes);
}
function decode(image, code, dpi) {
  const { x, y } = code,
    w = code.size || code.width,
    h = code.size || code.height,
    factor = dpi / 25.4;
  const left = Math.max(0, Math.floor(x * factor) - 1),
    top = Math.max(0, Math.floor(y * factor) - 1);
  const width = Math.min(image.width, Math.ceil((x + w) * factor) + 1) - left;
  const height = Math.min(image.height, Math.ceil((y + h) * factor) + 1) - top;
  const lum = new Uint8ClampedArray(width * height);
  for (let j = 0; j < height; j++)
    for (let i = 0; i < width; i++) lum[j * width + i] = image.data[((top + j) * image.width + left + i) * 4];
  const map = new zxing.BinaryBitmap(new zxing.HybridBinarizer(new zxing.RGBLuminanceSource(lum, width, height)));
  const Reader =
    code.type === 'qr'
      ? zxing.QRCodeReader
      : code.type === 'dataMatrix'
        ? zxing.DataMatrixReader
        : code.format === 'CODE39'
          ? zxing.Code39Reader
          : code.format === 'EAN13'
            ? zxing.EAN13Reader
            : code.format?.startsWith('ITF')
              ? zxing.ITFReader
              : zxing.Code128Reader;
  const reader = new Reader();
  try {
    return reader.decode(map).getText();
  } catch (e) {
    // ZXing JS 以四条起始线平均宽度 × 10 统计静区。半像素计数减 1 永远无法等于 0。
    // 仅 ITF 在失败时对原扫描线无损重复每个像素两次。原始整张图由 scan.py 另行交叉验证。
    if (code.format?.startsWith('ITF')) {
      const line = map.getBlackRow(Math.floor(height / 3), null);
      const doubled = new zxing.BitArray(2 * width);
      for (let i = 0; i < width; i++)
        if (line.get(i)) {
          doubled.set(2 * i);
          doubled.set(2 * i + 1);
        }
      return reader.decodeRow(0, doubled).getText();
    }
    return '未解出 ' + code.id;
  }
}

test('安装包驱动输出的装箱和交货标签在 203、300、600 DPI 下可以反解原始条码和二维码', async (t) => {
  const queue = new RenderQueue();
  t.after(() => queue.close());
  for (const [name, group] of Object.entries(examples)) {
    save(name + '.data.json', JSON.stringify(group.data[0], null, 2) + '\n');
    save(name + '.json', JSON.stringify(group.template, null, 2) + '\n');
    const { width, height, elements } = group.template.pages[0];
    const pdf = await queue.enqueue(job(group), new AbortController().signal);
    const doc = await PDFDocument.load(pdf.files[0]);
    assert.equal(doc.getPageCount(), pdf.pages.length);
    assert.equal(doc.getPageCount(), group.category === 'DOCUMENT' ? 3 : 1);
    for (const page of doc.getPages()) {
      assert.ok(Math.abs((page.getWidth() * 25.4) / 72 - width) < 0.001);
      assert.ok(Math.abs((page.getHeight() * 25.4) / 72 - height) < 0.001);
    }
    save(name + '.pdf', pdf.files[0]);
    if (group.category !== 'LABEL') continue;
    for (const dpi of [203, 300, 600]) {
      const { files } = await queue.enqueue(job(group, 'png', dpi), new AbortController().signal);
      assert.equal(files.length, 1);
      const png = PNG.sync.read(files[0]);
      assert.equal(png.width, Math.round((width * dpi) / 25.4));
      assert.equal(png.height, Math.round((height * dpi) / 25.4));
      save(name + '-' + dpi + '.png', files[0]);
      for (const e of elements.filter((e) => ['barcode', 'qr'].includes(e.type))) {
        assert.ok(expected[e.id]);
        assert.equal(decode(png, e, dpi), expected[e.id], name + ' · ' + e.id + ' · ' + dpi);
      }
    }
  }
});

async function openPage(t) {
  const browser = await chromium.launch({ channel: 'chrome' });
  t.after(() => browser.close());
  const page = await browser.newPage({ offline: true, viewport: { width: 1000, height: 1250 } });
  await page.addScriptTag({ path: path.join(server, 'renderer/page.js') });
  return page;
}

test('流式送货单有 95 条不重不漏的明细、独立物理页码和唯一签字栏', async (t) => {
  const page = await openPage(t);
  const result = await page.evaluate(async (j) => {
    const status = await window.layout(j);
    if (status.error) return status;
    const pages = Array.from(document.querySelectorAll('.sheet'), (sheet) => {
      const text = (id) => sheet.querySelector('[data-element-id="' + id + '"]')?.textContent;
      const table = sheet.querySelector('table');
      const signature = sheet.querySelector('[data-element-id="signature"]');
      return {
        title: text('title'),
        number: text('orderNo'),
        counter: text('page'),
        signature: text('signature'),
        rows: Array.from(table.tBodies[0].rows, (tr) => tr.cells[0].textContent),
        gap: signature
          ? ((signature.getBoundingClientRect().top - table.getBoundingClientRect().bottom) * 25.4) / 96
          : null,
        headers: Array.from(table.tHead.rows[0].cells, (td) => td.textContent),
      };
    });
    return { pages };
  }, job(examples.DELIVERY_NOTE));
  assert.ifError(result.error);
  assert.equal(result.pages.length, 3);
  assert.deepEqual(
    result.pages.flatMap((p) => p.rows),
    examples.DELIVERY_NOTE.data[0].items.map((r) => r.sku.code),
  );
  assert.equal(result.pages.filter((p) => p.signature).length, 1);
  assert.ok(Math.abs(result.pages.at(-1).gap - 6) < 0.05);
  for (const [i, p] of result.pages.entries()) {
    assert.equal(p.title, '送货单');
    assert.equal(p.counter, i + 1 + ' / 3');
    assert.ok(p.number.includes('DH-20261211-018'));
    assert.deepEqual(p.headers, ['物料编号', '名称', '数量']);
  }
  save('DELIVERY_NOTE-P1.png', await page.locator('.sheet').first().screenshot());
});

test('流式长文分页、强制换页、奇偶补白、显示隐藏、纯文本与水印', async (t) => {
  const page = await openPage(t);
  const source = '原装配件 🎯 装箱复核 0123 '.repeat(140);
  const template = {
    schemaVersion: 1,
    pages: [
      {
        width: 85,
        height: 95,
        margin: 5,
        padTo: 'even',
        watermark: { content: '样张', width: 40, height: 42, rotate: -30 },
        header: {
          height: 10,
          elements: [{ id: 'odd', type: 'text', width: 55, height: 8, hideOn: 'even', value: '奇页' }],
        },
        body: [
          { id: 'long', type: 'longText', value: source, style: { fontSize: 10, lineHeight: 13 } },
          { id: 'finish', type: 'html', breakBefore: true, value: '<b>&纯文本</b>' },
        ],
        footer: {
          height: 8,
          elements: [{ id: 'last', type: 'text', width: 55, height: 7, showOn: 'last', value: '结束' }],
        },
      },
    ],
  };
  const output = await page.evaluate(
    async (j) => {
      const status = await window.layout(j);
      if (status.error) return status;
      return {
        pages: Array.from(document.querySelectorAll('.sheet'), (sheet) => {
          const text = (id) => sheet.querySelector('[data-element-id="' + id + '"]')?.textContent;
          return {
            odd: text('odd'),
            last: text('last'),
            long: text('long'),
            finish: text('finish'),
            markup: !!sheet.querySelector('b'),
            watermark: sheet.textContent.includes('样张'),
          };
        }),
      };
    },
    job({ template, category: 'DOCUMENT', data: [{}] }),
  );
  assert.ifError(output.error);
  const { pages } = output;
  assert.ok(pages.length > 2);
  assert.equal(pages.length % 2, 0);
  assert.equal(pages.map((p) => p.long).join(''), source);
  assert.equal(pages.filter((p) => p.last).length, 1);
  assert.equal(pages.at(-1).last, '结束');
  assert.equal(pages.find((p) => p.finish).finish, '<b>&纯文本</b>');
  for (const [i, p] of pages.entries()) {
    assert.equal(p.odd, i % 2 ? undefined : '奇页');
    assert.ok(!p.markup && p.watermark);
    if (p.finish) assert.equal(p.long, undefined);
  }
});

test('协议声明的全部一维码制真正生成 SVG，不向宿主窗口注册入口', async (t) => {
  const page = await openPage(t);
  const schema = require(path.join(root, 'docs/template-v1.schema.json'));
  const formats = schema.definitions.column.properties.format.enum.filter((k) => k !== 'Codabar');
  const specific = {
    CODE128: 'BOX-018',
    CODE128A: 'BOX-018',
    CODE128B: 'Box-018',
    CODE39: 'BOX-018',
    CODE93: 'BOX-018',
    CODE93FullASCII: 'Abc#18',
    EAN13: '590123412345',
    EAN8: '9638507',
    EAN5: '12345',
    EAN2: '34',
    UPC: '03600029145',
    UPCE: '123456',
    ITF14: '1234567890123',
    codabar: 'A1234B',
    pharmacode: '1881',
  };
  const elements = formats.flatMap((format, i) => {
    const x = (i % 2) * 100 + 5,
      y = Math.floor(i / 2) * 26 + 5;
    return [
      {
        id: 'text_' + i,
        type: 'text',
        value: format,
        x: x + 2,
        y,
        width: 82,
        height: 5,
        style: { fontSize: 9, weight: 700 },
      },
      {
        id: 'code_' + i,
        type: 'barcode',
        x,
        y: y + 5,
        width: 98,
        height: 16,
        format,
        value: specific[format] || '123456',
        style: { paddingLeft: 2, paddingRight: 2, paddingTop: 1, paddingBottom: 1 },
        showTitle: true,
        textMode: 'svg',
      },
    ];
  });
  const result = await page.evaluate(
    async (j) => {
      const status = await window.layout(j);
      if (status.error) return status;
      const svgs = Array.from(document.querySelectorAll('.sheet svg[data-code="barcode"]'), (svg) => ({
        bars: svg.querySelector('path')?.getAttribute('d').split('M').length - 1,
        scale: svg.viewBox.baseVal.width / svg.viewBox.baseVal.height,
        width: (svg.getBoundingClientRect().width * 25.4) / 96,
        height: (svg.getBoundingClientRect().height * 25.4) / 96,
        text: svg.textContent,
        valid: !svg.outerHTML.includes('NaN'),
      }));
      return { global: typeof window.JsBarcode, svgs };
    },
    job({
      category: 'LABEL',
      template: { schemaVersion: 1, pages: [{ width: 210, height: 297, elements }] },
      data: [{}],
    }),
  );
  assert.ifError(result.error);
  assert.equal(result.global, 'undefined');
  assert.equal(result.svgs.length, formats.length);
  for (const [i, s] of result.svgs.entries()) {
    assert.ok(s.valid && s.bars > 2 && s.text.length > 0, formats[i]);
    assert.ok(Math.abs(s.scale - 94 / 14) < 0.01, formats[i]);
    assert.ok(Math.abs(s.width - 94) < 0.01 && Math.abs(s.height - 14) < 0.01, formats[i]);
  }
  t.diagnostic(formats.length + ' 类一维码，SVG 条纹和内边距通过');
  save('BARCODES.png', await page.locator('.sheet').first().screenshot());
});

test('行布局自动折行并翻页，纵排遵守行距，连续页码标记在下一张记录重置', async (t) => {
  const page = await openPage(t);
  const stamp = (id) => ({
    id,
    type: 'text',
    width: 25,
    height: 5,
    x: 1,
    y: 25,
    region: 'footer',
    value: [{ system: 'pageNo' }, '/', { system: 'pageCount' }],
  });
  const board = { width: 60, height: 30, headerEnd: 0, footerStart: 24, pageNumber: { enabled: false } };
  const item = (id) => ({ id, type: 'text', width: 28, height: 10, value: [{ field: 'no' }, '-', id] });
  const template = {
    schemaVersion: 1,
    pages: [
      {
        ...board,
        layout: { direction: 'row', columnGap: 2, rowGap: 3 },
        elements: [...['a', 'b', 'c', 'd', 'e'].map(item), stamp('p1')],
      },
      {
        ...board,
        layout: { direction: 'column', rowGap: 2 },
        pageNumber: { enabled: false, continuous: true },
        elements: [item('f'), item('g'), stamp('p2')],
      },
    ],
  };
  const out = await page.evaluate(
    async (j) => {
      const status = await window.layout(j);
      if (status.error) return status;
      return {
        pages: Array.from(document.querySelectorAll('.sheet'), (s) => {
          const b = s.getBoundingClientRect();
          return Array.from(s.querySelectorAll('[data-element-id]'), (e) => [
            e.textContent,
            Math.round(((e.getBoundingClientRect().x - b.x) * 25.4) / 96),
            Math.round(((e.getBoundingClientRect().y - b.y) * 25.4) / 96),
          ]);
        }),
      };
    },
    job({ category: 'DOCUMENT', template, data: [{ no: 'A' }, { no: 'B' }] }),
  );
  assert.ifError(out.error);
  assert.deepEqual(
    out.pages,
    ['A', 'B'].flatMap((v) => [
      [
        [v + '-a', 0, 0],
        [v + '-b', 30, 0],
        [v + '-c', 0, 13],
        [v + '-d', 30, 13],
        ['1/3', 1, 25],
      ],
      [
        [v + '-e', 0, 0],
        ['2/3', 1, 25],
      ],
      [
        [v + '-f', 0, 0],
        [v + '-g', 0, 12],
        ['3/3', 1, 25],
      ],
    ]),
  );
});

test('独立解码复核八种一维码与两种二维符号，含自动校验位、中文、静区与码文', async (t) => {
  const queue = new RenderQueue();
  t.after(() => queue.close());
  const cases = [
    ['CODE128', 'BOX-00731'],
    ['CODE128A', 'QA-009'],
    ['CODE128B', 'Test-A13'],
    ['CODE128C', '02134567'],
    ['CODE39', 'PART-084'],
    ['EAN13', '590123412345', '5901234123457'],
    ['ITF', '123456'],
    ['ITF14', '1234567890123', '12345678901231'],
  ];
  const expected = new Map();
  const codes = cases.map(([format, value, check], i) => {
    expected.set(format, check || value);
    return {
      id: format,
      type: 'barcode',
      format,
      value,
      x: 28,
      y: 5 + i * 15,
      width: 67,
      height: 12,
      textMode: 'svg',
      showTitle: true,
      style: { fontSize: 7 },
    };
  });
  const labels = codes.map(({ format, y }, i) => ({
    id: 'label' + i,
    type: 'text',
    x: 4,
    y: y + 3,
    width: 23,
    height: 6,
    value: format,
    style: { fontSize: 9 },
  }));
  for (const [i, type] of ['qr', 'dataMatrix'].entries()) {
    const value = i ? 'DM-0567X' : '来料-仓储-001';
    expected.set(type, value);
    codes.push({ id: type, type, value, x: 20 + i * 40, y: 126, size: 20 });
  }
  const template = { schemaVersion: 1, pages: [{ width: 100, height: 150, elements: [...labels, ...codes] }] };
  const group = { category: 'LABEL', template, data: [{}] };
  const differences = [];
  for (const dpi of [203, 300, 600]) {
    const { files } = await queue.enqueue(job(group, 'png', dpi), new AbortController().signal);
    const png = PNG.sync.read(files[0]);
    for (const code of codes) {
      const result = decode(png, code, dpi);
      if (result !== expected.get(code.id)) differences.push([dpi, code.id, result]);
    }
    save('SCAN-' + dpi + '.png', files[0]);
    if (!differences.length) t.diagnostic(dpi + ' DPI · ' + codes.length + ' 个码值逐项一致');
  }
  const pdf = await queue.enqueue(job(group), new AbortController().signal);
  save('SCAN.pdf', pdf.files[0]);
  save('SCAN.json', JSON.stringify(template, null, 2) + '\n');
  assert.deepEqual(differences, []);
});

test('复合表头跨页、隐藏列、图片、单元格三种码和跨列汇总共用纸页渲染', async (t) => {
  const page = await openPage(t);
  const stamp =
    'data:image/png;base64,' +
    PNG.sync
      .write({
        width: 2,
        height: 2,
        data: Buffer.from([0, 94, 99, 255, 250, 210, 68, 255, 250, 210, 68, 255, 0, 94, 99, 255]),
      })
      .toString('base64');
  const template = {
    schemaVersion: 1,
    pages: [
      {
        width: 160,
        height: 105,
        margin: 7,
        header: {
          height: 14,
          elements: [
            { type: 'image', id: 'stamp', width: 9, height: 9, fit: 'contain', value: { field: 'logo' } },
            {
              type: 'customText',
              id: 'name',
              x: 13,
              y: 2,
              width: 100,
              height: 7,
              value: ['来料复核  /  ', { field: 'order' }],
              style: { fontSize: 13, weight: 700 },
            },
            { type: 'line', id: 'border', y: 11, x2: 146, y2: 11, color: '#005e63' },
          ],
        },
        body: [
          {
            id: 'details',
            type: 'table',
            maxRows: 2,
            rows: 'items',
            subtotal: true,
            columns: [
              [
                {
                  label: '行',
                  type: 'sequence',
                  rowspan: 2,
                  width: 11,
                  summary: { type: 'text', text: '数量', colspan: 2 },
                },
                { label: '物料', colspan: 2 },
                { label: '编码', colspan: 3 },
                { label: '数量', field: 'num', width: 14, rowspan: 2, summary: { type: 'sum' } },
              ],
              [
                { label: '编号', field: 'sku.code', width: 25 },
                { label: '隐藏', field: 'internal', visible: false },
                { label: '标记', field: 'logo', type: 'image', width: 14, height: 8 },
                { label: 'QR', field: 'sku.code', type: 'qr', width: 22, height: 12 },
                { label: 'DM', field: 'sku.code', type: 'dataMatrix', width: 22, height: 12 },
                { label: '条形码', field: 'sku.code', type: 'barcode', width: 38, height: 9, format: 'CODE128' },
              ],
            ],
            style: { align: 'center' },
            headerStyle: { backgroundColor: '#dcf2ed' },
          },
        ],
        footer: {
          height: 5,
          elements: [
            {
              id: 'page',
              type: 'text',
              width: 145,
              height: 5,
              value: [{ system: 'pageNo' }, ' / ', { system: 'pageCount' }],
              style: { align: 'right' },
            },
          ],
        },
      },
    ],
  };
  const data = {
    order: 'IN-002',
    logo: stamp,
    items: [5, 8, 12].map((num, i) => ({ num, sku: { code: 'P-00' + (i + 1) }, logo: stamp, internal: '不可见' })),
  };
  const group = { template, data: [data], category: 'DOCUMENT' };
  const result = await page.evaluate(async (j) => {
    const status = await window.layout(j);
    if (status.error) return status;
    return {
      sheets: Array.from(document.querySelectorAll('.sheet'), (sheet) => {
        const table = sheet.querySelector('table');
        return {
          title: sheet.querySelector('[data-element-id=name]')?.textContent,
          page: sheet.querySelector('[data-element-id=page]')?.textContent,
          image: Array.from(sheet.querySelectorAll('img'), (im) => im.complete && im.naturalWidth === 2),
          hidden: /不可见|隐藏/.test(sheet.textContent),
          cells: Array.from(table.tHead.rows, (r) => Array.from(r.cells, (c) => [c.rowSpan, c.colSpan])),
          rows: Array.from(table.tBodies[0].rows, (r) => [
            r.cells[0].textContent,
            r.cells[1].textContent,
            ...Array.from(r.querySelectorAll('svg'), (svg) => svg.dataset.code),
          ]),
          totals: Array.from(table.tFoot.rows, (r) => [r.cells[0].colSpan, r.cells[r.cells.length - 1].textContent]),
        };
      }),
    };
  }, job(group));
  assert.ifError(result.error);
  assert.equal(result.sheets.length, 2);
  for (const [index, s] of result.sheets.entries()) {
    assert.equal(s.title, '来料复核  /  IN-002');
    assert.equal(s.page, index + 1 + ' / 2');
    assert.ok(!s.hidden);
    assert.deepEqual(s.image, index === 0 ? [true, true, true] : [true, true]);
    assert.deepEqual(s.cells, [
      [
        [2, 1],
        [1, 2],
        [1, 3],
        [2, 1],
      ],
      [
        [1, 1],
        [1, 1],
        [1, 1],
        [1, 1],
        [1, 1],
      ],
    ]);
    assert.deepEqual(
      s.totals,
      index === 0
        ? [[2, '13']]
        : [
            [2, '12'],
            [2, '25'],
          ],
    );
  }
  assert.deepEqual(
    result.sheets.flatMap((s) => s.rows),
    [1, 2, 3].map((i) => [String(i), 'P-00' + i, 'qr', 'datamatrix', 'barcode']),
  );
  save('INSPECTION_NOTE.json', JSON.stringify(template, null, 2) + '\n');
  save('INSPECTION_NOTE.data.json', JSON.stringify(data, null, 2) + '\n');
  save('INSPECTION_NOTE-P1.png', await page.locator('.sheet').first().screenshot());
  const queue = new RenderQueue();
  t.after(() => queue.close());
  const output = await queue.enqueue(job(group), new AbortController().signal);
  assert.equal(output.pages.length, 2);
  save('INSPECTION_NOTE.pdf', output.files[0]);
});

test('受损的嵌入图片不会以空白成功出图', async (t) => {
  const page = await openPage(t);
  const template = {
    schemaVersion: 1,
    pages: [
      {
        width: 40,
        height: 25,
        elements: [{ type: 'image', id: 'sample', width: 25, height: 20, value: 'data:image/png;base64,aGk=' }],
      },
    ],
  };
  const status = await page.evaluate((j) => window.layout(j), job({ template, data: [{}], category: 'LABEL' }));
  assert.match(status.error, /图片无法解码/);
  assert.equal(status.pages, undefined);
});

test('微型标签的 QR 与 Data Matrix 在三档 DPI 下保留五列和完整纸型', async (t) => {
  const queue = new RenderQueue();
  t.after(() => queue.close());
  const load = (suffix) =>
    JSON.parse(fs.readFileSync(path.join(root, 'docs/examples/MICRO_5X5' + suffix + '.json'), 'utf8'));
  for (const type of ['qr', 'dataMatrix']) {
    const name = type === 'qr' ? 'MICRO_5X5' : 'MICRO_DM';
    const template = load('');
    template.pages[0].elements[0].type = type;
    const group = { category: 'LABEL', template, data: load('.data'), layout: load('.layout') };
    for (const [suffix, value] of [
      ['', template],
      ['.data', group.data],
      ['.layout', group.layout],
    ])
      save(name + suffix + '.json', JSON.stringify(value, null, 2) + '\n');
    const pdf = await queue.enqueue(job(group), new AbortController().signal);
    const doc = await PDFDocument.load(pdf.files[0]);
    assert.equal(doc.getPageCount(), 1);
    assert.ok(Math.abs((doc.getPage(0).getWidth() * 25.4) / 72 - 35) < 0.001);
    assert.ok(Math.abs((doc.getPage(0).getHeight() * 25.4) / 72 - 5) < 0.001);
    save(name + '.pdf', pdf.files[0]);
    for (const dpi of [203, 300, 600]) {
      const { pages, files } = await queue.enqueue(job(group, 'png', dpi), new AbortController().signal);
      assert.equal(pages.length, 1);
      assert.equal(files.length, 1);
      const png = PNG.sync.read(files[0]);
      assert.equal(png.width, Math.round((35 * dpi) / 25.4));
      assert.equal(png.height, Math.round((5 * dpi) / 25.4));
      for (let slot = 0; slot < 5; slot++) {
        const from = Math.round(((1 + slot * 7) * dpi) / 25.4),
          to = Math.round(((6 + slot * 7) * dpi) / 25.4);
        let ink = 0;
        for (let y = 0; y < png.height; y++)
          for (let x = from; x < to; x++) if (png.data[(y * png.width + x) * 4] < 128) ink++;
        assert.ok(ink > 0.08 * (to - from) * png.height, name + ' · ' + dpi + ' DPI · ' + slot);
      }
      save(name + '-' + dpi + '.png', files[0]);
    }
  }
});
