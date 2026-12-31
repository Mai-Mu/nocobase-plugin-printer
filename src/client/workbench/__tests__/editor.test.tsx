import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import copy from 'copy-to-clipboard';
import Editor from '../Editor';
import type { Category } from '../../../common/contracts';
import { loadLayout } from '../../print/layout-derive';
import { blank } from '../../library-derive';
import type { LibraryAPI, Saved } from '../../library-derive';
import { drawSheets } from '../../print/sheets';

const { client, list } = vi.hoisted(() => {
  const list = vi.fn();
  return { list, client: { resource: () => ({ list }) } };
});
vi.mock('@nocobase/client', () => ({
  Plugin: class {},
  useAPIClient: () => client,
  useCurrentUserContext: () => ({}),
}));
vi.mock('../../locale', () => ({ useT: () => String }));
vi.mock('copy-to-clipboard', () => ({ default: vi.fn(() => true) }));
vi.mock('../../print/sheets', () => ({ labelRenderer: () => null, drawSheets: vi.fn(async () => ({})) }));
vi.mock('../../designer', () => ({
  Designer: ({ template, onChange, onLayoutLockChange }) => (
    <>
      <button onClick={() => onLayoutLockChange(true)}>锁定布局</button>
      <button
        onClick={() =>
          onChange({
            ...template,
            boards: [{ ...template.boards[0], width: template.boards[0].width === 100 ? 50 : 100 }],
          })
        }
      >
        调整画板
      </button>
    </>
  ),
}));

