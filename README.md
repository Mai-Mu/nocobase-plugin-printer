# NocoBase 打印管理插件

`@orchisky/plugin-printer` 面向定制版 NocoBase 1.7.20。管理员在平台内设计、试印和发布标签或单据，业务人员可以从表格选中记录打印。Web 页面、Android PDA 和外部系统可用同一个场景编码调用，模板、张数和排版规则由平台统一维护。

> 本次切换到[模板 JSON V1](docs/template-v1.md)，设计器、网页和文件导出共用插件内置排版引擎。旧格式的模板、历史版式和补打快照不能用新版出图。升级保留原记录，请先[备份、重建版式并核对业务入口](docs/operations.md#从旧版升级)。

**第一次使用**，先[载入示例试印](#第一次试打印)，无需准备业务表。**已有旧版**，先核对[数据库迁移和场景开放范围](docs/operations.md#从旧版升级)。**开发接入**，先用 [BOX_PRINT 样例](docs/scenes.md#用一张装箱标签跑通)跑通出图，再接入实际数据。

| 我要做什么 | 入口 |
| --- | --- |
| 编写或生成模板 | [协议、字段与示例](docs/template-v1.md) · [机器校验文件](docs/template-v1.schema.json) · [TypeScript 类型](docs/template-v1.d.ts) · [离线检查](docs/template-v1.md#离线检查) · [离线试排](docs/template-v1.md#离线试排) · [模板及数据](docs/examples/) |
| 部署或升级 | [运行条件与安装](docs/operations.md) · [主库集合](docs/operations.md#主库集合) · [常见问题](docs/operations.md#常见问题) |
| 设计标签和单据 | [设计器指南](docs/designer.md) · [版本与发布](docs/designer.md#保存草稿和发布) · [标签拼版](#标签拼版) · [图片转标签](#通过-mcp-导入标签) |
| 给业务表加按钮 | [订单示例与模板匹配](docs/business.md) · [工单序列号](docs/scenes.md#从工单打印已有序列号) · [预览和下载](#预览与导出) |
| 拆分标签或登记业务流水 | [前后置 Hook 接入](docs/hooks/README.md) · [类型声明](types/print-hooks.d.ts) · [装箱示例](docs/hooks/examples/packingHooks.ts) |
| 让工位直接出纸 | [PrintHelper 3.0 设置与试印](docs/silent-print.md) · [断线与故障排查](docs/silent-print.md#常见问题) |
| 让多个客户端共用打印规则 | [配置场景和调试](docs/scenes.md) · [HTTP 接入](docs/application-api.md) · [OpenAPI 定义](docs/openapi.json) |
| 查记录或补打 | [正式提交和计次](docs/operations.md#记录和权限) · [按原快照补打](docs/operations.md#快照复用和补打) |
| 查看源码和变更 | [目录导航](#目录导航) · [开发与测试](docs/development.md) · [更新记录](docs/changelog.md) · [迭代计划](docs/roadmap.md) |

## 近期优化

- **业务打印 Hook**。按打印类型配置前置拆箱和后置登记，尾箱可以单独匹配模板。补打沿用原批次的后置处理器。
- **模板 V1**。用毫米描述纸张与元素。可复用变量、分段拼接、表格分组分栏、正文自动分页和页码。设计器提供交货标签、5 mm 微型码和 A4 送货单试印。
- **统一打印场景**。按 ID 取数或直接传入数据。管理员可在线调试模板匹配、PNG、PDF 和 HTML，复制 HTTP 或 cURL 请求并查阅调用记录。
- **工单序列号**。展开工单已关联的序列号，按工单分组、搜索定位，选择「打印当前张」或「打印全部」。
- **Web 静默打印**。网页可将排好的纸页交给工位上的 PrintHelper 3.0，支持拼版、分包、设计器试印和历史补打。现有配置默认沿用浏览器打印。

## 安装与升级

### 运行条件

插件依赖定制宿主的 `@orchisky/core`、`@orchisky/client-kit` 和客户端扩展。业务表按钮使用高性能表格。文件接口生成 PDF、PNG 或 HTML 时会复用服务端 Chrome 或 Chromium 及字体。只有工位静默打印需要桌面助手。详见[宿主和依赖清单](docs/operations.md#运行条件)。

### 从源码构建

在已安装依赖的宿主工作区中，插件源码位于 `packages/plugins/@orchisky/plugin-printer`。从**宿主根目录**执行以下命令。

```sh
yarn build @orchisky/plugin-printer --tar
```

使用宿主 `storage/tar/@orchisky/` 下生成的 `plugin-printer-*.tgz` 安装。请勿把源码压缩包当作安装包。首次构建请先按[完整构建步骤](docs/operations.md#从源码构建)准备宿主。

### 启用工作台

在插件管理中上传并启用「打印管理」。打开桌面页面的界面配置，选择「创建区块 → 其他区块 → 打印管理」，再为管理人员配置页面和页签权限。[检查工作台和数据表](docs/operations.md#启用工作台)。

### 从旧版升级

先备份数据库和当前插件包，按宿主流程执行迁移和集合同步。仅重启服务可能漏掉新表。第二期升级到本版需增加 3 个内部集合，已完成第三、四期升级的实例接入静默打印无须增表。早期验证版的角色和渠道限制已取消，升级前请先停用不应向全部登录用户开放的场景。[按原版本核对升级步骤](docs/operations.md#从旧版升级)。

## 第一次试打印

无需先建业务表。打开「模板库 → 载入示例」，选用以下任一模板。

| 示例 | 操作 | 验证结果 |
| --- | --- | --- |
| [100 × 70 mm 交货标签](src/client/samples/label-100x70.json) | 打开「试打印 → 加载样例数据」，核对[演示数据](src/client/samples/print-data.json)，点击「应用」刷新预览 | 能看到料号、日期、二维码和一维码。修改 `assocSku.skuCustomer` 后可检查拼接结果 |
| [5 × 5 mm 二维码](src/client/samples/label-5x5.ts) | 打开「拼版打印」，启用五列预设，点击「保存模板和拼版配置」，打开「试打印 / 导出」 | 默认按顺序排出 `01` 到 `05`。选择「仅第一条」并将打印张数设为 5，可试打五个相同的码 |

试打印使用当前画板，加载多条样例后默认按顺序逐条输出。普通标签载入 7 条就是 7 页，五列单行拼版则排成 2 页。详见[试打印多条样例](docs/designer.md#试打印多条样例)。可以直接[导出 PDF 或 PNG](docs/export.md#从页面下载)。试印和下载都不会生成正式打印记录，临时样例数据不随模板保存。

## 设计器

设计器优先打开最新草稿。**保存草稿不会替换业务使用的正式版**。试印后点击「发布」，再确认模板已启用。需要回退时，先将历史版本恢复为草稿，核对后重新发布。详见[版本历史](docs/designer.md#查看和恢复历史版本)、[编辑和交换模板](docs/designer.md#编辑和交换模板)、[明细表和分页](docs/designer.md#明细表和分页)及[字段拼接和函数](docs/designer.md#字段拼接和函数)。

## 标签拼版

以五列 5 × 5 mm 标签为例，底纸尺寸为 35 × 5 mm。如果只打印 3 条记录，末尾两格会留空。打印 7 条时，第二页只放两张。详见[拼版参数与位置计算](docs/designer.md#标签拼版)和[业务预览与实机校准](docs/designer.md#业务打印预览)。

## 通过 MCP 导入标签

`root` 在「打印管理 → MCP 设置」登记客户和环境，开启服务并创建个人专用密钥。按[连接指南](docs/mcp.md)配置 Agent，手动选择 [orchisky-printer-label](skills/orchisky-printer-label/SKILL.md)，附上图片并说明实际宽高。

> $orchisky-printer-label 将附图导入 demoa 的 test 环境，宽 70 mm，高 100 mm，模板名「收货标签」。

Agent 核对目标后调用只读预览，查看试印引擎返回的 PNG，对照原图修正布局。可以指定「只预览，不保存」。要求导入时只保存最终核对的草稿，默认停用、未绑定打印类型。按返回链接检查文字和尺寸，配置生产码值、绑定字段，试印后再发布。不同客户和环境分别配置连接。

## 业务接入

**业务插件需要拆标签或记流水**时，先看[接入指南](docs/hooks/README.md)。已有可扫码的箱或标签时传入其实际 ID。只有来源仍是一条汇总数量时才由前置拆分。后置可用批次 ID 和逐份明细 ID 在同一事务内写业务表。

给单个表格加打印入口，可以[独立配置按钮](#配置业务按钮)。当多个页面、PDA 或外部系统共用一个用途时，优先[配置打印场景](#用场景让各端共用配置)。两种方式都要先建打印类型、绑定模板、发布并启用。

### 配置模板适用规则

空条件匹配所有记录。可以组合多个字段和条件分组。「包含」按完整值匹配，「文本包含」按片段匹配。关联字段逐级展开，支持跨页选值。详见[适用规则与业务选数](docs/business.md#配置模板适用规则)。

### 跨业务表复用版式

单表直接使用业务表模式 `DATABASE`。多表共享版式时，使用数据模型模式 `MODEL`。例如给模板绑定模型字段 `code`，将物料表的 `code` 和入库明细表的 `assocSku.code` 分别映射到它。详见[跨表和明细数组映射示例](docs/business.md#跨业务表复用版式)。

### 配置业务按钮

在高性能表格的工具栏或行操作列添加「模板打印」。可绑定支持当前表记录 ID 的场景，也可独立选择打印来源、目标表、关联 ID、模板和预览方式。[销售订单示例](docs/business.md#一个打印类型管理多份模板)演示普通版和加急版如何匹配。

- 自动模式按记录匹配，优先级高的模板优先。固定模式直接使用指定的正式模板。
- 手动选择时，场景要求所选模板适用于整批。独立按钮允许选择部分匹配项，务必先核对命中数，所选模板会用于整批。
- [按工单打印已有序列号](docs/scenes.md#从工单打印已有序列号)时，绑定序列号表的打印类型，设置工单到序列号的关联路径，例如 `serials.id`。开启预览后可以只打当前张。

### 用场景让各端共用配置

1. 在测试环境导入 [BOX_PRINT.json](docs/examples/BOX_PRINT.json)，绑定测试打印类型，发布并启用。
2. 用 `root` 新建 `BOX_PRINT` 场景，允许传入 `code` 和 `pieces`，固定到该模板，按 `pieces` 确定张数。勾选允许输出的格式。
3. 点击「调试」，传入 `{"code":"BOX-001","pieces":2}`，依次点击「匹配模板」「试渲染」。检查两个张号和二维码。试渲染不会生成正式打印批次。[完整示例](docs/scenes.md#用一张装箱标签跑通)。

场景启用后所有平台登录用户都能调用。按 ID 取数仍需业务数据读取权限。前台路由控制页面入口，具备登录身份的调用方也可直接请求场景接口。第三方使用 `Authorization: Bearer <平台登录 Token>`。

自定义网页、Android / PDA、ERP 和 MES 统一使用 [HTTP API](docs/application-api.md)。固定或自动选版时，一次请求就能生成文件并登记打印记录。可在「开发者接入 → 在线调试」选择格式，复制 HTTP 或 cURL 到调试工具，或导入 [OpenAPI](docs/openapi.json)。

以下示例需要场景允许 HTML 和按 ID 取数。正式发送前替换平台地址、令牌、记录 ID 和请求号。

~~~http
POST /api/printerApi:submit
Content-Type: application/json
Authorization: Bearer <平台登录令牌>
X-Printer-API-Version: 1

{
  "sceneCode": "BOX_PRINT",
  "recordIds": ["123"],
  "requestId": "box-123-print-001",
  "output": { "format": "html", "encoding": "base64", "scope": "sheet" }
}
~~~

从 `data.batchId` 读取打印主记录 ID，将 `data.files[0].base64` 解码为 UTF-8 HTML。仅查看效果请用 `printerApi:render`，可省略 `requestId`。预览不记录正式打印，也不计次。文件由调用方交给浏览器或设备，内置打印按钮可继续使用系统打印窗口或 PrintHelper。

### 预览与导出

业务按钮开启「打印前预览」后，可以在「当前模板」切换可选版式。选择确定后，按允许格式下载整批 PDF、PNG 或提交打印。绑定场景且已授权 HTML 时，还可下载包含全部纸页的 HTML。只有一套模板时隐藏下拉框。关闭预览后该按钮没有下载入口，设计器试印、版本历史、打印记录和[文件接口](docs/export.md)仍可使用。

### 工位静默打印

在工位启动 PrintHelper 3.0，打开「设计器 → 试打印 → 静默打印 → 检查连接」核对默认打印机。先试印一张，再到场景或独立按钮中保存打印方式。检查连接不会出纸。预览开关独立设置。详见[各入口生效范围](docs/silent-print.md#在哪里设置)。

## 记录和权限

| 操作 | 正式批次和计次 |
| --- | --- |
| 查看预览、试印、导出、`render` | 不登记正式批次，不增加业务计数 |
| 正式打印、`submit` | 整批排版和校验通过后登记批次。按记录 ID 且开启计次时，每个实际提交的目标记录最多加 1。传入数据不回写业务表 |
| 补打 | 使用历史数据和版式，追加补打履历，原业务计数不变 |

**已提交不代表已经出纸。** 取消系统打印框、助手断线或设备故障不会撤销已登记的批次。接口超时先按原请求号查状态，打印中断先核对记录和设备队列，避免重复打印。

### 快照复用和补打

在「打印记录 → 明细与补打」查看原业务数据和版式快照。可只补打缺少的标签。需要最新模板或最新数据时，从业务入口重新打印。[查阅快照、计次与数据权限](docs/operations.md#记录和权限)。

### 主库集合

插件维护 12 个可见集合、3 个 MCP 内部集合和 3 个场景接入内部集合。详见[完整表名与用途](docs/operations.md#主库集合)。

## 开发与测试

### 目录导航

| 目录 | 内容 |
| --- | --- |
| [src/client](src/client) | 模板库、设计器、浏览器渲染、业务打印和补打 |
| [src/server](src/server) | 插件注册、集合与迁移、版本和快照、权限、业务操作、渲染队列及 MCP |
| [src/common](src/common) · [src/locale](src/locale) | 共享类型、匹配与映射规则、语言资源 |
| [types](types) · [docs/hooks](docs/hooks) | 业务插件接入契约、处理器与流水表示例、验收说明 |
| [renderer](renderer) | 服务端渲染进程和浏览器页面入口，与前端共享排版代码 |
| [tests](tests) · [tests/template-v1](tests/template-v1) · [tests/support](tests/support) | 浏览器回归、模板 V1 专项验证和联调辅助代码。组件与接口测试在对应源码的 `__tests__` 目录 |
| [tools/template](tools/template) · [HTTP 请求样例](docs/http) | 离线模板校验和预览工具，以及可直接使用的 HTTP 请求体 |
| [skills](skills) · [docs](docs) | 图片转标签 Skill、使用指南、开发指南和迭代计划 |

[开发指南](docs/development.md) 列出[关键源码入口](docs/development.md#目录导航)、[隔离验证命令](docs/development.md#验证命令)和[编辑器首次加载对照](docs/development.md#首次打开编辑器的性能对照)。

## 常见问题

[安装和升级排查](docs/operations.md#常见问题) · [场景匹配和请求状态](docs/scenes.md#常见情况) · [导出字体与换行](docs/export.md#字体与换行) · [助手连接与打印故障](docs/silent-print.md#常见问题)

## 迭代计划

[路线图](docs/roadmap.md)说明已经交付的能力、后续规划和设备适配边界。逐次改动见[更新记录](docs/changelog.md)。
