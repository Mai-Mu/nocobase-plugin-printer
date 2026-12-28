import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import Integration from '../integration';
import { examples, readExample } from '../integration/examples';
import type { Scene } from '../../../common/integration';

const copy = vi.fn((_text: string) => true);
vi.mock('copy-to-clipboard', () => ({ default: (input: string) => copy(input) }));
const request = vi.fn();
const post = vi.fn();
const debug = vi.fn();
vi.mock('@nocobase/client', () => ({
  Plugin: class {},
  useCompile: () => String,
  useApp: () => ({ getName: () => 'factory', getApiUrl: (path) => 'https://example.invalid/api/' + path }),
  useAPIClient: () => ({ request }),
}));
vi.mock('@orchisky/client-kit/client', () => ({ useKitTheme: () => ({}), Tag: ({ label }) => <span>{label}</span> }));
vi.mock('../../locale', () => ({ useT: () => String }));

const scene: Scene = {
  code: 'BOX',
  name: '装箱测试',
  typeCode: 'TYPE',
  collectionName: 'boxes',
  enabled: true,
  preview: true,
  previewFields: ['code'],
  printMode: 'auto',
  templateCodes: [],
  copies: 1,
  copiesField: '',
  count: true,
  scope: 'sheet',
  formats: ['png', 'pdf', 'html'],
  input: 'both',
  dataFields: ['code', 'name'],
  dpi: 300,
  revision: 2,
};
const start = (developer: boolean) =>
  render(
    <Integration
      developer={developer}
      api={{ post }}
      revision={1}
      onDebug={debug}
      settings={{
        types: [{ name: '装箱单', code: 'TYPE', sourceName: 'boxes', mode: 'DATABASE' }],
        templates: [],
        mappings: [],
        models: [],
      }}
      collections={[
        { name: '箱', title: '箱', fields: [] },
        { name: 'boxes', title: '纸箱', fields: [{ label: '编号', type: 'string', value: 'code' }] },
      ]}
    />,
  );

