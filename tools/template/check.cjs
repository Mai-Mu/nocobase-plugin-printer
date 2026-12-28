#!/usr/bin/env node
// 共用前后端的 V1 语义校验。解压包使用编译产物，源码工作区使用项目已有的 esbuild。
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '../..');
const source = fs.existsSync(path.join(root, 'src/common/template-protocol.ts'));
const docs = path.join(root, 'docs');
const output = (data) => JSON.stringify(data, null, 2) + '\n';

function engine() {
  if (!source)
    return {
      ...require(path.join(root, 'dist/common/template-schema.js')),
      ...require(path.join(root, 'dist/common/template-protocol.js')),
      ...require(path.join(root, 'dist/common/design-model.js')),
    };
  const outfile = path.join(root, '.cache/template/check.cjs');
  require('esbuild').buildSync({
    stdin: {
      resolveDir: root,
      contents: [
        'export * from "./src/common/template-schema"',
        'export * from "./src/common/template-protocol"',
        'export * from "./src/common/design-model"',
      ].join('\n'),
      loader: 'ts',
    },
    bundle: true,
    platform: 'node',
    target: 'node18',
    outfile,
  });
  return require(outfile);
}
const name = (key) => 'Template' + key[0].toUpperCase() + key.slice(1);
function asType(rule) {
  if (rule.$ref) return name(rule.$ref.split('/').at(-1));
  if (rule.oneOf) return rule.oneOf.map(asType).join(' | ');
  if (rule.enum) return rule.enum.map((v) => JSON.stringify(v)).join(' | ');
  if (rule.type === 'array') {
    if (rule.minItems === rule.maxItems && rule.maxItems === 2)
      return '[' + asType(rule.items) + ',' + asType(rule.items) + ']';
    return 'Array<' + asType(rule.items) + '>';
  }
  if (rule.type === 'object') {
    if (!rule.properties)
      return 'Record<string,' + (rule.additionalProperties ? asType(rule.additionalProperties) : 'unknown') + '>';
    return (
      '{' +
      Object.entries(rule.properties)
        .map(([k, v]) => k + (rule.required?.includes(k) ? '' : '?') + ':' + asType(v))
        .join(';\n') +
      '}'
    );
  }
  if (rule.type === 'integer') return 'number';
  return rule.type;
}
async function generate(schema) {
  if (!source) throw Error('生成协议文件需要源码工作区。');
  const definitions = Object.entries(schema.definitions).map(
    ([key, rule]) => 'export type ' + name(key) + ' = ' + asType(rule) + ';',
  );
  const header =
    '// 自动生成。请修改 src/common/template-schema.ts 并运行 node tools/template/check.cjs --generate。\n// 几何量为 mm，字号、字距和行高为 pt。范围和跨字段约束请使用配套校验器。\n';
  const types = await require('prettier').format(
    header + definitions.join('\n') + '\nexport type TemplateV1 = ' + asType(schema) + ';\n',
    { parser: 'typescript', singleQuote: true, printWidth: 120, trailingComma: 'all' },
  );
  fs.writeFileSync(path.join(docs, 'template-v1.schema.json'), output(schema));
  fs.writeFileSync(path.join(docs, 'template-v1.d.ts'), types);
}
async function main() {
  const args = process.argv.slice(2);
  if (args.includes('--help')) {
    console.log(
      'node tools/template/check.cjs [文件.json ...]\n不带文件名时验证四套随包示例和协议正文，输出画板、元素与依赖字段。只做静态检查，不执行用户脚本。\n源码工作区可运行 --generate 同步 JSON Schema 和 TypeScript 类型。',
    );
    return;
  }
  const { templateSchema, validateTemplate, templateDependencies, openDesign, saveDesign, pageElements } = engine();
  if (args[0] === '--generate') {
    args.shift();
    await generate(templateSchema);
  }
  const files = args.map((file) => ({ file, read: () => fs.readFileSync(file, 'utf8') }));
  if (!files.length) {
    const published = JSON.parse(fs.readFileSync(path.join(docs, 'template-v1.schema.json'), 'utf8'));
    if (output(published) !== output(templateSchema)) throw Error('模板定义和发布的 Schema 不一致，请先同步。');
    for (const file of ['BOX_PRINT', 'DELIVERY_LABEL', 'DELIVERY_NOTE', 'MICRO_5X5']) {
      files.push({ file, read: () => fs.readFileSync(path.join(docs, 'examples', file + '.json'), 'utf8') });
    }
    const text = fs.readFileSync(path.join(docs, 'template-v1.md'), 'utf8');
    for (const [i, match] of [...text.matchAll(/\x60{3}json\s*([\s\S]*?)\x60{3}/g)].entries()) {
      files.push({ file: 'template-v1.md #' + (i + 1), read: () => match[1] });
    }
  }
  const results = [];
  for (const { file, read } of files) {
    try {
      const spec = validateTemplate(JSON.parse(read().replace(/^\uFEFF/, '')));
      const normalized = saveDesign(openDesign(spec));
      validateTemplate(normalized);
      const fields = templateDependencies(spec);
      if (JSON.stringify(templateDependencies(normalized)) !== JSON.stringify(fields))
        throw Error('重新保存后字段依赖发生变化');
      results.push({
        file,
        ok: true,
        pages: spec.pages.length,
        elements: spec.pages.reduce((n, p) => n + pageElements(p).length, 0),
        ...fields,
      });
    } catch (err) {
      results.push({ file, ok: false, reason: err.reason || err.message, ...(err.path && { path: err.path }) });
      process.exitCode = 1;
    }
  }
  process.stdout.write(output(results));
}
main().catch((err) => {
  console.error(err.message);
  process.exitCode = 1;
});
