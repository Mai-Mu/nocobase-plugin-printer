import { type McpIdentity, mcpServerName, mcpTokenEnv } from '../../../common/mcp-identity';

export function connectionExamples(baseUrl: string, appName: string | null, identity: McpIdentity) {
  const serverName = mcpServerName(identity);
  const variable = mcpTokenEnv(identity);
  const url = new URL(baseUrl);
  // 外部 Agent 不会自动带上 NocoBase 客户端的 X-App 请求头。
  if (appName && appName !== 'main') url.searchParams.set('__appName', appName);
  url.searchParams.set('printerTarget', serverName);
  const endpoint = url.href;
  return {
    endpoint,
    serverName,
    variable,
    codex: [
      '[mcp_servers.' + serverName + ']',
      'url = ' + JSON.stringify(endpoint),
      'bearer_token_env_var = "' + variable + '"',
      ...(identity.production ? ['default_tools_approval_mode = "prompt"'] : []),
    ].join('\n'),
    claude: JSON.stringify(
      {
        mcpServers: {
          [serverName]: {
            type: 'http',
            url: endpoint,
            headers: { Authorization: 'Bearer ${' + variable + '}' },
          },
        },
      },
      null,
      2,
    ),
  };
}

// 只保存当前管理页面的路由，丢弃登录参数、临时查询和普通锚点。
export function printerPageUrl(href: string) {
  const { origin, pathname, hash } = new URL(href);
  const route = hash.startsWith('#/') ? hash.slice(1).split(/[?#]/, 1)[0] : '';
  return origin + pathname + (route ? '#' + route : '');
}

function draftRoute(url: URL) {
  return url.hash.startsWith('#/') && !url.searchParams.has('printerDraft')
    ? new URL(url.origin + url.hash.slice(1))
    : url;
}

export function linkedTemplate(href: string, blockUid: string | undefined) {
  if (!blockUid) return;
  const value = draftRoute(new URL(href)).searchParams.get('printerDraft');
  if (!value) return;
  try {
    // 登录跳转只保留 redirect 中的首个参数，区块和模板编码必须一起传递。
    const pair = JSON.parse(value);
    if (!Array.isArray(pair) || pair.length !== 2 || pair[0] !== blockUid || typeof pair[1] !== 'string') return;
    const code = pair[1].trim();
    return code && code.length <= 120 ? code : undefined;
  } catch {
    return;
  }
}

export function consumeDraftLink(href: string, blockUid: string, code: string) {
  if (linkedTemplate(href, blockUid) !== code) return;
  const url = new URL(href);
  const route = draftRoute(url);
  const { pathname, search, hash } = route;
  route.searchParams.delete('printerDraft');
  if (route !== url) url.hash = route.pathname + route.search + route.hash;
  return { pathname, search, hash, nextSearch: route.search, href: url.href };
}
