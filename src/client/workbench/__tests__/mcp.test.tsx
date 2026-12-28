import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { Request as FetchRequest } from 'node-fetch';
import { createBrowserRouter, createHashRouter } from 'react-router-dom';
import copy from 'copy-to-clipboard';
import { PrinterBlock } from '../PrinterBlock';
import { connectionExamples, consumeDraftLink, linkedTemplate, printerPageUrl } from '../mcp/connection';

const { client, resource, collectionManager, app } = vi.hoisted(() => {
  const resource = {
    settings: vi.fn(),
    list: vi.fn(),
    get: vi.fn(),
    mcpSettings: vi.fn(),
    mcpSaveIdentity: vi.fn(),
    mcpToggle: vi.fn(),
    mcpCreateKey: vi.fn(),
    mcpRevokeKey: vi.fn(),
  };
  return {
    resource,
    client: { resource: () => resource },
    collectionManager: { getCollections: () => [] },
    app: {
      getApiUrl: (suffix: string) => 'https://example.test/prefix/api/' + suffix,
      getName: () => null,
      router: { router: undefined as ReturnType<typeof createBrowserRouter> | undefined },
    },
  };
});
vi.mock('@nocobase/client', () => ({
  useAPIClient: () => client,
  useCurrentRoute: () => ({ schemaUid: 'page' }),
  useCurrentPageUid: () => 'page',
  useCollectionManager: () => collectionManager,
  useCompile: () => String,
  useApp: () => app,
}));
vi.mock('@formily/react', () => ({ useFieldSchema: () => ({ 'x-uid': 'block' }) }));
vi.mock('@orchisky/client-kit/client', () => ({
  SegmentedProvider: ({ children }) => <>{children}</>,
  useKitTheme: () => ({}),
  EmptyState: ({ title }) => <div>{title}</div>,
}));
vi.mock('../../actions/History', () => ({ History: () => null }));
vi.mock('../Catalog', () => ({ Catalog: () => null }));
vi.mock('../../locale', () => ({ useT: () => String }));
vi.mock('copy-to-clipboard', () => ({ default: vi.fn(() => true) }));
vi.mock('../Editor', () => ({
  default: ({ initial, onBack }) => <button onClick={onBack}>{initial.record.name}</button>,
}));

const reply = (data) => ({ data: { data } });
const endpoint = 'https://example.test/prefix/api/printer:mcp';
const identity = {
  customerName: '甲厂',
  customerCode: 'acme',
  environmentName: '测试',
  environmentCode: 'test',
  production: false,
};
const examples = connectionExamples(endpoint, null, identity);
const key = { id: '3', name: '办公室', createdAt: '2026-12-22T01:23:45Z' };

function mount(root = false) {
  resource.settings.mockResolvedValue(
    reply({ templates: [], types: [], models: [], mappings: [], canManageMcp: root }),
  );
  resource.list.mockResolvedValue({ data: { data: [], meta: { count: 0 } } });
  resource.mcpSettings.mockResolvedValue(reply({ enabled: false, keys: [], identity }));
  resource.mcpSaveIdentity.mockImplementation(async ({ values }) => reply({ identity: values }));
  return render(<PrinterBlock />);
}

function editIdentity(key: string, value: string) {
  fireEvent.change(screen.getByLabelText('MCP.' + key), { target: { value } });
}

afterEach(() => {
  cleanup();
  app.router.router?.dispose();
  app.router.router = undefined;
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
  vi.clearAllMocks();
});

