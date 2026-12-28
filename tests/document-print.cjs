// 在真实 Chrome 里测量最终纸页，不连接业务服务或调用系统打印机。
const assert = require('node:assert/strict');
const path = require('node:path');
const { test, before, after } = require('node:test');
const { chromium } = require('@playwright/test');
const { build } = require('esbuild');
let browser, page;
before(async () => {
  const { outputFiles } = await build({
    stdin: {
      resolveDir: path.resolve(__dirname, '../src/client'),
      contents: `
      import {singlePage} from '../common/design-model';
      import {printBusiness} from './print/business';
      import {labelRenderer,paginate,drawSheets} from './print/sheets';
      import {defaults,planSheet,printJob} from './print/layout-derive';
      const t=k=>k;
      function sample({count=23,repeat='page',subtotal=false,total=true,huge=-1,options={},columns,firstTop=120,items=[],headerOptions={}}={}){
        const data={lines:Array.from({length:count},(_,i)=>({
          code:'HJ'+(1000+i),name:i===huge?'长物料'.repeat(500):'TEPRA 标签色带/标签色带'.repeat(1+i%4),
          unit:'PCE',qty:(i+0.2).toFixed(3),date:'2026-12-22'}))};
        const fields=['code','name','unit','qty','date'];
        const table={id:'lines',type:'table',options:{
          left:16,top:firstTop,width:810,height:76,fontSize:14,lineHeight:16,field:'lines',tableHeaderRepeat:repeat,
          pageSubtotal:subtotal,columns:[columns||fields.map((field,i)=>({field,title:['物料编码','物料名称','单位','数量','日期'][i],
            width:[135,195,100,150,175][i],tableSummary:total&&i===3?'sum':undefined,tableSummaryNumFormat:'2'}))],...options}};
        const text=(title,top)=>({id:'t'+top,type:'text',options:{title,top,left:16,width:240,height:24,fontSize:16,...(top===27?headerOptions:{})}});
        const panel={width:297,height:210,paperHeader:100,paperFooter:520,items:[text('页眉',27),table,text('页脚',545),...items]};
        return {data,panel};
      }
      window.draw=async settings=>{
        const {data,panel}=sample(settings);
        const frame=document.querySelector('iframe');
        const render=labelRenderer(panel,t,{documentMode:true,business:true});
        const signal=new AbortController().signal;
        const job=await paginate(printJob(planSheet(panel,defaults(panel),t),'batch',[data],1,t),render,signal,[75],t);
        const notice=await drawSheets(frame,job,panel,render,{t,signal,colors:{border:'silver',shadow:'none'}});
        if(notice.error||notice.warning)throw new Error(notice.error||notice.warning);
        const doc=frame.contentDocument;
        return Array.from(doc.querySelectorAll('.print-paper'),paper=>{
          const y=paper.getBoundingClientRect().top;
          const table=paper.querySelector('table');
          const body=table?.tBodies[0];
          const cell=body?.rows[0]?.cells[0];
          const head=table?.tHead?.rows[0]?.cells[0];
          const header=Array.from(paper.querySelectorAll('.print-element-text')).find(n=>n.textContent==='页眉');
          const footer=Array.from(paper.querySelectorAll('.print-element-text')).find(n=>n.textContent==='页脚');
          return {
            footer:(footer.getBoundingClientRect().top-y)*0.75,header:(header.getBoundingClientRect().top-y)*0.75,
            bottom:table?(table.getBoundingClientRect().bottom-y)*0.75:0,
            top:table?(table.getBoundingClientRect().top-y)*0.75:0,
            rows:Array.from(body?.rows||[],tr=>Array.from(tr.cells,c=>c.textContent)),
            spans:Array.from(body?.rows||[],tr=>Array.from(tr.cells,c=>c.rowSpan)),
            lanes:Array.from(paper.querySelectorAll('table.print-table'),el=>({
              rows:Array.from(el.tBodies[0].rows,tr=>[tr.cells[0].textContent,getComputedStyle(tr.cells[0]).color]),
              bottom:(el.getBoundingClientRect().bottom-y)*0.75,
              totals:Array.from(el.tFoot?.rows||[],tr=>[tr.dataset.summary,tr.cells[2]?.textContent]),
            })),
            summary:Array.from(table?.tFoot?.rows||[],tr=>[tr.dataset.summary,...Array.from(tr.cells,c=>c.textContent)]),
            heads:table?.tHead?.rows.length||0,number:paper.querySelector('.print-page-number')?.textContent,
            widths:Array.from(body?.rows[0]?.cells||[],c=>c.getBoundingClientRect().width),
            headBorder:head&&getComputedStyle(head).borderBottomColor,
            bodyBorder:cell&&getComputedStyle(cell).borderRightStyle,
            bodyBackground:cell&&getComputedStyle(cell).backgroundColor,headerColor:head&&getComputedStyle(head).color,
            codes:table?.querySelectorAll('svg, img[data-code]').length||0,
            textStroke:header&&getComputedStyle(header).borderLeftColor,
          };
        });
      };
      window.submit=async failure=>{
        const batches=[sample({count:1}),sample({count:15,huge:failure==='oversize'?4:-1,options:
          failure==='script'?{columns:[[{title:'日期',field:'date',dataType:'datetime',dateScript:'throw new Error("bad date")'}]]}:{} })];
        const groups=batches.map(({data,panel},i)=>({name:'单据'+i,category:'DOCUMENT',template:singlePage(panel),ids:[101+i],data:[data]}));
        const events=[];
        try{
          await printBusiness(groups,t,async()=>{
            const frame=document.querySelector('iframe[title="Print.Document"]');
            const sheets=frame.contentDocument.querySelectorAll('.sheet');
            events.push('ready:'+sheets.length);
            frame.contentWindow.print=()=>{events.push('print');frame.contentWindow.dispatchEvent(new Event('afterprint'))};
            if(failure==='commit')throw new Error('commit failed');
            events.push('record');
          });
        }catch(e){events.push(e.message)}
        return {events,leak:!!document.querySelector('iframe[title="Print.Document"]')};
      };
    `,
    },
    bundle: true,
    write: false,
  });
  browser = await chromium.launch({ channel: 'chrome' });
  page = await browser.newPage({ viewport: { width: 1260, height: 900 }, deviceScaleFactor: 1.25 });
  await page.route('**/*', (r) =>
    r.fulfill({ contentType: 'text/html', body: '<!doctype html><iframe width="1200" height="840"></iframe>' }),
  );
  await page.goto('http://printer.test/');
  await page.addScriptTag({ content: outputFiles[0].text });
});
after(async () => browser?.close());
const draw = (opts) => page.evaluate((settings) => window.draw(settings), opts);
function complete(pages, count = 23) {
  assert.deepEqual(
    pages.flatMap((p) => p.rows.map((row) => row[0])),
    Array.from({ length: count }, (_, i) => 'HJ' + (1000 + i)),
  );
  for (const p of pages) {
    assert.ok(p.bottom <= 520.02, '表格底部 ' + p.bottom + 'pt 侵入页脚');
    assert.ok(Math.abs(p.footer - 545) < 0.1);
    assert.ok(Math.abs(p.header - 27) < 0.1);
  }
}
test('明细分组和分栏后，行样式、页小计及超高行号仍按原记录计算', async () => {
  for (const direction of [undefined, 'horizontal']) {
    const settings = {
      subtotal: true,
      options: { groupFields: ['unit'], gridColumns: 2, gridColumnsDirection: direction, maxRows: 4 },
      columns: [
        { field: 'code', title: '物料', cellStyler: '(v,row,index)=>({color:index%2?"#ff0000":"#000000"})' },
        { field: 'unit', title: '分组', cellFormatter: '(v,row,index)=>String(index%2)' },
        { field: 'qty', title: '数量', tableSummary: 'sum', tableSummaryNumFormat: '2' },
        { field: 'name', title: '名称' },
      ],
    };
    const pages = await draw(settings);
    const result = [];
    for (const [i, { lanes }] of pages.entries()) {
      assert.equal(lanes.length, 2);
      assert.ok(lanes.every((l) => l.bottom <= 520.1 && l.rows.length <= 4));
      const items = direction
        ? lanes[0].rows.flatMap((row, j) => [row, lanes[1].rows[j]].filter(Boolean))
        : lanes.flatMap((l) => l.rows);
      const indices = items.map(([code, color]) => {
        const index = Number(code.slice(2)) - 1000;
        assert.equal(color, index % 2 ? 'rgb(255, 0, 0)' : 'rgb(0, 0, 0)');
        return index;
      });
      result.push(...indices);
      const summary = lanes.flatMap((l) => l.totals);
      const expected = [['subtotal', indices.reduce((n, j) => n + j + 0.2, 0).toFixed(2)]];
      if (i === pages.length - 1) expected.push(['total', '257.60']);
      assert.deepEqual(summary, expected);
    }
    assert.deepEqual(
      result,
      Array.from({ length: 23 }, (_, i) => i).sort((a, b) => (a % 2) - (b % 2)),
    );
    await assert.rejects(draw({ ...settings, huge: 5 }), /Print.DetailRow 6.*Print.RowTooTall/);
  }
});
test('自定义汇总标题按纯文本打印一次，特殊字符不丢失', async () => {
  const pages = await draw({
    count: 1,
    subtotal: true,
    columns: [
      { field: 'code', title: '物料', tableSummary: 'text', tableSummaryText: '合计 <A&B>' },
      { field: 'qty', title: '数量', tableSummary: 'sum' },
    ],
  });
  assert.deepEqual(pages[0].summary, [
    ['subtotal', 'Print.Subtotal', '0.2'],
    ['total', '合计 <A&B>', '0.2'],
  ]);
});
test('实际字号与多行物料名逐行测量，页眉页脚固定，合计仅在末页', async () => {
  for (const mode of ['screen', 'print']) {
    await page.emulateMedia({ media: mode });
    const pages = await draw({});
    assert.ok(pages.length > 1);
    complete(pages);
    assert.ok(pages.every((p) => p.heads === 1 && p.number));
    assert.deepEqual(
      pages.flatMap((p) => p.summary.map((r) => [r[0], r[4]])),
      [['total', '257.60']],
    );
    assert.equal(pages.at(-1).summary[0][0], 'total');
  }
});
test('每页小计和末页合计均留空间，原始数值参与计算，续页列宽不变', async () => {
  for (const repeat of ['first', 'none']) {
    const pages = await draw({ repeat, subtotal: true });
    complete(pages);
    pages.forEach((p, i) => {
      assert.equal(p.heads, repeat === 'first' && !i ? 1 : 0);
      assert.deepEqual(p.widths, pages[0].widths);
      assert.equal(p.summary.length, i === pages.length - 1 ? 2 : 1);
      assert.equal(p.summary[0][0], 'subtotal');
      assert.equal(p.summary[0][4], p.rows.reduce((a, r) => a + Number(r[3]), 0).toFixed(2));
    });
    assert.equal(pages.at(-1).summary[1][4], '257.60');
  }
});
test('第一页仅有少量空间时整行移至下一页，首页表头跟随明细', async () => {
  const pages = await draw({ firstTop: 514, count: 1, repeat: 'first' });
  complete(pages, 1);
  assert.equal(pages.length, 2);
  assert.equal(pages[0].rows.length, 0);
  assert.equal(pages[1].heads, 1);
});
test('表头、表体、单元格样式和独立边线应用到实际打印纸页', async () => {
  const pen = { width: 1.5, style: 'dashed', color: '#2468ab' };
  const [p] = await draw({
    count: 2,
    options: { tableHeaderColor: '#884400', borderEdges: { vertical: pen, header: pen } },
    columns: [
      { field: 'code', title: '编码', cellStyler: '() => ({backgroundColor:"#beeaff"})' },
      {
        field: 'qty',
        title: '数量',
        cellFormatter: 'value=>Number(value).toFixed(1)+" 件"',
        tableSummary: 'sum',
        tableSummaryNumFormat: 2,
      },
      { field: 'date', title: '日期', dataType: 'datetime', dateScript: '(value,p)=>p.weekYear+"-"+p.week' },
    ],
  });
  assert.equal(p.headerColor, 'rgb(136, 68, 0)');
  assert.equal(p.headBorder, 'rgb(36, 104, 171)');
  assert.equal(p.bodyBorder, 'dashed');
  assert.equal(p.bodyBackground, 'rgb(190, 234, 255)');
  assert.deepEqual(p.rows[0], ['HJ1000', '0.2 件', '2026-52']);
  assert.equal(p.summary[0][2], '1.40');
});
test('整批预排、记账、打印按序进行，失败不提交、不弹打印框、无残留', async () => {
  for (const mode of ['oversize', 'script', 'commit', 'ok']) {
    const { events, leak } = await page.evaluate((s) => window.submit(s), mode);
    assert.equal(leak, false);
    if (mode === 'oversize' || mode === 'script') {
      assert.equal(events.length, 1);
      assert.match(events[0], mode === 'oversize' ? /102.*Print.DetailRow 5.*Print.RowTooTall/ : /102.*bad date/);
    } else {
      assert.match(events[0], /^ready:[2-9]/);
      assert.deepEqual(events.slice(1), mode === 'commit' ? ['commit failed'] : ['record', 'print']);
    }
  }
});
test('表格序号连续，明细码图完整，码制不匹配时抛出实际行列，文字独立边线跨页保留', async () => {
  const columns = [
    { field: 'code', title: '编码' },
    { field: 'code', title: '二维码', tableTextType: 'qrcode', tableColumnHeight: 35 },
    { field: 'code', title: '条形码', tableTextType: 'barcode', tableColumnHeight: 18 },
    { title: '序号', tableTextType: 'sequence', cellFormatter: 'value=>"#"+value' },
  ];
  const data = await draw({
    columns,
    headerOptions: { borderEdges: { left: { style: 'solid', width: 2, color: '#204060' } } },
  });
  complete(data);
  assert.ok(data.every((page) => page.textStroke === 'rgb(32, 64, 96)'));
  assert.ok(data.every((page) => page.codes === page.rows.length * 2));
  assert.deepEqual(
    data.flatMap((p) => p.rows.map((r) => r[3])),
    Array.from({ length: 23 }, (_, i) => '#' + (i + 1)),
  );
  await assert.rejects(
    draw({
      count: 1,
      columns: [{ field: 'code', title: '商品条码', tableTextType: 'barcode', tableBarcodeMode: 'EAN13' }],
    }),
    /75.*Print.DetailRow 1.*商品条码.*Print.BadCode/,
  );
});
test('按数量降序后逐行生成 Data Matrix，续页不丢码值，明细与小计按同一顺序输出', async () => {
  const pages = await draw({
    subtotal: true,
    columns: [
      {
        field: 'code',
        title: '编码',
        tableTextType: 'qrcode',
        tableQRCodeType: 'datamatrix',
        showCodeTitle: true,
        tableColumnHeight: 41,
      },
      { field: 'qty', title: '数量', tableSort: 'desc', tableSummary: 'sum', tableSummaryNumFormat: 1 },
    ],
  });
  assert.ok(pages.length > 1);
  assert.deepEqual(
    pages.flatMap((p) => p.rows.map((r) => r[0])),
    Array.from({ length: 23 }, (_, i) => 'HJ' + (1022 - i)),
  );
  for (const p of pages) {
    assert.equal(p.codes, p.rows.length);
    assert.ok(p.bottom <= 520.1);
    assert.equal(p.summary[0][2], p.rows.reduce((n, row) => n + Number(row[1]), 0).toFixed(1));
  }
});