beforeEach(() => {
  post.mockImplementation(async (action: string, input: any) => {
    if (action === 'saveIntegration') return { item: input.item };
    if (action === 'integrationJobs')
      return {
        items: [
          {
            owner: 'user/3',
            jobId: 'JOB-01',
            status: 'completed',
            requestId: 'box-1',
            action: 'render',
            sceneCode: 'BOX',
            channel: 'api',
          },
        ],
        total: 1,
      };
    return { scenes: [scene] };
  });
  request.mockImplementation(async ({ url }) => ({
    data: {
      data: url.endsWith('match')
        ? { scene, matches: [{ code: 'T', name: '测试模板', count: 1, total: 1, publishedVersion: 5 }] }
        : {
            jobId: 'RENDER-TEST',
            files: [{ name: 'sample.png', base64: 'AQID' }],
            pages: [{ width: 10, height: 20, widthPx: 118, heightPx: 236 }],
            pageCount: 1,
            format: 'png',
            templates: [{ code: 'T', publishedVersion: 5 }],
            mimeType: 'image/png',
          },
    },
  }));
  vi.stubGlobal(
    'URL',
    Object.assign(class extends URL {}, { createObjectURL: () => 'blob:test', revokeObjectURL: vi.fn() }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it('场景列表可检索并跳转调试，编辑保存保留版本且无需配置渠道与角色', async () => {
  start(false);
  fireEvent.click(await screen.findByText('SDK.Debug'));
  expect(debug).toHaveBeenCalledWith('BOX');
  fireEvent.click(screen.getByText(/编\s*辑/));
  const dialog = await screen.findByRole('dialog');
  expect(within(dialog).queryByText('SDK.Channels')).toBeNull();
  expect(within(dialog).queryByText('SDK.Roles')).toBeNull();
  expect(within(dialog).queryByText('SDK.ScopeHint')).toBeNull();
  fireEvent.mouseEnter(within(dialog).getByText('SDK.Scope').querySelector('.ant-form-item-tooltip'));
  await screen.findByRole('tooltip');
  expect(screen.getByRole('tooltip').textContent).toContain('SDK.ScopeHint');
  const name = within(dialog).getByDisplayValue(scene.name);
  fireEvent.change(name, { target: { value: '装箱标签' } });
  fireEvent.click(within(dialog).getByText('Save'));
  await waitFor(
    () =>
      expect(post).toHaveBeenCalledWith(
        'saveIntegration',
        expect.objectContaining({
          kind: 'scene',
          item: expect.objectContaining({
            code: 'BOX',
            name: '装箱标签',
            revision: 2,
            collectionName: 'boxes',
            dataFields: scene.dataFields,
            formats: scene.formats,
          }),
        }),
      ),
    { timeout: 3000 },
  );
});

it('调试用平台身份，只发送 match 和 render，切换载荷清空旧结果和选版', async () => {
  start(true);
  const input = await screen.findByLabelText('SDK.RecordIds');
  fireEvent.change(input, { target: { value: '01，02' } });
  fireEvent.click(screen.getByText('SDK.Match'));
  await screen.findByText(/测试模板 · T/);
  fireEvent.click(screen.getByText('SDK.TestRender'));
  await screen.findByText('RENDER-TEST');
  expect(request.mock.calls.map((c) => c[0].url)).toEqual(['printerScene:match', 'printerScene:render']);
  expect(request.mock.calls[1][0].data).toMatchObject({
    sceneCode: 'BOX',
    revision: 2,
    debug: true,
    recordIds: ['01', '02'],
    output: { format: 'png', encoding: 'base64', dpi: 300 },
  });
  fireEvent.click(screen.getByText('cURL'));
  expect(screen.getByRole('tabpanel', { name: 'cURL' }).textContent).toContain('Authorization: Bearer $PLATFORM_TOKEN');
  expect(document.body.textContent).not.toContain('999999');
  fireEvent.click(screen.getByText('SDK.data'));
  expect(screen.queryByText('RENDER-TEST')).toBeNull();
  fireEvent.change(screen.getByLabelText('SDK.Payload'), { target: { value: '[null]' } });
  fireEvent.click(screen.getByText('SDK.TestRender'));
  await screen.findByText('SDK.InvalidJSON');
  expect(request).toHaveBeenCalledTimes(2);
});

it('开发者接入不再展示应用密钥，调用记录按页查询', async () => {
  start(true);
  fireEvent.click(await screen.findByText('SDK.Jobs'));
  expect(screen.queryByText('SDK.Apps')).toBeNull();
  await screen.findByText('JOB-01');
  expect(post).toHaveBeenCalledWith('integrationJobs', { page: 1, pageSize: 20, search: '' }, expect.any(AbortSignal));
});

it('生成的代码保留子应用、前导零和特殊字符，不写入调试标识与密钥', () => {
  expect(readExample(scene, true, '0001, 300  5')).toEqual({ sceneCode: 'BOX', recordIds: ['0001', '300', '5'] });
  const payload = {
    sceneCode: 'BOX',
    data: { code: "A'B $C" },
    templateCode: 'T',
    output: { format: 'png' as const, dpi: 203 as const },
  };
  const examplesForApp = examples(payload, 'https://example.invalid/api/printerApi:render', 'sub');
  expect(examplesForApp.HTTP).toContain('?__appName=sub');
  expect(examplesForApp.HTTP).toContain('Authorization: Bearer $PLATFORM_TOKEN');
  expect(examplesForApp.cURL).not.toContain('X-Printer-Key');
  expect(Object.keys(examplesForApp)).toEqual(['HTTP', 'cURL']);
  expect(examplesForApp.cURL).toContain('curl --request POST');
  const raw = examplesForApp.cURL.split("--data-raw '")[1].slice(0, -1);
  expect(raw).not.toContain("'");
  expect(JSON.parse(raw)).toEqual(payload);
});

it('复制当前 HTML 预览和正式提交示例，保留子应用与完整参数，不执行正式打印', async () => {
  start(true);
  fireEvent.change(await screen.findByLabelText('SDK.RecordIds'), { target: { value: '0001' } });
  fireEvent.click(screen.getByLabelText('HTML'));
  expect(screen.queryByLabelText('SDK.Dpi')).toBeNull();
  expect(screen.queryByRole('tab', { name: /React|Kotlin|TypeScript/ })).toBeNull();
  const copied = () => {
    fireEvent.click(screen.getByRole('button', { name: 'SDK.CopyCurl' }));
    const curl = copy.mock.calls.at(-1)[0];
    expect(curl).toContain('?__appName=factory');
    expect(curl).not.toContain('debug');
    return { curl, body: JSON.parse(curl.split("--data-raw '")[1].slice(0, -1)) };
  };
  const preview = copied();
  expect(preview.curl).toContain('printerApi:render');
  expect(preview.body).toEqual({
    sceneCode: 'BOX',
    recordIds: ['0001'],
    output: { format: 'html', encoding: 'base64', scope: 'sheet' },
  });
  fireEvent.click(screen.getByText('SDK.SubmitExample'));
  const submission = copied();
  expect(submission.curl).toContain('printerApi:submit');
  expect(submission.body).toEqual({ ...preview.body, requestId: expect.stringMatching(/^example-/) });
  fireEvent.click(screen.getByRole('button', { name: 'SDK.CopyHTTP' }));
  expect(copy.mock.calls.at(-1)[0]).toContain(submission.body.requestId);
  expect(request).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('SDK.TestRender'));
  await screen.findByText('RENDER-TEST');
  expect(request.mock.calls.map(([req]) => req.url)).toEqual(['printerScene:render']);
  expect(request.mock.calls[0][0].data).not.toHaveProperty('requestId');
});
