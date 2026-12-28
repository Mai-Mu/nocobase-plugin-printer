import type { Scene, PrintInput } from '../../../common/integration';

const quote = (s: string) => "'" + s.replaceAll("'", "'\\''") + "'";

export function sample(scene: Scene) {
  return JSON.stringify(
    Object.fromEntries(scene.dataFields.map((name) => [name, name === scene.copiesField ? 1 : 'DEMO'])),
    null,
    2,
  );
}

export function readExample(scene: Scene, records: boolean, text: string): PrintInput {
  if (!records) {
    const data = JSON.parse(text);
    if (
      !data ||
      typeof data !== 'object' ||
      (Array.isArray(data) && (!data.length || data.some((v) => !v || typeof v !== 'object' || Array.isArray(v))))
    )
      throw new Error('data');
    return { sceneCode: scene.code, data };
  }
  const ids = text
    .trim()
    .split(/[\s,，]+/)
    .filter(Boolean);
  if (!ids.length) throw new Error('ids');
  return { sceneCode: scene.code, recordIds: ids };
}

// 只接收可对外传递的业务参数。命令内联 JSON，便于直接粘贴到 Postman。
export function examples(input: PrintInput, url: string, app: string) {
  const endpoint = new URL(url);
  if (app && app !== 'main') endpoint.searchParams.set('__appName', app);
  const data = JSON.stringify(input, null, 2);
  const headers = ['Content-Type: application/json', 'X-Printer-API-Version: 1'];
  const auth = 'Authorization: Bearer $PLATFORM_TOKEN';
  const args = [
    'curl --request POST ' + quote(endpoint.href),
    ...headers.map((header) => '--header ' + quote(header)),
    '--header "' + auth + '"',
    // JSON 转义单引号，避免导入工具将 shell 的相邻引号误判为多个参数。
    '--data-raw ' + quote(data.replaceAll("'", '\\u0027')),
  ];
  return {
    HTTP: ['POST ' + endpoint.href, ...headers, auth, '', data].join('\n'),
    cURL: args.join(' ' + String.fromCharCode(92) + '\n  '),
  };
}
