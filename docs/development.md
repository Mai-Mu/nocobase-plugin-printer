# 开发与测试

[返回 README](../README.md) · [从源码构建](../README.md#从源码构建) · [目录导航](#目录导航) · [验证命令](#验证命令) · [首次打开编辑器的性能对照](#首次打开编辑器的性能对照)

以下路径以插件仓库为起点，构建和测试命令在定制 NocoBase 宿主根目录运行。

## 目录导航

| 路径 | 职责 |
| --- | --- |
| [package.json](../package.json)、[build.config.js](../build.config.js) | 插件声明、包文件范围和 HiPrint 离屏运行时生成 |
| `client.js`、`server.js` 及同名 `.d.ts` | 宿主加载入口及类型入口 |
| [src/client/index.tsx](../src/client/index.tsx) | 注册工作台区块、设置及打印按钮 |
| [src/client/workbench](../src/client/workbench) | 模板库、编辑器外壳、模板设置、业务选数和配置管理 |
| [PublishDialog](../src/client/workbench/PublishDialog.tsx)、[VersionHistory](../src/client/workbench/VersionHistory.tsx) | 发布前校验、版本时间线、按需读取历史版式和原尺寸试印 |
| [src/client/workbench/mcp](../src/client/workbench/mcp) | 实例身份设置、个人密钥管理、Agent 连接示例和设计器链接 |
| [src/client/FieldTreeSelect.tsx](../src/client/FieldTreeSelect.tsx) | 多级字段按需展开、搜索和路径回显 |
| [src/client/designer](../src/client/designer) | 画布、标尺、元素属性、字段拼接和分页线 |
| [src/client/engine](../src/client/engine) | 模板解析、文本处理、受限函数、离屏渲染和单据分页 |
| [src/client/print](../src/client/print) | 拼版计算、打印预览、整页排版和浏览器打印 |
| [src/client/actions](../src/client/actions) | 高性能表格按钮、业务预览、历史与补打 |
| [src/client/samples](../src/client/samples) | 脱敏模板和演示数据 |
| [src/common](../src/common) | 前后端共享的数据结构、字段解析、匹配和映射规则 |
| [src/common/versioning.ts](../src/common/versioning.ts) | 比较 HiPrint 版式，忽略对象键顺序及外层业务封装，保留数组顺序 |
| [src/common/mcp-identity.ts](../src/common/mcp-identity.ts) | 客户与环境编码校验、生产标记和连接命名 |
| [src/server](../src/server) | 插件生命周期、资源、权限检查、集合和升级迁移 |
| [templates.ts](../src/server/actions/templates.ts)、[version-store.ts](../src/server/actions/version-store.ts) | 模板草稿、正式发布、乐观锁、历史恢复和归档校验 |
| [snapshots.ts](../src/server/actions/snapshots.ts) | 打印快照去重、完整性检查和补打读取 |
| [导出入口](../src/server/actions/render.ts)、[队列](../src/server/render-queue.ts)、[渲染进程](../renderer) | [平台权限、参数和返回类型](export.md)、取数、排队回收及文件生成 |
| [src/server/mcp](../src/server/mcp) | Streamable HTTP、专用密钥、标签编译和草稿去重 |
| [docs/designer.md](designer.md) | 编辑模板、分页、字段函数、标签拼版与实机校准 |
| [docs/roadmap.md](roadmap.md) | 五期迭代方向、待评审事项和验证目标 |
| [docs/mcp.md](mcp.md) | 多客户连接配置、导入示例、升级和排错 |
| [插件版技能](../skills/orchisky-printer-label/SKILL.md) | 手动触发的图片转标签流程，独立于本地工作台 |
| [src/locale](../src/locale) | 简体中文和英文资源 |
| [tests/export.cjs](../tests/export.cjs) | 检查安装包独立携带的驱动、进程队列、五列拼版、PDF 尺寸和 PNG 分辨率 |
| [tests/qr-preview.cjs](../tests/qr-preview.cjs) | Chrome 微型 QR Code 与 Data Matrix 的预览、拼版和打印裁切 |
| [tests/document-print.cjs](../tests/document-print.cjs) | Chrome 单据页脚、明细排序及换页、合计与小计、时区、打印提交顺序 |
| [tests/page-number.cjs](../tests/page-number.cjs) | Chrome 跨画板连续编号、按单据重置、旋转纸张后页码的位置 |

## 验证命令

先确认宿主指向独立测试环境，避免测试工具连接共享业务库。服务端用例启动时强制使用 SQLite 内存库。在宿主根目录运行以下命令。

```sh
yarn test:client packages/plugins/@orchisky/plugin-printer/src/client
yarn test:server packages/plugins/@orchisky/plugin-printer/src/server
yarn eslint packages/plugins/@orchisky/plugin-printer/src --ext .ts,.tsx
yarn build @orchisky/plugin-printer --tar
```

若要运行带真实 Chrome 的 HTTP 导出测试，先在开发环境执行 `node packages/plugins/@orchisky/plugin-printer/build.config.js`，再设置 `PRINTER_TEST_CHROME=1` 并运行上方服务端测试。用例使用隔离内存库，覆盖登录及页面权限、业务数据权限、输入约束、草稿隔离、拼版、ZIP、Base64、快照变化与不计次。浏览器查找路径见[文件导出](export.md#运行条件和边界)。

开发模式通过 `.cache/renderer/` 运行。修改 `renderer/`、打印排版、引擎、公共类型或翻译后，重新执行上述 `build.config.js` 命令，等空闲进程回收或重启开发进程。交付构建会生成 `dist/server/renderer/`，并携带与镜像匹配的 `playwright-core` 驱动。不要将本机浏览器或字体打进插件。

在装有 Chrome 和 `@playwright/test` 的宿主开发环境中，构建后从宿主根目录执行浏览器回归。

```sh
node --test packages/plugins/@orchisky/plugin-printer/tests/export.cjs
node --test packages/plugins/@orchisky/plugin-printer/tests/document-print.cjs
node --test packages/plugins/@orchisky/plugin-printer/tests/page-number.cjs
node --test packages/plugins/@orchisky/plugin-printer/tests/qr-preview.cjs
```

`tests/export.cjs` 默认验证本地构建的 `dist/`，也可以将 `PRINTER_RENDER_ROOT` 设为安装包解压后包含 `dist/` 和 `package.json` 的目录。设置 `PRINTER_TEST_BATCH=1` 可用 1,000 条记录测试两种码各 200 页的输出。

浏览器测试使用模拟数据，不连接业务库或打印机。微型标签用例在 125% 显示缩放下比对 5 mm 试打印截图与二维码 SVG。五列拼版用例使用 10,003 条模拟数据检查首尾页按需读取，并将整批输出的 8 个示例码与原始码图逐点比较。

前端用例覆盖模板解析、字段绑定、设计器、拼版及多画板输出。服务端用例覆盖集合登记、升级、权限、模板版本、业务取数、打印计数和补打。MCP 用例覆盖多实例配置、目标核对、生产确认、权限撤销、草稿去重、文字对齐和设计器链接。交付前还应在目标环境用低权限账号核对业务按钮，并用实际打印机验证尺寸和扫码率。

源码仓库忽略 `node_modules/`、`dist/`、生成的运行时、环境文件和本机数据库。修改打印引擎依赖后重新构建，让 `beforeBuild` 刷新运行时。不要手工编辑生成文件。

QuickJS 通过 `/ffi` 和 `/emscripten-module` 两个公开子路径按需加载，避免宿主再次压缩默认入口时损坏内嵌的 WASM。标准构建会在生成安装包前检查前端脚本语法。升级 QuickJS 或构建工具后，请用新包试印包含格式化函数和样式函数的模板。

### 版本管理回归

1. 在隔离库发布 V1 并生成业务预览。只保存草稿时，该预览仍可提交。用另一条记录预览后发布 V2，旧预览应被拦截，计数和记录不变。
2. 将 V1 恢复为草稿并发布成 V3。检查 V1、V2 仍可查看，V3 与 V1 的版式相同时，V1 的旧预览也不能提交。补打 V1 记录应按原快照输出。
3. 升级测试覆盖驼峰和下划线列名、分批迁移、失败重试及旧快照校验。使用真实数据库演练前，按[从旧版升级](../README.md#从旧版升级)备份。

## 首次打开编辑器的性能对照

在本地 Chrome 中加载构建后的插件，使用 5 × 5 mm 二维码样例。模拟 10 Mbps 下载带宽、70 ms 网络延迟，模板详情接口用 100 ms 的模拟响应。每轮使用新的浏览器上下文，从模板列表点击名称开始计时，到画布元素按适配尺寸显示为止。下表给出三轮测量的中位数，实际耗时会随网络、设备和模板复杂度变化。

| 指标 | 优化前 | 优化后 |
| --- | ---: | ---: |
| 首次打开耗时 | 1.12 秒 | 0.29 秒 |
| 点击后新增脚本下载量（gzip） | 约 927 KB | 约 47 KB |

复测时可在开发者工具的「网络」面板按 JS 筛选。首次进入设计器应与模板详情请求同时下载编辑脚本。首次试打印后再打开拼版设置，同一页面内应复用已加载的打印模块。