function mount(
  saved = true,
  options?: Record<string, unknown>,
  category: Category = 'LABEL',
  versioning: { record?: Partial<Saved>; api?: Partial<LibraryAPI> } = {},
) {
  const draft = blank('物料标签', category);
  draft.source.pages[0].elements.push({ id: 'code', type: 'text', width: 40, height: 8, value: { field: 'code' } });
  const record = {
    name: draft.name,
    code: 'TPL-01',
    category,
    id: 1,
    version: 1,
    updatedAt: '',
    template: draft.source,
    layout: options ? loadLayout(draft.source.pages[0], options) : undefined,
    ...versioning.record,
  };
  const write = vi.fn(async (_, values) => ({ ...record, ...values, version: 2 }));
  render(
    <Editor
      api={{ write, ...versioning.api } as unknown as LibraryAPI}
      settings={{
        types: [{ code: 'MAT', name: '物料', mode: 'DATABASE', sourceName: 'materials' }],
        models: [],
        mappings: [],
        templates: [],
      }}
      collections={[{ name: 'materials', title: '物料', fields: [{ value: 'code', type: 'string', label: '编码' }] }]}
      initial={saved ? { ...draft, record, source: record.template } : draft}
      onBack={vi.fn()}
    />,
  );
  return write;
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});
describe('设计器操作栏', () => {
  it('编辑画板不加载打印模块，按需加载失败后保留草稿并允许重试', async () => {
    const load = vi.fn(() => {
      throw new Error('network unavailable');
    });
    vi.doMock('../../print', load);
    try {
      mount();
      fireEvent.click(screen.getByText('调整画板'));
      expect(load).not.toHaveBeenCalled();
      fireEvent.click(screen.getByText('Print.Join'));
      expect(await screen.findByText('Print.Unavailable')).toBeTruthy();
      expect(load).toHaveBeenCalledTimes(1);
      expect(screen.getByRole('status').textContent).toBe('Unsaved');
    } finally {
      vi.doUnmock('../../print');
    }
    fireEvent.click(screen.getByText('Export.Trial'));
    expect(await screen.findByTitle('Print.Preview')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe('Unsaved');
  });

  it('导出使用当前未保存的画板，不保存草稿、不发布也不启动打印', async () => {
    const post = vi.fn();
    const download = vi.fn(() => new Promise<never>(() => {}));
    const write = mount(true, undefined, 'LABEL', { api: { download, post } });
    fireEvent.click(screen.getByText('调整画板'));
    fireEvent.click(screen.getByText('Export.Trial'));
    const button = (await screen.findByText('Export.PDF')).closest('button');
    await waitFor(() => expect(button.disabled).toBe(false));
    fireEvent.click(button);
    expect(download).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'trial',
        category: 'LABEL',
        copies: 1,
        data: [{}],
        template: { schemaVersion: 1, pages: [expect.objectContaining({ width: 50, height: 70 })] },
        output: { format: 'pdf', encoding: 'binary', scope: 'sheet' },
      }),
      expect.any(AbortSignal),
    );
    expect(screen.getByText('Print.Submit').closest('button').disabled).toBe(true);
    expect(post).not.toHaveBeenCalled();
    expect(write).not.toHaveBeenCalled();
    expect(screen.getByRole('status').textContent).toBe('Unsaved');
  });

  it('共享拼版仅有列数时不高亮，保存启用或关闭后同步拼版按钮和状态栏', async () => {
    const write = mount(true, { x: 5, y: 1, width: 500, height: 70 });
    const button = screen.getByText('Print.Join').closest('button');
    const background = button.style.backgroundColor;
    expect(button.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(button);
    fireEvent.click(await screen.findByRole('switch'));
    expect(button.getAttribute('aria-pressed')).toBe('false');
    const save = screen.getByText('Print.Save').closest('button');
    await waitFor(() => expect(save.disabled).toBe(false));
    fireEvent.click(save);
    await waitFor(() => expect(button.getAttribute('aria-pressed')).toBe('true'));
    expect(button.style.backgroundColor).not.toBe(background);
    expect(button.title).toBe('Print.Join 5 × 1');
    expect(screen.getByText(button.title)).toBeTruthy();
    fireEvent.click(button);
    fireEvent.click(await screen.findByRole('switch'));
    expect(button.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByText('Print.Save'));
    await waitFor(() => expect(button.getAttribute('aria-pressed')).toBe('false'));
    expect(button.style.backgroundColor).toBe(background);
    expect(screen.queryByText('Print.Join 5 × 1')).toBeNull();
    expect(write).toHaveBeenCalledTimes(2);
  });
  it('从共享设置读取已启用的拼版状态', () => {
    mount(true, { enabled: true, x: 5, y: 1, width: 500, height: 70 });
    expect(screen.getByTitle('Print.Join 5 × 1').getAttribute('aria-pressed')).toBe('true');
  });
  it('恢复历史版式不改变共享拼版，重新发布继续沿用当前配置', async () => {
    const post = vi.fn().mockImplementation(async (_, values) => ({ ...values, publishedVersion: 3, version: 2 }));
    mount(true, { enabled: true, x: 5, y: 1, width: 500, height: 70 }, 'LABEL', {
      record: { publishedVersion: 2, restoredFrom: 1, hasDraft: true, publishedTemplate: blank('V2').source },
      api: { post },
    });
    expect(screen.getByTitle('Print.Join 5 × 1').getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByText('Version.Publish'));
    expect((screen.getByLabelText('Version.Note') as HTMLTextAreaElement).value).toBe('Version.RestoredFrom');
    fireEvent.click(screen.getByText('Version.ConfirmPublish'));
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    expect(post.mock.calls[0][1]).not.toHaveProperty('layout');
  });
  it('单据即使带有共享拼版参数也不显示拼版入口和状态', () => {
    mount(true, { enabled: true, x: 5, y: 1, width: 500, height: 70 }, 'DOCUMENT');
    expect(screen.queryByText(/Print\.Join/)).toBeNull();
  });
  it('新模板标为未保存，点击试打印才加载预览', async () => {
    mount(false);
    expect(screen.getByRole('status').textContent).toBe('Unsaved');
    expect(screen.queryByRole('tab')).toBeNull();
    expect(screen.queryByText('Sample data')).toBeNull();
    expect(screen.queryByText('Load sample data')).toBeNull();
    fireEvent.click(screen.getByText('Export.Trial'));
    expect(await screen.findByText('Load sample data')).toBeTruthy();
    expect(screen.getByTitle('Print.Preview')).toBeTruthy();
  });
  it('多条样例自动逐条预览，切换范围或更换数据时重置页码和份数', async () => {
    const write = mount();
    fireEvent.click(screen.getByText('Export.Trial'));
    fireEvent.change(await screen.findByLabelText('Print.Quantity'), { target: { value: '3' } });
    fireEvent.click(screen.getByText('Load sample data'));
    const input = screen.getByRole('textbox', { name: 'Sample data' });
    fireEvent.change(input, { target: { value: '{' } });
    fireEvent.click(screen.getByText('Apply'));
    expect(screen.getByText(/Invalid JSON/)).toBeTruthy();
    fireEvent.change(input, { target: { value: '[]' } });
    fireEvent.click(screen.getByText('Apply'));
    expect(screen.getByText('No sample record to preview')).toBeTruthy();
    fireEvent.change(input, { target: { value: '[{"code":"X"},{"code":"Y"}]' } });
    fireEvent.click(screen.getByText('Apply'));
    const lastJob = () => vi.mocked(drawSheets).mock.calls.slice(-1)[0]?.[1];
    await waitFor(() => expect(lastJob()).toMatchObject({ rows: [{ code: 'X' }, { code: 'Y' }], count: 2 }));
    fireEvent.change(screen.getByLabelText('Print.Copies'), { target: { value: '2' } });
    fireEvent.click(screen.getByLabelText('Print.Next'));
    expect(screen.getByText('2 / 4')).toBeTruthy();
    fireEvent.click(screen.getByText('Print.FirstOnly'));
    fireEvent.change(screen.getByLabelText('Print.Quantity'), { target: { value: '3' } });
    await waitFor(() => expect(lastJob()).toMatchObject({ rows: [{ code: 'X' }], count: 3 }));
    expect(screen.getByText('1 / 3')).toBeTruthy();
    fireEvent.click(screen.getByText('Load sample data'));
    fireEvent.change(screen.getByLabelText('Sample data'), { target: { value: '[{"code":"A"},{"code":"B"}]' } });
    fireEvent.click(screen.getByText('Apply'));
    await waitFor(() => expect(lastJob()).toMatchObject({ rows: [{ code: 'A' }, { code: 'B' }], count: 2 }));
    fireEvent.click(screen.getByText('Load sample data'));
    fireEvent.change(screen.getByLabelText('Sample data'), { target: { value: '{"code":"SKU-A"}' } });
    fireEvent.click(screen.getByText('Apply'));
    await waitFor(() => expect(lastJob()).toMatchObject({ rows: [{ code: 'SKU-A' }], count: 1 }));
    expect(screen.queryByText('Print.FirstOnly')).toBeNull();
    expect(write).not.toHaveBeenCalled();
  });
  it('从业务表选七条直接预览，五列拼版两页，导出按原顺序传七条和一份', async () => {
    const records = Array.from({ length: 7 }, (_, i) => ({ id: i + 1, code: 'SKU-' + (i + 1) }));
    list.mockResolvedValueOnce({ data: { data: records, meta: { count: 7 } } });
    const download = vi.fn().mockImplementation(() => new Promise<never>(() => {}));
    const write = mount(true, { enabled: true, x: 5, y: 1, width: 500, height: 70 }, 'LABEL', {
      api: { download },
      record: { typeCode: 'MAT' },
    });
    fireEvent.click(screen.getByText('Export.Trial'));
    expect(((await screen.findByLabelText('Print.Quantity')) as HTMLInputElement).value).toBe('5');
    fireEvent.click(screen.getByText('Load sample data'));
    fireEvent.click(screen.getByText('选择业务数据'));
    for (const { code } of records) {
      const row = await screen.findByText(code);
      fireEvent.click(within(row.closest('tr')).getByRole('checkbox'));
    }
    fireEvent.click(screen.getByRole('button', { name: /载入所选.*7/ }));
    expect(screen.getByText('1 / 2')).toBeTruthy();
    fireEvent.click(screen.getByLabelText('Print.Next'));
    const button = screen.getByText('Export.PDF').closest('button');
    await waitFor(() => expect(button.disabled).toBe(false));
    const [, job, , , options] = vi.mocked(drawSheets).mock.calls.slice(-1)[0];
    expect(job).toMatchObject({ count: 7, pages: 2, rows: records });
    expect(options.page).toBe(1);
    fireEvent.click(button);
    expect(download.mock.calls[0][0]).toMatchObject({
      data: records,
      copies: 1,
      kind: 'trial',
      output: { format: 'pdf' },
    });
    expect(write).not.toHaveBeenCalled();
  });
  it('导入、复制和下载统一在模板 JSON 弹窗，应用后才更新画板', () => {
    const write = mount();
    expect(screen.queryByText('Export')).toBeNull();
    expect(screen.queryByText('Download TXT')).toBeNull();
    fireEvent.click(screen.getByText('Template JSON'));
    for (const label of ['Import JSON', 'Copy JSON', 'Download TXT', 'Apply']) {
      expect(screen.getByText(label).closest('button').disabled).toBe(false);
    }
    const input = screen.getByRole('textbox', { name: 'Template JSON' }) as HTMLTextAreaElement;
    const updated = JSON.parse(input.value);
    updated.pages[0].width = 82;
    fireEvent.change(input, { target: { value: JSON.stringify(updated) } });
    expect(screen.getByRole('status').textContent).toBe('Saved');
    fireEvent.click(screen.getByText('Apply'));
    expect(screen.getByRole('status').textContent).toBe('Unsaved');
    expect(write).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('Template JSON'));
    const reopened = screen.getByRole('textbox', { name: 'Template JSON' }) as HTMLTextAreaElement;
    expect(JSON.parse(reopened.value).pages[0].width).toBe(82);
  });
  it('复制模板编辑框中的单行 JSON，保留字符串内容，无效草稿不会覆盖剪贴板', () => {
    mount();
    fireEvent.click(screen.getByText('Template JSON'));
    const input = screen.getByRole('textbox', { name: 'Template JSON' });
    const next = blank('测试').source;
    next.variables = { notes: '首行\n  次行' };
    fireEvent.change(input, { target: { value: JSON.stringify(next, null, 2) } });
    fireEvent.click(screen.getByText('Copy JSON'));
    const text = vi.mocked(copy).mock.calls[0][0];
    expect(text).not.toMatch(/[\r\n]/);
    expect(JSON.parse(text)).toEqual(next);
    expect(screen.getByRole('status').textContent).toBe('Saved');
    fireEvent.change(input, { target: { value: '{}' } });
    fireEvent.click(screen.getByText('Copy JSON'));
    expect(screen.getByText('schemaVersion · Template.Version')).toBeTruthy();
    expect(copy).toHaveBeenCalledTimes(1);
  });
  it('锁定布局后可查看复制模板 JSON，禁止通过导入或应用变更画板', () => {
    mount();
    fireEvent.click(screen.getByText('锁定布局'));
    fireEvent.click(screen.getByText('Template JSON'));
    expect((screen.getByRole('textbox', { name: 'Template JSON' }) as HTMLTextAreaElement).readOnly).toBe(true);
    expect(screen.getByText('Import JSON').closest('button').disabled).toBe(true);
    expect(screen.getByText('Apply').closest('button').disabled).toBe(true);
    fireEvent.click(screen.getByText('Copy JSON'));
    expect(copy).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Download TXT').closest('button').disabled).toBe(false);
  });
  it('双击改名，Esc 取消，回车确认，保存成功后恢复已保存状态', async () => {
    const write = mount();
    const rename = () => {
      fireEvent.doubleClick(screen.getByText('物料标签'));
      const input = screen.getByLabelText('Template name');
      fireEvent.change(input, { target: { value: '  成品标签  ' } });
      return input;
    };
    fireEvent.keyDown(rename(), { key: 'Escape' });
    expect(screen.getByRole('status').textContent).toBe('Saved');
    fireEvent.keyDown(rename(), { key: 'Enter' });
    expect(screen.getByText('成品标签')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe('Unsaved');
    fireEvent.click(screen.getByText('Version.SaveDraft'));
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Saved'));
    expect(write).toHaveBeenCalledWith('update', expect.objectContaining({ name: '成品标签', version: 1, id: 1 }));
    fireEvent.click(screen.getByText('调整画板'));
    expect(screen.getByRole('status').textContent).toBe('Unsaved');
    fireEvent.click(screen.getByText('调整画板'));
    expect(screen.getByRole('status').textContent).toBe('Saved');
  });
});

