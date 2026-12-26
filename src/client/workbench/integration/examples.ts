import type { Scene, PrintInput } from '../../../common/integration';

const string = JSON.stringify;
const quote = (s: string) => "'" + s.replaceAll("'", "'\\''") + "'";
const kotlin = (s: string) => string(s).replaceAll('$', '\\$');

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

/** 只生成无计次的 HTTP 示例，使用环境变量占位。Web 例子演示点击后进入正常业务打印。 */
export function examples(input: PrintInput, url: string, app: string) {
  const endpoint = new URL(url);
  if (app && app !== 'main') endpoint.searchParams.set('__appName', app);
  const { output, ...source } = input;
  const data = JSON.stringify(input, null, 2);
  const props = JSON.stringify(source);
  const ids = source.recordIds?.map((id) => kotlin(String(id))).join(', ');
  const request = source.recordIds
    ? 'records(' + kotlin(source.sceneCode) + ', listOf(' + ids + '))'
    : 'json(' + kotlin(source.sceneCode) + ', ' + kotlin(string(source.data)) + ')';
  const format = output?.format ?? 'png';
  const headers = ['Content-Type: application/json', 'Authorization: Bearer ${PLATFORM_TOKEN}'];
  const args = [
    quote(endpoint.href),
    ...headers.map((h, i) => '-H ' + (i === 1 ? '"' + h + '"' : quote(h))),
    '--data-binary ' + quote(data),
  ];
  const choice = source.templateCode ? ', templateCode = ' + kotlin(source.templateCode) : '';
  return {
    React: '<PrinterButton {...' + props + '} />',
    TypeScript: 'const printer = usePrinter();\nconst onClick = () => printer.print(' + props + ');',
    Kotlin: [
      'val request = PrintRequest.' + request,
      'val result = printer.render(request.copy(\n    output = Output("' +
        format +
        '", ' +
        (output?.dpi ?? 300) +
        ', "' +
        (output?.scope ?? 'sheet') +
        '")' +
        choice +
        '\n))',
      format === 'pdf'
        ? 'val pdf = result.files.single().bytes()'
        : 'for (file in result.files) {\n    val bitmap = file.bitmap()\n    // handleBitmap(bitmap)\n}',
    ].join('\n'),
    HTTP: ['POST ' + endpoint.href, ...headers, '', data].join('\n'),
    cURL: 'curl --fail-with-body -sS ' + args.join(' ' + String.fromCharCode(92) + '\n  '),
  };
}
