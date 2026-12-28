import { TemplateError } from './template-schema';

// 表头的每个格子只允许由一个标题覆盖。预先在模板校验和实际绘制中使用同一份网格计算。
export function columnPlan<T extends { rowspan?: number; colspan?: number }>(heads: T[][], at = 'columns') {
  const grid: T[][] = heads.map(() => []);
  function invalid(): never {
    throw new TemplateError(at, 'Template.Columns');
  }
  for (const [r, row] of heads.entries()) {
    let x = 0;
    for (const cell of row) {
      while (grid[r][x]) x++;
      const end = x + (cell.colspan || 1);
      const last = r + (cell.rowspan || 1);
      if (end > 512 || last > grid.length) invalid();
      for (let y = r; y < last; y++)
        for (let j = x; j < end; j++) {
          if (grid[y][j]) invalid();
          grid[y][j] = cell;
        }
      x = end;
    }
  }
  const width = grid[0]?.length;
  if (!width || grid.some((row) => row.length !== width || row.includes(undefined))) invalid();
  const leaves = grid[grid.length - 1];
  // 最底层的一列对应明细中的一个单元格。分组标题必须有相应数量的下层列。
  if (leaves.some((cell) => cell.colspan > 1)) invalid();
  return { heads, leaves };
}
