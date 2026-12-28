import { describe, expect, it, vi } from 'vitest';
import type { PrintGroup } from '../../../common/contracts';
import { printRuns } from '../business';
import { defaults, printJob, pageRange } from '../layout-derive';
import { paginate } from '../sheets';

vi.mock('../../engine/print-css', () => ({ default: '' }));
vi.mock('../../engine/render-label', () => ({ renderLabel: vi.fn() }));

const t = (key: string) => key;
const mini = { width: 5, height: 5, elements: [{ id: 'a', type: 'text', width: 5, height: 5, value: 'QR' }] };
const sheet = { ...mini, width: 210, height: 297 };
const records = Array.from({ length: 6 }, (_, i) => ({ qr: 'Q' + i }));
const group: PrintGroup = {
  code: 'MINI',
  name: 'Mini',
  category: 'LABEL',
  data: records,
  template: { schemaVersion: 1, pages: [mini] },
  layout: { ...defaults(mini), enabled: true },
};

describe('业务打印分组', () => {
  it('每组独立排版，补打任意明细均从第一个格子开始，不与上一模板拼接', () => {
    const [first, second] = [group, { ...group, code: 'B', data: records.slice(3, 5) }].flatMap((item) =>
      printRuns(item, t),
    );
    expect(first.job.pages).toBe(2);
    expect(pageRange(first.job, 1)).toEqual({ start: 5, end: 6 });
    expect(second.job.pages).toBe(1);
    expect(second.job.rows).toEqual([{ qr: 'Q3' }, { qr: 'Q4' }]);
    expect(second.job.plan.position(0)).toMatchObject({ left: 1, row: 0, col: 0, page: 0 });
  });
  it('单据逐条打印整份画板，不沿用标签拼版', () => {
    const runs = printRuns(
      {
        ...group,
        category: 'DOCUMENT',
        template: {
          schemaVersion: 1,
          pages: [sheet, { ...sheet, width: 100, elements: [{ ...mini.elements[0], id: 'b' }] }],
        },
        data: records.slice(0, 2),
      },
      t,
    );
    expect(runs.map((run) => [run.job.rows[0].qr, run.job.plan.width, run.job.plan.joined])).toEqual([
      ['Q0', 210, false],
      ['Q0', 100, false],
      ['Q1', 210, false],
      ['Q1', 100, false],
    ]);
  });
  it('按引擎实际页数展开每条记录，重复整组时不重复执行函数', async () => {
    const [run] = printRuns({ ...group, category: 'DOCUMENT', template: { schemaVersion: 1, pages: [sheet] } }, t);
    const rows = records.slice(0, 2);
    const source = printJob(run.job.plan, 'batch', rows, 2, t);
    const pages = vi.fn().mockResolvedValueOnce([{}, {}, {}]).mockResolvedValueOnce([{}]);
    const job = await paginate(source, Object.assign(run.render, { pages }), new AbortController().signal);
    expect(pages).toHaveBeenCalledTimes(2);
    expect(job.pages).toBe(8);
    expect(job.documents.map((p) => [p.row.qr, p.subpage])).toEqual([
      ['Q0', 0],
      ['Q0', 1],
      ['Q0', 2],
      ['Q1', 0],
    ]);
  });
});