test('无明细时不生成虚假合计，限制行数和补空行仍只统计真实记录', async () => {
  const [empty] = await draw({ count: 0, subtotal: true });
  assert.deepEqual(empty.summary, []);
  assert.deepEqual(empty.rows, []);
  const filled = await draw({ count: 3, options: { maxRows: 2, autoCompletion: true } });
  assert.equal(filled.length, 2);
  assert.equal(filled[1].rows.length, 2);
  assert.equal(filled[1].summary[0][4], '3.60');
});
test('相同时刻按打印电脑时区拆分，纯日期不跨天', async () => {
  const client = await page.context().newCDPSession(page);
  try {
    for (const [timezoneId, localDay] of [
      ['Asia/Shanghai', '22'],
      ['America/Los_Angeles', '21'],
    ]) {
      await client.send('Emulation.setTimezoneOverride', { timezoneId });
      const result = await draw({
        count: 1,
        columns: [
          { field: 'date', dataType: 'datetime', format: 'dd' },
          { field: 'date', dataType: 'datetime', dateScript: '(value,parts)=>parts.day' },
        ],
        options: { formatter: '(title,rows)=>[rows[0],{date:"2026-12-21T17:00:00Z"}]' },
      });
      assert.deepEqual(result[0].rows, [
        ['22', '22'],
        [localDay, localDay],
      ]);
    }
  } finally {
    await client.send('Emulation.setTimezoneOverride', { timezoneId: '' });
    await client.detach();
  }
});

