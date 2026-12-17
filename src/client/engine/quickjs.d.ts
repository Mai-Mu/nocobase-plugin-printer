// 宿主的 Node 模块解析模式无法读取 package.json 的 exports 子路径类型。
declare module '@jitl/quickjs-singlefile-browser-release-sync/ffi' {
  import type { QuickJSSyncVariant } from 'quickjs-emscripten-core';
  export const QuickJSFFI: Awaited<ReturnType<QuickJSSyncVariant['importFFI']>>;
}

declare module '@jitl/quickjs-singlefile-browser-release-sync/emscripten-module' {
  import type { QuickJSSyncVariant } from 'quickjs-emscripten-core';
  const loader: Awaited<ReturnType<QuickJSSyncVariant['importModuleLoader']>>;
  export default loader;
}
