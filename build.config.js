// 前端和导出进程直接打包同一套排版代码。
const fs = require('node:fs');
const path = require('node:path');
const { Script } = require('node:vm');

async function beforeBuild() {
  const dir = path.join(__dirname, 'src/client/engine');
  if (!fs.existsSync(dir)) return;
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
