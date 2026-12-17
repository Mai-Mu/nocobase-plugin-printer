import { newQuickJSWASMModuleFromVariant, type QuickJSSyncVariant } from 'quickjs-emscripten-core';

// 默认入口预打包过内嵌 WASM，宿主再次压缩时会生成非法转义。通过公开子路径加载原始单文件模块。
const variant: QuickJSSyncVariant = {
  type: 'sync',
  importFFI: () => import('@jitl/quickjs-singlefile-browser-release-sync/ffi').then((mod) => mod.QuickJSFFI),
  importModuleLoader: () =>
    import('@jitl/quickjs-singlefile-browser-release-sync/emscripten-module').then((mod) => mod.default),
};

let quickJS: ReturnType<typeof newQuickJSWASMModuleFromVariant>;

export async function runLabelFunction(
  source: string,
  parameters: string[],
  args: unknown[],
  t: (key: string) => string,
) {
  quickJS ??= newQuickJSWASMModuleFromVariant(variant);
  const vm = await quickJS;
  const code = `(() => {
    const source = ${JSON.stringify(source)};
    const names = ${JSON.stringify(parameters)};
    const args = JSON.parse(${JSON.stringify(JSON.stringify(args))});
    const stringify = JSON.stringify;
    const css = Object.create(null);
    const targetIndex = names.indexOf('target');
    if (targetIndex !== -1) {
      const target = {
        css(name, value) {
          if (name && typeof name === 'object') Object.assign(css, name);
          else if (typeof name === 'string' && arguments.length > 1) css[name] = value;
          else return css[name];
          return target;
        },
      };
      args[targetIndex] = Object.freeze(target);
    }
    const expression = source.trim().replace(/;\\s*$/, '');
    let callback;
    let isExpression = true;
    try {
      callback = new Function(...names, '"use strict"; return (' + expression + '\\n)');
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
      callback = new Function(...names, '"use strict";\\n' + source);
      isExpression = false;
    }
    let result = callback(...args);
    if (isExpression && typeof result === 'function') result = result(...args);
    if (result != null && typeof result.then === 'function') throw new TypeError(${JSON.stringify(
      t('Functions must return synchronously'),
    )});
    return stringify({ value: result, css });
  })()`;

  // 仅向独立虚拟机传递参数副本，限制每次调用的耗时、内存和栈。
  const deadline = performance.now() + 100;
  try {
    const result = vm.evalCode(code, {
      shouldInterrupt: () => performance.now() >= deadline,
      memoryLimitBytes: 16 * 1024 * 1024,
      maxStackSizeBytes: 512 * 1024,
    });
    return JSON.parse(String(result));
  } catch (error) {
    if (error?.message === 'interrupted') throw new Error(t('Function timed out Check loops or recursion'));
    throw error;
  }
}