describe('设计器模板设置', () => {
  it('只改设置就立即保存，保持原发布版本，画布仍为已保存', async () => {
    const write = mount(true, undefined, 'LABEL', { record: { publishedVersion: 4, enabled: true } });
    fireEvent.click(screen.getByText('模板设置'));
    fireEvent.change(screen.getByLabelText('Template name'), { target: { value: '新的标签名称' } });
    fireEvent.click(screen.getByRole('switch'));
    fireEvent.click(screen.getByText('Save'));
    await screen.findByText('Library.SettingsSaved');
    expect(write).toHaveBeenCalledTimes(1);
    expect(write).toHaveBeenCalledWith(
      'update',
      expect.objectContaining({ id: 1, version: 1, name: '新的标签名称', enabled: false }),
    );
    expect(write.mock.calls[0][1]).not.toHaveProperty('template');
    expect(write.mock.calls[0][1]).not.toHaveProperty('layout');
    expect(screen.getByText('新的标签名称')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe('Saved');
    expect(screen.getByText('Version.Publish').closest('button').disabled).toBe(true);
    fireEvent.click(screen.getByText('模板设置'));
    expect(screen.getByRole('switch').getAttribute('aria-checked')).toBe('false');
  });

  it('单独保存设置保留未保存的画布，之后保存草稿使用更新后的并发版本', async () => {
    const write = mount(true, undefined, 'LABEL', { record: { publishedVersion: 4 } });
    fireEvent.click(screen.getByText('调整画板'));
    fireEvent.click(screen.getByText('模板设置'));
    fireEvent.change(screen.getByLabelText('Template name'), { target: { value: '新名称' } });
    fireEvent.click(screen.getByText('Save'));
    await screen.findByText('Library.SettingsSaved');
    expect(write.mock.calls[0][1]).not.toHaveProperty('template');
    expect(screen.getByRole('status').textContent).toBe('Unsaved');
    fireEvent.click(screen.getByText('Version.SaveDraft'));
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Saved'));
    expect(write.mock.calls[1][1]).toMatchObject({ version: 2, name: '新名称', template: { pages: [{ width: 50 }] } });
  });

  it('新模板首次从设置保存为停用草稿，失败时保留输入并允许重试', async () => {
    const write = mount(false);
    write.mockRejectedValueOnce(new Error('编码重复'));
    fireEvent.click(screen.getByText('模板设置'));
    fireEvent.change(screen.getByLabelText('Template name'), { target: { value: '首次保存' } });
    expect(screen.getByLabelText('Library.FirstSave')).toBeTruthy();
    const save = screen
      .getByLabelText('Template name')
      .closest('.ant-drawer-content')
      .querySelector('button.ant-btn-primary');
    fireEvent.click(save);
    await screen.findByText('编码重复');
    expect((screen.getByLabelText('Template name') as HTMLInputElement).value).toBe('首次保存');
    fireEvent.click(save);
    await screen.findByText('Version.DraftSaved');
    expect(write).toHaveBeenLastCalledWith(
      'create',
      expect.objectContaining({
        name: '首次保存',
        enabled: false,
        template: expect.objectContaining({ pages: expect.any(Array) }),
      }),
    );
    expect(screen.getByRole('status').textContent).toBe('Saved');
    expect(screen.queryByLabelText('Library.FirstSave')).toBeNull();
  });

  it('设置保存发生冲突时保留编辑内容，明确重新载入才关闭抽屉', async () => {
    const write = vi
      .fn()
      .mockRejectedValue({ response: { status: 409, data: { errors: [{ message: '另一个人已修改' }] } } });
    const get = vi.fn().mockResolvedValue({
      id: 1,
      version: 3,
      name: '服务器版本',
      template: blank('服务器版本').source,
      publishedVersion: 1,
    });
    mount(true, undefined, 'LABEL', { record: { publishedVersion: 1 }, api: { write, get } });
    fireEvent.click(screen.getByText('调整画板'));
    fireEvent.click(screen.getByText('模板设置'));
    fireEvent.change(screen.getByLabelText('Template name'), { target: { value: '本机输入' } });
    fireEvent.click(screen.getByText('Save'));
    await screen.findByText('另一个人已修改');
    expect((screen.getByLabelText('Template name') as HTMLInputElement).value).toBe('本机输入');
    expect(get).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('Version.Reload'));
    await screen.findByText('服务器版本');
    expect(screen.queryByLabelText('Template name')).toBeNull();
    expect(screen.getByRole('status').textContent).toBe('Saved');
  });
});

