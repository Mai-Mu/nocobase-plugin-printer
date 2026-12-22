import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Canvas } from '../Canvas';
import { PaperSettings } from '../PaperSettings';
import { pageNumberText } from '../../engine/page-derive';

vi.mock('@nocobase/client', () => ({ Plugin: class {} }));
vi.mock('@orchisky/client-kit/client', () => ({ useKitTheme: () => ({}) }));
vi.mock('../../locale', () => ({
  useT: () => (key: string) =>
    ({
      'Paper.A4Portrait': 'A4 纵向',
      'Paper.A4Landscape': 'A4 横向',
      'Paper.PageOf': '第 ${paperNo} 页，共 ${paperCount} 页',
    })[key] || key,
}));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const panel = { width: 297, height: 210, printElements: [] };
describe('画板页码', () => {
  it('旋转后纸张仍标注 A4，预设可修改，错误占位符禁止应用', async () => {
    const onApply = vi.fn();
    render(<PaperSettings panel={panel} documentMode canContinue onCancel={vi.fn()} onApply={onApply} />);
    expect(screen.getByText('A4 横向 · 297 × 210 mm')).toBeTruthy();
    fireEvent.click(screen.getByText(/旋\s*转/));
    expect(screen.getByText('A4 纵向 · 210 × 297 mm')).toBeTruthy();
    fireEvent.click(screen.getByText('页码设置'));
    fireEvent.click(await screen.findByText('连续页码'));
    const field = screen.getByRole('combobox', { name: '页码格式' }) as HTMLInputElement;
    fireEvent.mouseDown(field);
    fireEvent.click(await screen.findByText('第 1 页，共 10 页'));
    expect(field.value).toBe('第 ${paperNo} 页，共 ${paperCount} 页');
    const apply = screen.getByRole('button', { name: /应\s*用/ }) as HTMLButtonElement;
    fireEvent.change(field, { target: { value: '${unknown}' } });
    expect(apply.disabled).toBe(true);
    fireEvent.change(field, { target: { value: 'P.${paperNo}' } });
    fireEvent.click(apply);
    expect(onApply.mock.calls[0][0]).toMatchObject({
      paperNumberFormat: 'P.${paperNo}',
      paperNumberDisabled: false,
      paperNumberContinue: true,
    });
  });

  it('显示开关独立于分界线，坐标 0 保留，标签默认不显示', () => {
    vi.stubGlobal(
      'ResizeObserver',
      vi.fn(() => ({ observe: vi.fn(), disconnect: vi.fn() })),
    );
    const props = {
      layoutLocked: false,
      guides: false,
      panel: { ...panel, paperNumberFormat: 'P.${paperNo}', paperNumberLeft: 0, paperNumberTop: 0 },
      scale: 1,
      selected: [],
      focusRef: React.createRef<HTMLDivElement>(),
      onPanelChange: vi.fn(),
      onScale: vi.fn(),
      onInsert: vi.fn(),
      onUpdate: vi.fn(),
      onSelect: vi.fn(),
      onKeyDown: vi.fn(),
    };
    const { rerender } = render(<Canvas {...props} documentMode />);
    const mark = screen.getByText('P.1');
    expect(mark.style.top).toBe('0pt');
    expect(mark.style.left).toBe('0pt');
    rerender(<Canvas {...props} documentMode panel={{ ...props.panel, paperNumberDisabled: true }} />);
    expect(screen.queryByText('P.1')).toBeNull();
    rerender(<Canvas {...props} documentMode={false} />);
    expect(screen.queryByText('P.1')).toBeNull();
    expect(pageNumberText(undefined, 2, 8)).toBe('2-8');
  });
});