test('同页分组合并后保留序号和每一条数据，跨页重新显示组名，关闭合计不影响小计', async () => {
  const settings = {
    count: 11,
    subtotal: true,
    options: {
      maxRows: 4,
      groupFields: ['unit'],
      groupSequenceContinue: false,
      rowsColumnsMergeClean: true,
      tableFooterRepeat: 'no',
    },
    columns: [
      { field: 'code', title: '物料' },
      { field: 'unit', title: '分组', cellFormatter: '(v,row,index)=>index<6?"A":"B"' },
      { tableTextType: 'sequence', title: '序号' },
      { field: 'qty', title: '数量', tableSummary: 'sum', tableSummaryNumFormat: '2' },
    ],
  };
  const pages = await draw(settings);
  complete(pages, 11);
  assert.deepEqual(
    pages.map((p) => p.rows.length),
    [4, 4, 3],
  );
  assert.deepEqual(
    pages.map((p) => p.rows[0][1]),
    ['A', 'A', 'B'],
  );
  assert.deepEqual(
    pages.map((p) => p.spans[0][1]),
    [4, 2, 3],
  );
  assert.equal(pages[1].spans[2][1], 2);
  assert.deepEqual(
    pages.flatMap((p) => p.rows.map((row) => row.at(-2))),
    ['1', '2', '3', '4', '5', '6', '1', '2', '3', '4', '5'],
  );
  assert.deepEqual(
    pages.flatMap((p) => p.summary.map((r) => r[0])),
    ['subtotal', 'subtotal', 'subtotal'],
  );
  assert.deepEqual(
    pages.map((p) => p.summary[0].at(-1)),
    ['6.80', '22.80', '27.60'],
  );
});
test('页眉中的表格不能因为最大行数限制而静默漏印', async () => {
  await assert.rejects(draw({ firstTop: 40, options: { maxRows: 1 } }), /Print.MultiplePages/);
});
