# 开发与测试

[返回 README](../README.md) · [从源码构建](operations.md#从源码构建) · [目录导航](#目录导航) · [验证命令](#验证命令) · [首次打开编辑器的性能对照](#首次打开编辑器的性能对照)

以下路径以插件仓库为起点，构建和测试命令在定制 NocoBase 宿主根目录运行。

## 目录导航

业务插件开发者可以从[打印 Hook 接入指南](hooks/README.md)开始。服务端测试直接导入[业务示例](hooks/examples)，修改契约后同步检查示例、界面文案、OpenAPI 与安装包内容。

| 路径 | 职责 |
| --- | --- |
| [package.json](../package.json)、[build.config.js](../build.config.js) | 插件声明、包文件范围和浏览器导出入口构建 |
| `client.js`、`server.js` 及同名 `.d.ts` | 宿主加载入口及类型入口 |
| [types/print-hooks.d.ts](../types/print-hooks.d.ts) · [设计与验收](hooks/design.md) | 随包发布的业务接口与行为约定 |
| [src/server/hooks](../src/server/hooks) | 注册和范围检查、依赖与拆分、事务内业务登记 |
| [src/common/hooks.ts](../src/common/hooks.ts) · [HookFields](../src/client/workbench/HookFields.tsx) | 前后端共用的范围判断、类型设置与状态提示 |
| [src/client/index.tsx](../src/client/index.tsx) | 注册工作台区块、设置及打印按钮 |
| [src/client/workbench](../src/client/workbench) | 模板库、编辑器外壳、模板设置、业务选数和配置管理 |
| [PublishDialog](../src/client/workbench/PublishDialog.tsx)、[VersionHistory](../src/client/workbench/VersionHistory.tsx) | 发布前校验、版本时间线、按需读取历史版式和原尺寸试印 |
| [src/client/workbench/mcp](../src/client/workbench/mcp) | 实例身份设置、个人密钥管理、Agent 连接示例和设计器链接 |
| [src/client/workbench/integration](../src/client/workbench/integration) | 场景、开发者控制台、调用示例及回执 |
| [src/client/scene](../src/client/scene) | 内置场景按钮的请求、预览窗口和工位提交流程 |
| [HTTP 请求体](http) · [模板工具](../tools/template) | HTTP 联调示例与离线模板校验、预览 |
| [src/client/FieldTreeSelect.tsx](../src/client/FieldTreeSelect.tsx) | 多级字段按需展开、搜索和路径回显 |
| [src/client/designer](../src/client/designer) | 画布、标尺、元素属性、字段拼接和分页线 |
| [src/client/engine](../src/client/engine) | 模板解析、文本处理、受限函数、离屏渲染和单据分页 |
| [src/client/print](../src/client/print) | 拼版计算、打印预览、整页排版和浏览器打印 |
| [src/client/silent](../src/client/silent) | PrintHelper 3.0 页面单例、打印方式选择、印前状态确认、分包和回执 |
| [src/client/actions](../src/client/actions) | 高性能表格按钮、业务预览、历史与补打 |
| [BusinessDialog](../src/client/actions/BusinessDialog.tsx)、[Preview](../src/client/actions/Preview.tsx) | 当前批次的模板选择、取消旧请求、翻页与提交。历史预览沿用固定快照 |
| [ExportButtons](../src/client/print/ExportButtons.tsx)、[export-derive.ts](../src/client/print/export-derive.ts) | 导出选项、请求参数、下载文件和错误处理 |
| [paper-style.ts](../src/client/engine/paper-style.ts)、[template.ts](../src/client/engine/template.ts) | 字体优先级、模板规范化及排版前的数据准备 |
| [src/client/samples](../src/client/samples) | 脱敏模板和演示数据 |
| [src/common](../src/common) | 前后端共享的数据结构、字段解析、匹配和映射规则 |
| [模板 V1](template-v1.md) · [结构](../src/common/template-schema.ts) · [语义](../src/common/template-protocol.ts) · [编辑模型](../src/common/design-model.ts) | 共享结构校验、变量引用、字段依赖、毫米与点转换、保存与读回 |
| [src/common/versioning.ts](../src/common/versioning.ts) | 比较 V1 规范化版式，忽略对象键顺序，保留元素、列和画板顺序 |
| [src/common/mcp-identity.ts](../src/common/mcp-identity.ts) | 客户与环境编码校验、生产标记和连接命名 |
| [src/server](../src/server) | 插件生命周期、资源、权限检查、集合和升级迁移 |
| [src/server/actions/integration](../src/server/actions/integration) | 场景配置、平台身份、匹配与提交、请求去重、结果校验 |
| [src/server/actions/serial.ts](../src/server/actions/serial.ts)、[src/common/serial.ts](../src/common/serial.ts) | 校验工单关联、按权限展开序列号、预览分组与单张选择 |
| [接口契约](openapi.json)、[联调模板](examples/BOX_PRINT.json) | 四个对外 HTTP 动作的请求、响应和可导入的 50 mm 标签 |
| [templates.ts](../src/server/actions/templates.ts)、[version-store.ts](../src/server/actions/version-store.ts) | 模板草稿、正式发布、乐观锁、历史恢复和归档校验 |
| [snapshots.ts](../src/server/actions/snapshots.ts) | 打印快照去重、完整性检查和补打读取 |
| [导出入口](../src/server/actions/render.ts)、[队列](../src/server/render-queue.ts) | 权限、业务取数、输出限制、排队和进程回收 |
| [renderer/worker.cjs](../renderer/worker.cjs)、[renderer/page.ts](../renderer/page.ts) | 启动浏览器并生成文件，浏览器内的页面复用插件排版代码 |
| [src/server/mcp](../src/server/mcp) · [试排检查](../renderer/inspect-label.ts) | Streamable HTTP、专用密钥、静态标签编译、只读 PNG 预览、排版提示、预览校验和草稿去重 |
| [docs/operations.md](operations.md) | 构建与升级、打印记录、补打、主库集合和常见问题 |
| [HTTP API](application-api.md)、[打印场景](scenes.md) | 场景配置、调试及跨端调用 |
| [docs/business.md](business.md) | 销售订单示例、业务表映射、匹配与选版规则 |
| [docs/export.md](export.md) | 下载入口、平台接口、安装条件和资源限制 |
| [docs/changelog.md](changelog.md) | 按日期查看已交付的变更和升级注意事项 |
| [docs/designer.md](designer.md) | 编辑模板、分页、字段函数、标签拼版与实机校准 |
| [docs/roadmap.md](roadmap.md) | 五期迭代方向、待评审事项和验证目标 |
| [docs/mcp.md](mcp.md) | 多客户连接配置、导入示例、升级和排错 |
| [插件版技能](../skills/orchisky-printer-label/SKILL.md) | 手动触发的图片转标签流程，独立于本地工作台 |
| [src/locale](../src/locale) | 简体中文和英文资源 |
| [模板管理测试](../src/client/workbench/__tests__)、[业务操作测试](../src/client/actions/__tests__) | 模板库、编辑器、发布历史、预览内选版、历史补打 |
| [服务端测试](../src/server/__tests__) | 集合与迁移、接口权限、打印归档、MCP 和渲染队列 |
| [tests/support](../tests/support) | 浏览器联调页面、平台适配、OpenAPI 校验和模拟工位。由回归脚本和服务端集成用例加载 |
| [tests/silent-print.cjs](../tests/silent-print.cjs) | PrintHelper 3.0 连接、纸页分包、打印顺序与错误处理 |
| [tests/export.cjs](../tests/export.cjs) | 包内驱动、HTML 离线重开、多纸型、五列拼版、PDF 尺寸、PNG 分辨率与文字换行 |
| [tests/template-v1](../tests/template-v1) | [渲染与分页](../tests/template-v1/render.cjs)、[设计器保存与重开](../tests/template-v1/designer.cjs)、[离线试排](../tests/template-v1/offline.cjs)、[样张扫码](../tests/template-v1/scan.py) |
| [tests/qr-preview.cjs](../tests/qr-preview.cjs) | Chrome 微型 QR Code 与 Data Matrix 的预览、拼版和打印裁切 |
| [tests/document-print.cjs](../tests/document-print.cjs) | Chrome 单据页脚、明细排序及换页、合计与小计、时区、打印提交顺序 |
| [tests/page-number.cjs](../tests/page-number.cjs) | Chrome 跨画板连续编号、按单据重置、旋转纸张后页码的位置 |

## 验证命令

模板定义修改后，从插件源码根目录运行 `node tools/template/check.cjs --generate` 同步 JSON Schema 和 TypeScript 声明，再运行 `node tools/template/check.cjs`。示例、[协议正文](template-v1.md)中的完整 JSON、字段提取和重开后的依赖都应通过。安装包内的命令直接使用 `dist/common`，不加载宿主服务或模板脚本。

同时提供 `PRINTER_TEST_PACKAGE` 和 `PRINTER_TEST_UI=1` 时，[安装包测试](../src/server/__tests__/package.test.ts)还会打开实际的压缩客户端。测试宿主提供外部组件和资源桥接，客户端从包内加载分块，在隔离 SQLite 上创建草稿，重新进入模板库试印并检查 QuickJS、条码、QR 和 Data Matrix。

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
node --test packages/plugins/@orchisky/plugin-printer/tests/template-v1/render.cjs packages/plugins/@orchisky/plugin-printer/tests/template-v1/designer.cjs packages/plugins/@orchisky/plugin-printer/tests/template-v1/offline.cjs
```

设置 `PRINTER_TEST_SAMPLES=1` 可保留 V1 样张与设计器截图，路径为插件的 `.cache/v1-proofs/`。`tests/template-v1/render.cjs` 和 `tests/export.cjs` 默认验证本地构建的 `dist/`，也可以将 `PRINTER_RENDER_ROOT` 设为安装包解压后包含 `dist/` 和 `package.json` 的目录。设置 `PRINTER_TEST_BATCH=1` 可用 1,000 条记录测试两种码各 200 页的输出。

可选的二次回读使用 Python、Pillow 与 `zxing-cpp`。保留样张后在插件源码目录执行 `python tests/template-v1/scan.py`，也可在命令后指定样张目录。脚本直接读取 203、300、600 DPI 的原始整图，核对扫码卡、装箱和交货标签、两种五列微型标签共 69 个码值，微型标签另验每列顺序。

可选的[静默打印](silent-print.md)联调需准备 `server-print` 的 `release/3.0` 源码和 Chrome。在平台根目录执行以下 PowerShell 命令，把示例路径改成本机路径。

```powershell
$env:PRINTER_TEST_HELPER = (Resolve-Path '../server-print').Path
$env:PRINTER_TEST_BATCH = '1'
node --test packages/plugins/@orchisky/plugin-printer/tests/silent-print.cjs
```

[模拟工位](../tests/support/helper-server.cjs)加载助手原有的 Socket.IO 处理器和打印方法，模拟 Electron 窗口、系统打印机和日志。Chrome 只接入本次测试的回环随机端口。测试覆盖微型二维码、Data Matrix、A4 页眉页脚、混合尺寸、试印、拒绝和断线。批量开关增加 1,000 张拼版及分包校验。诊断样张放在 `.cache/silent-output`。服务端场景集成测试同时指定 `PRINTER_TEST_HELPER` 和 `PRINTER_TEST_UI=1` 时，额外验证配置、预览、场景按钮、序列号和回执重放。结束后清除这三个测试环境变量。实际驱动走纸须由工位单独试印。

浏览器测试使用模拟数据，不连接业务库或打印机。微型标签用例在 125% 显示缩放下比对 5 mm 试打印截图与二维码 SVG。五列拼版用例使用 10,003 条模拟数据检查首尾页按需读取，并将整批输出的 8 个示例码与原始码图逐点比较。

前端用例覆盖模板解析、字段绑定、设计器、拼版及多画板输出。服务端用例覆盖集合登记、升级、权限、模板版本、业务取数、打印计数和补打。MCP 用例覆盖多实例配置、目标核对、生产确认、权限撤销、草稿去重、文字对齐和设计器链接。交付前还应在目标环境用低权限账号核对业务按钮，并用实际打印机验证尺寸和扫码率。

源码仓库忽略 `node_modules/`、`dist/`、导出进程缓存、环境文件、本机数据库。宿主按 `package.json` 的 `files` 打包，新增 HTTP 示例时请同步维护文件清单和安装包测试，避免将本地出图结果带入安装包。修改打印引擎依赖后重新构建，让 `beforeBuild` 重新构建导出进程。不要手工编辑生成文件。

QuickJS 通过 `/ffi` 和 `/emscripten-module` 两个公开子路径按需加载，避免宿主再次压缩默认入口时损坏内嵌的 WASM。标准构建会在生成安装包前检查前端脚本语法。升级 QuickJS 或构建工具后，请用新包试印包含格式化函数和样式函数的模板。

### 业务打印 Hook 回归

从宿主根目录运行以下命令。使用实际 Chrome 与隔离的内存 SQLite，打印末端由测试替身接收。安装包升级验证另见下文，覆盖两种列命名方式和旧批次的空绑定。

~~~powershell
$p = 'packages/plugins/@orchisky/plugin-printer'
node "$p/build.config.js"
$env:PRINTER_TEST_UI = '1'
yarn test:server "$p/src/server/__tests__/hooks.test.ts"
Remove-Item Env:PRINTER_TEST_UI
~~~

[服务端用例](../src/server/__tests__/hooks.test.ts)覆盖依赖权限、模型映射、拆分与份数、单张选择、事务回滚、幂等、补打、工作台配置和[业务示例](hooks/examples/packingHooks.ts)。浏览器场景由 [integration-browser.cjs](../tests/support/integration-browser.cjs) 驱动。业务插件自身仍需测试真实字段路径、已落库标签和流水表权限。

### 场景接口边界

`printerApi` 面向所有外部调用方，保留 v1 的错误码和防重规则。内置表格按钮和调试页使用 `printerScene` 资源，包含 `scenes`、`match`、`prepare`、`issue`、`render`。两个资源复用业务取数、模板匹配、快照校验和服务端授权逻辑。渠道由服务端判断。内置资源不包含额外的文件提交和状态查询接口。

PNG、PDF 和 HTML 在渲染进程复用同一份排版结果。HTML 只序列化打印样式与纸页，保留静态码图和内嵌图片。渲染端限制文档字节数，输出文档内置内容安全策略，预览在隔离的 iframe 中显示。

### 打印场景与跨端回归

以下为 Windows 开发机示例。使用独立进程，在宿主根目录执行。可选联调仅使用测试服务的回环地址。

```powershell
$p = 'packages/plugins/@orchisky/plugin-printer'
$env:DB_DIALECT = 'sqlite'
$env:DB_STORAGE = ':memory:'
node "$p/build.config.js"
$env:PRINTER_TEST_CHROME = '1'
$env:PRINTER_TEST_UI = '1'
$env:PRINTER_TEST_SAMPLES = '1'
yarn test:server "$p/src/server/__tests__/integration.test.ts"
```

- `PRINTER_TEST_UI` 启用本机 Chrome，用实际管理组件、内置按钮和调试界面访问内存宿主。模拟宿主钩子及系统打印出口，检查 HTML 预览、复制示例、选版、工单分组和提交。截图位于 `.cache/screens`。
- `PRINTER_TEST_SAMPLES` 将 HTTP 请求返回的 PNG、PDF 和 HTML 放到 `.cache/samples`。用例校验 [OpenAPI](openapi.json) 与宿主实际请求和响应。
- `PRINTER_TEST_PACKAGE` 和 `PRINTER_TEST_PREVIOUS` 分别设为可信的新旧安装包绝对路径，再执行 `yarn test:server "$p/src/server/__tests__/package.test.ts"`。测试会在临时目录解包，提供宿主已加载的 peer 模块，校验文档及 HTTP 示例文件清单、新增集合、保留原数据以及新装后的真实 PNG、HTML 响应。旧包应为第二期版本。

### 预览与导出回归

1. 给同一打印类型配置两套已启用的正式模板。打开打印前预览，分别验证自动、手动和固定模式。单一候选不显示切换框，关闭预览的手动按钮保留单独选择框。
2. 先翻页，再切换到拼版模板。核对页码重置、数据范围、打印与下载使用的模板版本。快速连续改选时，旧响应不得覆盖新结果。原预览过期时，服务端应拒绝提交，计数保持不变。
3. 用 9 pt 文本、86 pt 宽的文本框和八位数字模拟物料编码。业务预览、浏览器打印和安装包的 PDF、PNG 均应保留一行。把宽度改为 50 pt 后应自然换行。

### 版本管理回归

1. 在隔离库发布 V1 并生成业务预览。只保存草稿时，该预览仍可提交。用另一条记录预览后发布 V2，旧预览应被拦截，计数和记录不变。
2. 将 V1 恢复为草稿并发布成 V3。检查 V1、V2 仍可查看，V3 与 V1 的版式相同时，V1 的旧预览也不能提交。补打 V1 记录应按原快照输出。
3. 升级测试覆盖驼峰和下划线列名、分批迁移、失败重试及旧快照校验。使用真实数据库演练前，按[从旧版升级](operations.md#从旧版升级)备份。

## 首次打开编辑器的性能对照

以下数据记录旧版编辑器的历史优化，仅作为复测方法参考。模板 V1 的构建体积和装载路径已经改变。

在本地 Chrome 中加载构建后的插件，使用 5 × 5 mm 二维码样例。模拟 10 Mbps 下载带宽、70 ms 网络延迟，模板详情接口用 100 ms 的模拟响应。每轮使用新的浏览器上下文，从模板列表点击名称开始计时，到画布元素按适配尺寸显示为止。下表给出三轮测量的中位数，实际耗时会随网络、设备和模板复杂度变化。

| 指标 | 优化前 | 优化后 |
| --- | ---: | ---: |
| 首次打开耗时 | 1.12 秒 | 0.29 秒 |
| 点击后新增脚本下载量（gzip） | 约 927 KB | 约 47 KB |

复测时可在开发者工具的「网络」面板按 JS 筛选。首次进入设计器应与模板详情请求同时下载编辑脚本。首次试打印后再打开拼版设置，同一页面内应复用已加载的打印模块。
