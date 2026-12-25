// HiPrint 启动时会覆盖 window.$、QRCode 等全局变量。只在打印文档的隔离上下文运行它。
// 生成模块供开发和交付构建共用，避免依赖特定打包器对 ?raw 的处理。
const fs = require('node:fs');
const path = require('node:path');
const { Script } = require('node:vm');

async function beforeBuild() {
  const dir = path.join(__dirname, 'src/client/engine');
  if (!fs.existsSync(dir)) return;
  const result = await require('esbuild').build({
    absWorkingDir: __dirname,
    stdin: {
      contents: `
        const module = require('vue-plugin-hiprint');
        const lib = module.default?.hiprint ? module.default : module;
        lib.disAutoConnect();
        lib.hiprint.init({providers: [new lib.defaultElementTypeProvider()]});
        window.createLabel = (template, data, configure) => {
          const job = new lib.hiprint.PrintTemplate({template});
          configure?.(job.getPanel(0));
          return job.getHtml(data).get();
        };
      `,
      resolveDir: __dirname,
    },
    platform: 'browser',
    format: 'iife',
    write: false,
    bundle: true,
    minify: true,
    legalComments: 'inline',
  });
  const css = fs.readFileSync(require.resolve('vue-plugin-hiprint/dist/print-lock.css'), 'utf8');
  const js =
    '// prettier-ignore\nexport const printCss = ' +
    JSON.stringify(css) +
    ';\n// prettier-ignore\nexport const runtime = ' +
    JSON.stringify(result.outputFiles[0].text) +
    ';\n';
  const file = path.join(dir, 'runtime.generated.js');
  if (!fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== js) fs.writeFileSync(file, js);

  // 页面入口与前端共用同一份排版代码。Playwright 保持原目录结构，不打进网页或主服务。
  const bundle = (name, platform, entry, external = []) =>
    require('esbuild').build({
      absWorkingDir: __dirname,
      entryPoints: [entry],
      outfile: path.join(__dirname, '.cache/renderer', name),
      platform,
      format: platform === 'node' ? 'cjs' : 'iife',
      target: platform === 'node' ? 'node18' : 'es2020',
      bundle: true,
      minify: true,
      charset: 'utf8',
      legalComments: 'inline',
      external,
    });
  await Promise.all([
    bundle('page.js', 'browser', 'renderer/page.ts'),
    bundle('worker.cjs', 'node', 'renderer/worker.cjs', ['playwright-core']),
  ]);
}

// 压缩器可能成功输出无法解析的脚本。打包前检查所有前端分块，不执行其中的代码。
function afterBuild() {
  const output = path.join(__dirname, 'dist/server/renderer');
  fs.mkdirSync(output, { recursive: true });
  for (const name of ['page.js', 'worker.cjs']) {
    const file = path.join(__dirname, '.cache/renderer', name);
    new Script(fs.readFileSync(file, 'utf8'), { filename: name });
    fs.copyFileSync(file, path.join(output, name));
  }
  const dir = path.join(__dirname, 'dist/client');
  for (const file of fs.readdirSync(dir)) {
    if (!file.endsWith('.js')) continue;
    try {
      new Script(fs.readFileSync(path.join(dir, file), 'utf8'), { filename: file });
    } catch (error) {
      throw new Error(`打印插件前端脚本校验失败（${file}）${error.message}`);
    }
  }
}

module.exports = { beforeBuild, afterBuild };
// 交付包已带构建产物，安装时无需再加载 esbuild。
if (require.main === module && fs.existsSync(path.join(__dirname, 'src/client/engine')))
  beforeBuild().catch((err) => {
    console.error(err);
    process.exitCode = 1;
  });