describe('MCP 连接与模板链接', () => {
  const query = '?' + new URLSearchParams({ printerDraft: JSON.stringify(['block', 'TPL-001']) });

  it('配置仅引用密钥环境变量，保留宿主接口前缀', () => {
    const { codex, claude } = examples;
    expect(codex).toContain('[mcp_servers.orchisky_printer_acme_test]');
    expect(codex).toContain('url = "' + endpoint + '?printerTarget=orchisky_printer_acme_test"');
    expect(codex).toContain('bearer_token_env_var = "ORCHISKY_PRINTER_ACME_TEST_TOKEN"');
    expect(codex).not.toContain('default_tools_approval_mode');
    expect(JSON.parse(claude).mcpServers.orchisky_printer_acme_test).toEqual({
      type: 'http',
      url: examples.endpoint,
      headers: { Authorization: 'Bearer ${ORCHISKY_PRINTER_ACME_TEST_TOKEN}' },
    });
  });

  it('不同客户和环境各用独立配置，保留网关子应用，生产环境要求 Codex 确认', () => {
    expect(connectionExamples(endpoint, 'main', identity)).toEqual(examples);
    const other = connectionExamples(endpoint, 'plant-1', { ...identity, customerCode: 'beta' });
    expect(other.endpoint).toBe(endpoint + '?__appName=plant-1&printerTarget=orchisky_printer_beta_test');
    expect(other.variable).toBe('ORCHISKY_PRINTER_BETA_TEST_TOKEN');
    expect(other.codex).toContain(other.endpoint);
    expect(JSON.parse(other.claude).mcpServers.orchisky_printer_beta_test.url).toBe(other.endpoint);
    const production = connectionExamples(endpoint, null, { ...identity, environmentCode: 'prod', production: true });
    expect(production.serverName).toBe('orchisky_printer_acme_prod');
    expect(production.variable).toBe('ORCHISKY_PRINTER_ACME_PROD_TOKEN');
    expect(production.codex).toContain('default_tools_approval_mode = "prompt"');
  });

  it('仅保留页面路径，兼容 hash 路由，忽略其他区块的链接', () => {
    const page = 'https://example.test/prefix/';
    expect(printerPageUrl(page + 'admin/p?key=1#title')).toBe(page + 'admin/p');
    expect(printerPageUrl(page + '?key=1#/admin/p' + query)).toBe(page + '#/admin/p');
    expect(linkedTemplate(page + query + '#/admin/p', 'block')).toBe('TPL-001');
    expect(linkedTemplate(page + '#/admin/p' + query, 'block')).toBe('TPL-001');
    expect(linkedTemplate(page + query, 'other')).toBeUndefined();
    expect(linkedTemplate(page + query, undefined)).toBeUndefined();
    expect(linkedTemplate(page + '?printerDraft=invalid', 'block')).toBeUndefined();
    expect(consumeDraftLink(page + query, 'block', 'TPL-002')).toBeUndefined();
    expect(consumeDraftLink(page + query, 'other', 'TPL-001')).toBeUndefined();
    const returnPath = new URLSearchParams('redirect=/admin/p' + query).get('redirect');
    expect(linkedTemplate(page + returnPath, 'block')).toBe('TPL-001');
  });

  it('没有管理权限时不显示页签，不取密钥', async () => {
    mount();
    await screen.findByText('No templates yet');
    expect(screen.queryByText('MCP.Settings')).toBeNull();
    expect(resource.mcpSettings).not.toHaveBeenCalled();
  });

  it('从区块链接直达未在当前页的草稿，关闭后刷新和切换页签不再打开', async () => {
    window.history.replaceState({ page: 1 }, '', '/page' + query + '&filter=1#detail');
    resource.get.mockResolvedValue(
      reply({
        id: 20,
        name: '查看草稿',
        code: 'TPL-001',
        enabled: false,
        template: { schemaVersion: 1, pages: [{ width: 50, height: 30, elements: [] }] },
      }),
    );
    const view = mount();
    fireEvent.click(await screen.findByText('查看草稿'));
    expect(resource.get.mock.calls[0][0]).toEqual({ pageUid: 'page', blockUid: 'block', code: 'TPL-001' });
    await waitFor(() => expect(screen.queryByText('查看草稿')).toBeNull());
    fireEvent.click(screen.getByLabelText('Refresh'));
    fireEvent.click(screen.getByText('打印记录'));
    fireEvent.click(screen.getByText('Template library'));
    await screen.findByText('No templates yet');
    expect(window.location.search + window.location.hash).toBe('?filter=1#detail');
    expect(window.history.state).toEqual({ page: 1 });
    view.unmount();
    mount();
    await screen.findByText('No templates yet');
    expect(resource.get).toHaveBeenCalledTimes(1);
  });

  it.each(['browser', 'hash'])('同步清理 %s 路由中的草稿参数，保留前缀、筛选条件和锚点', async (mode) => {
    // Node 24 的内置 Request 不接受 jsdom 的 AbortSignal。
    vi.stubGlobal('Request', FetchRequest);
    const prefix = mode === 'hash' ? '/?lang=zh#' : '';
    const route = '/prefix/admin/page';
    const filter = '&filter=1#detail';
    window.history.replaceState({ usr: { page: 1 } }, '', prefix + route + query + filter);
    const create = mode === 'hash' ? createHashRouter : createBrowserRouter;
    const router = create([{ path: '*' }], { basename: '/prefix' });
    app.router.router = router;
    resource.get.mockResolvedValue(
      reply({
        id: 20,
        name: '草稿直达',
        code: 'TPL-001',
        enabled: false,
        template: { schemaVersion: 1, pages: [{ width: 50, height: 30, elements: [] }] },
      }),
    );
    mount();
    await screen.findByText('草稿直达');
    await waitFor(() => expect(router.state.location.search).toBe('?filter=1'));
    expect(router.state.historyAction).toBe('REPLACE');
    expect(router.state.location.state).toEqual({ page: 1 });
    expect(window.location.href).toBe(window.location.origin + prefix + route + '?filter=1#detail');
    expect(resource.get).toHaveBeenCalledTimes(1);
  });

  it.each([false, true])('开关状态为 %s 时都可首次保存，保存前无法启用、发密钥或复制地址', async (enabled) => {
    mount(true);
    resource.mcpSettings.mockResolvedValue(reply({ enabled, keys: [], identity: null }));
    fireEvent.click(await screen.findByText('MCP.Settings'));
    const save = (await screen.findByText('MCP.SaveIdentity')).closest('button');
    const create = screen.getByText('MCP.Create').closest('button');
    const service = screen.getByRole('switch') as HTMLButtonElement;
    const production = screen.getByRole('checkbox') as HTMLInputElement;
    expect(service.disabled).toBe(!enabled);
    expect(create.disabled).toBe(true);
    expect(screen.queryByText('MCP.CopyConfig')).toBeNull();
    expect(screen.queryByText('MCP.CopyUrl')).toBeNull();
    editIdentity('CustomerName', ' 甲厂 ');
    editIdentity('CustomerCode', '1_invalid');
    editIdentity('EnvironmentName', '线上');
    editIdentity('EnvironmentCode', 'test');
    expect(screen.getByText('MCP.IdentityInvalid')).toBeTruthy();
    expect(save.disabled).toBe(true);
    expect(production.checked).toBe(true);
    expect(production.disabled).toBe(true);
    editIdentity('CustomerCode', 'ACME');
    editIdentity('EnvironmentName', '测试');
    expect(production.disabled).toBe(false);
    expect(production.checked).toBe(false);
    fireEvent.click(production);
    expect(production.checked).toBe(true);
    fireEvent.click(production);
    editIdentity('EnvironmentCode', 'PROD');
    expect(production.disabled).toBe(true);
    expect(production.checked).toBe(true);
    const target = { ...identity, environmentCode: 'prod', production: true };
    resource.mcpSettings.mockResolvedValue(reply({ enabled, keys: [], identity: target }));
    fireEvent.click(save);
    const config = (await screen.findByText('MCP.CopyConfig')).closest('button');
    await waitFor(() => expect(config.disabled).toBe(false));
    expect(resource.mcpSaveIdentity.mock.calls[0][0].values).toEqual(target);
    expect(service.disabled).toBe(false);
    expect(create.disabled).toBe(!enabled);
    fireEvent.click(config);
    expect(copy).toHaveBeenLastCalledWith(connectionExamples(endpoint, null, target).codex);
  });

  it('服务开启时只允许改名称，未保存前不暴露连接信息，取消后恢复已保存的配置', async () => {
    mount(true);
    resource.mcpSettings.mockResolvedValue(reply({ enabled: true, keys: [key], identity }));
    fireEvent.click(await screen.findByText('MCP.Settings'));
    const save = (await screen.findByText('MCP.SaveIdentity')).closest('button');
    const create = screen.getByText('MCP.Create').closest('button');
    fireEvent.click(screen.getByRole('checkbox'));
    expect(save.disabled).toBe(true);
    expect(screen.getByText('MCP.IdentityLocked')).toBeTruthy();
    expect(create.disabled).toBe(true);
    expect(screen.queryByText('MCP.CopyUrl')).toBeNull();
    expect(screen.queryByText('MCP.CopyConfig')).toBeNull();
    fireEvent.click(screen.getByText('Cancel'));
    expect(screen.getByDisplayValue(examples.endpoint)).toBeTruthy();
    editIdentity('CustomerName', '甲厂新名称');
    expect(save.disabled).toBe(false);
    expect(screen.getByText('MCP.Unsaved')).toBeTruthy();
    expect(screen.getByText('甲厂 (acme)')).toBeTruthy();
    const renamed = { ...identity, customerName: '甲厂新名称' };
    resource.mcpSettings.mockResolvedValue(reply({ enabled: true, keys: [key], identity: renamed }));
    fireEvent.click(save);
    await screen.findByText('甲厂新名称 (acme)');
    expect(resource.mcpSaveIdentity.mock.calls[0][0].values).toEqual(renamed);
    expect(screen.getByDisplayValue(examples.endpoint)).toBeTruthy();
  });

  it('更改编码先关闭服务并撤销密钥，重新加载后保留尚未保存的编辑', async () => {
    mount(true);
    resource.mcpSettings.mockResolvedValue(reply({ enabled: true, keys: [key], identity }));
    resource.mcpToggle.mockResolvedValue(reply({ enabled: false }));
    resource.mcpRevokeKey.mockResolvedValue(reply({ id: key.id }));
    fireEvent.click(await screen.findByText('MCP.Settings'));
    const save = (await screen.findByText('MCP.SaveIdentity')).closest('button');
    const service = screen.getByRole('switch') as HTMLButtonElement;
    editIdentity('EnvironmentCode', 'uat');
    expect(save.disabled).toBe(true);
    expect(service.disabled).toBe(false);
    resource.mcpSettings.mockResolvedValue(reply({ enabled: false, keys: [key], identity }));
    fireEvent.click(service);
    await screen.findByLabelText('MCP.Disabled');
    expect(save.disabled).toBe(true);
    expect(service.disabled).toBe(true);
    fireEvent.click(screen.getByText('MCP.Revoke'));
    await screen.findByText('MCP.RevokeConfirm');
    resource.mcpSettings.mockResolvedValue(reply({ enabled: false, keys: [], identity }));
    fireEvent.click(screen.getAllByText('MCP.Revoke').at(-1));
    await waitFor(() => expect(save.disabled).toBe(false));
    expect(screen.getByDisplayValue('uat')).toBeTruthy();
    const target = { ...identity, environmentCode: 'uat' };
    resource.mcpSettings.mockResolvedValue(reply({ enabled: false, keys: [], identity: target }));
    fireEvent.click(save);
    await screen.findByDisplayValue(connectionExamples(endpoint, null, target).endpoint);
    expect(resource.mcpSaveIdentity.mock.calls[0][0].values).toEqual(target);
  });

  it('开启后才能生成个人密钥，明文只出现一次，复制的连接配置不包含密钥，支持逐把撤销', async () => {
    window.history.replaceState(null, '', '/prefix/admin/p?temp=1#detail');
    mount(true);
    const token = 'test-once-only';
    resource.mcpCreateKey.mockResolvedValue(reply({ ...key, token }));
    resource.mcpToggle.mockResolvedValue(reply({ enabled: true }));
    resource.mcpRevokeKey.mockResolvedValue(reply({ id: key.id }));
    fireEvent.click(await screen.findByText('MCP.Settings'));
    const create = (await screen.findByText('MCP.Create')).closest('button');
    expect(create.disabled).toBe(true);
    expect(screen.getByDisplayValue(examples.endpoint)).toBeTruthy();
    resource.mcpSettings.mockResolvedValue(reply({ enabled: true, keys: [], identity }));
    fireEvent.click(screen.getByRole('switch'));
    await waitFor(() => expect(create.disabled).toBe(false));
    expect(resource.mcpToggle.mock.calls[0][0].values).toEqual({ enabled: true });
    fireEvent.click(create);
    const dialog = within(await screen.findByRole('dialog'));
    fireEvent.change(dialog.getByLabelText('MCP.KeyName'), { target: { value: ' 办公室 ' } });
    resource.mcpSettings.mockResolvedValue(reply({ enabled: true, keys: [key], identity }));
    fireEvent.click(dialog.getByText('MCP.Create', { selector: 'button span' }));
    await dialog.findByText(token);
    expect(resource.mcpCreateKey.mock.calls[0][0].values).toEqual({
      name: '办公室',
      pageUrl: window.location.origin + '/prefix/admin/p',
    });
    fireEvent.click(dialog.getByText('MCP.CopyKey'));
    expect(copy).toHaveBeenLastCalledWith(token);
    fireEvent.click(dialog.getByText('MCP.Saved'));
    expect(screen.queryByText(token)).toBeNull();
    await screen.findByText(key.name);
    fireEvent.click(screen.getByText('MCP.CopyConfig'));
    expect(copy).toHaveBeenLastCalledWith(examples.codex);
    fireEvent.click(screen.getByText('MCP.Revoke'));
    await screen.findByText('MCP.RevokeConfirm');
    resource.mcpSettings.mockResolvedValue(reply({ enabled: true, keys: [], identity }));
    fireEvent.click(screen.getAllByText('MCP.Revoke').at(-1));
    await waitFor(() => expect(resource.mcpRevokeKey).toHaveBeenCalledTimes(1));
    expect(resource.mcpRevokeKey.mock.calls[0][0].values).toEqual({ id: '3' });
    await waitFor(() => expect(screen.queryByText(key.name)).toBeNull());
  }, 15000);
});
