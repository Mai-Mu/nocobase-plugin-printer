// 在当前平台源码仓内生成独立的前端依赖包。宿主提供的 React、Ant Design、平台客户端一律外置。
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const { buildSync } = require('esbuild');
const tar = require('tar');

const meta = {
  name: '@orchisky/printer-sdk',
  version: '1.2.0',
  description: '面向平台二开页面的打印按钮和类型定义',
  main: './index.js',
  module: './index.mjs',
  types: './index.d.ts',
  sideEffects: false,
  private: true,
  peerDependencies: { '@nocobase/client': '1.x', antd: '5.x', react: '18.x' },
};
function build() {
  const dir = path.resolve(__dirname, '../../.cache/web');
  const out = path.join(dir, 'package');
  fs.mkdirSync(out, { recursive: true });
  const inputs = ['index.tsx', 'types.ts'].map((f) => path.join(__dirname, f));
  for (const [file, format] of [
    ['index.js', 'cjs'],
    ['index.mjs', 'esm'],
  ]) {
    buildSync({
      entryPoints: [inputs[0]],
      outfile: path.join(out, file),
      bundle: true,
      format,
      target: 'es2020',
      external: Object.keys(meta.peerDependencies),
      charset: 'utf8',
    });
  }
  // 声明从本次使用的类型直接生成，避免在插件和独立包中维护两份契约。
  const program = ts.createProgram(inputs, {
    declaration: true,
    emitDeclarationOnly: true,
    skipLibCheck: true,
    rootDir: __dirname,
    outDir: out,
    jsx: ts.JsxEmit.React,
    esModuleInterop: true,
    types: ['react'],
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2020,
  });
  const result = program.emit();
  if (result.emitSkipped || result.diagnostics.length)
    throw new Error(result.diagnostics.map((d) => d.messageText).join('\n'));
  fs.writeFileSync(path.join(out, 'package.json'), JSON.stringify(meta, null, 2) + '\n');
  const file = path.join(dir, 'orchisky-printer-sdk-' + meta.version + '.tgz');
  const files = ['index.js', 'index.mjs', 'types.d.ts', 'index.d.ts', 'package.json'];
  tar.c(
    { cwd: dir, sync: true, portable: true, gzip: true, file },
    files.map((f) => 'package/' + f),
  );
  console.log(file);
}
build();