describe('设计器版本管理', () => {
  it('未保存的模板可直接发布，首次启用需要手动勾选，不会夹带未保存的拼版', async () => {
    const post = vi.fn().mockImplementation(async (_, values) => ({
      ...values,
      id: 12,
      code: 'TPL-12',
      version: 1,
      publishedVersion: 1,
      enabled: values.enableOnPublish,
    }));
    const write = mount(false, { enabled: true, x: 5, y: 1, width: 500, height: 70 }, 'LABEL', { api: { post } });
    expect(screen.queryByLabelText('Version.Discard')).toBeNull();
    fireEvent.click(screen.getByText('Version.Publish'));
    const enable = screen.getByLabelText('Version.Enable') as HTMLInputElement;
    expect(enable.checked).toBe(false);
    expect((screen.getByLabelText('Version.Note') as HTMLTextAreaElement).value).toBe('Version.First');
    fireEvent.click(enable);
    fireEvent.click(screen.getByText('Version.ConfirmPublish'));
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Saved'));
    expect(post).toHaveBeenCalledWith(
      'publish',
      expect.objectContaining({
        id: undefined,
        version: undefined,
        category: 'LABEL',
        note: 'Version.First',
        template: expect.objectContaining({ schemaVersion: 1 }),
        enableOnPublish: true,
      }),
    );
    expect(post.mock.calls[0][1]).not.toHaveProperty('layout');
    expect(write).not.toHaveBeenCalled();
    expect(screen.getByText('Version.Publish').closest('button').disabled).toBe(true);
  });

  it('只改名称不能重复发布，修改版式后必须填写说明，直接提交未保存内容', async () => {
    const post = vi.fn().mockImplementation(async (_, values) => ({ ...values, publishedVersion: 3, version: 2 }));
    const write = mount(true, undefined, 'LABEL', {
      record: { publishedVersion: 2, enabled: true, typeCode: 'sku' },
      api: { post },
    });
    fireEvent.doubleClick(screen.getByText('物料标签'));
    const input = screen.getByLabelText('Template name');
    fireEvent.change(input, { target: { value: '物料新名称' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(screen.getByText('Version.Publish').closest('button').disabled).toBe(true);
    fireEvent.click(screen.getByText('调整画板'));
    fireEvent.click(screen.getByText('Version.Publish'));
    expect(screen.queryByLabelText('Version.Enable')).toBeNull();
    fireEvent.change(screen.getByLabelText('Version.Note'), { target: { value: '  ' } });
    expect(screen.getByText('Version.ConfirmPublish').closest('button').disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Version.Note'), { target: { value: '  适配小标签  ' } });
    fireEvent.click(screen.getByText('Version.ConfirmPublish'));
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Saved'));
    expect(write).not.toHaveBeenCalled();
    expect(post).toHaveBeenCalledWith(
      'publish',
      expect.objectContaining({
        id: 1,
        version: 1,
        name: '物料新名称',
        typeCode: 'sku',
        enabled: true,
        note: '适配小标签',
      }),
    );
    expect(post.mock.calls[0][1].template.pages[0].width).toBe(50);
    expect(screen.getByText('Version.Publish').closest('button').disabled).toBe(true);
  });

  it('发布校验覆盖非当前画板，空画板允许保存草稿', async () => {
    const first = blank('首张').source.pages[0];
    first.elements.push({ id: 'a', type: 'text', width: 30, height: 5, value: 'A', x: 0, y: 0 });
    const template = { schemaVersion: 1, pages: [first, blank('空白').source.pages[0]] };
    const write = mount(true, undefined, 'LABEL', { record: { template } });
    fireEvent.click(screen.getByText('Version.SaveDraft'));
    await screen.findByText('Version.DraftSaved');
    expect(write).toHaveBeenCalledWith('update', expect.objectContaining({ enabled: false, template }));
    fireEvent.click(screen.getByText('Version.Publish'));
    expect(screen.getByText(/2 · Version.EmptyPanel/)).toBeTruthy();
    expect(screen.getByText('Version.ConfirmPublish').closest('button').disabled).toBe(true);
  });

  it('恢复来源自动带入发布说明，放弃草稿二次确认后载入当前正式版', async () => {
    const publishedTemplate = blank('正式版').source;
    const post = vi.fn().mockResolvedValue({
      id: 1,
      version: 2,
      code: 'TPL-01',
      publishedVersion: 3,
      template: publishedTemplate,
      name: '物料标签',
    });
    mount(true, undefined, 'LABEL', {
      record: {
        publishedVersion: 3,
        hasDraft: true,
        publishedTemplate,
        restoredFrom: 1,
      },
      api: { post },
    });
    fireEvent.click(screen.getByText('Version.Publish'));
    expect((screen.getByLabelText('Version.Note') as HTMLTextAreaElement).value).toBe('Version.RestoredFrom');
    fireEvent.click(screen.getByText('Cancel'));
    fireEvent.click(screen.getByLabelText('Version.Discard'));
    expect(post).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByText('Version.Discard'));
    await screen.findByText('Version.Discarded');
    expect(post).toHaveBeenCalledWith('discardDraft', { id: 1, version: 1 });
    expect(screen.getByText('Version.Publish').closest('button').disabled).toBe(true);
    expect(screen.queryByLabelText('Version.Discard')).toBeNull();
  });

  it('并发冲突保留本机修改并提供复制，只有明确重新载入才替换画板', async () => {
    const write = vi
      .fn()
      .mockRejectedValue({ response: { status: 409, data: { errors: [{ message: '张三 · 15:20' }] } } });
    const get = vi.fn().mockResolvedValue({
      id: 1,
      version: 2,
      code: 'TPL-01',
      name: '新名称',
      template: blank('新名称').source,
      publishedVersion: 1,
    });
    mount(true, undefined, 'LABEL', { record: { publishedVersion: 1 }, api: { write, get } });
    fireEvent.click(screen.getByText('调整画板'));
    fireEvent.click(screen.getByText('Version.SaveDraft'));
    await screen.findByText('张三 · 15:20');
    expect(get).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('Copy JSON'));
    expect(JSON.parse(vi.mocked(copy).mock.calls[0][0]).pages[0].width).toBe(50);
    fireEvent.click(screen.getByText('Version.Reload'));
    await screen.findByText('新名称');
    expect(get).toHaveBeenCalledWith(1);
    expect(screen.getByRole('status').textContent).toBe('Saved');
  });
});
