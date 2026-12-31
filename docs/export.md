# PDF、PNG 与 HTML 导出

[返回 README](../README.md) · [打印与补打](../README.md#记录和权限) · [开发验证](development.md#验证命令) · [后续计划](roadmap.md)

## 从页面下载

**业务表格的下载入口在「打印预览」里。** 如果点击业务按钮后直接弹出系统打印框，请在[配置打印按钮](business.md#打印前预览与导出)中开启「打印前预览」。这项设置只影响当前业务按钮。下表中的试印、版本历史和打印记录仍可独立下载。

| 入口 | 导出内容 |
| --- | --- |
| 设计器 → 试打印 / 导出 | 使用当前画板和拼版，包含尚未保存的改动。多条样例默认[按顺序整组输出](designer.md#试打印多条样例)，也可选择「仅第一条」并填写张数。不会保存草稿或发布 |
| 版本历史 → 试打印 / 导出 | 使用所选版本的原画板和当前试印范围，不套用当前拼版 |
| 业务表格 → 打印预览 | 导出本次选中的整批记录，包含当前预览页以外的记录。「当前模板」切换后使用新预览。模板版本、数据或拼版发生变化时需要重新预览 |
| 打印记录 → 明细 | 未勾选时导出全批，勾选后只导出所选明细。单条预览内的按钮只导出该条。按原快照重排 |

**导出 HTML** 适用于已勾选 HTML 的场景预览，下载包含所有纸页、样式和内嵌图片的 UTF-8 文件。

**导出 PDF** 生成一个文件，保留实际纸张尺寸。**导出 PNG** 默认 300 dpi，按钮旁的下拉箭头可选 203、300、600 dpi。每张底纸生成一张图片，多页自动下载 ZIP，文件按 `page-0001.png`、`page-0002.png` 顺序排列。5 mm 微型码应按实际设备分辨率打样复核。

文件下载不会调用打印机，不增加 `printCount`，也不新增正式打印或补打记录。原「打印」操作仍会在排版成功后提交记录，再打开系统打印框。在系统打印框中选择「另存为 PDF」或取消都沿用原计次规则。历史快照保存的是排版输入，依赖当前时刻、随机数或系统字体的内容可能与首次出纸有差异。

### 字体与换行

普通文本、长文本和自定义文本优先用元素指定的字体，其次用画板字体。两者都未指定时，设计器、预览、打印与导出按相同顺序查找 Noto Sans CJK SC 和 Noto Sans SC，缺失时再使用 Arial、Liberation Sans、微软雅黑和系统无衬线字体。原有换行规则不变。打印电脑和服务端安装的字体或版本不同时，字宽仍可能存在差异。

## 平台导出接口

第二期提供 `POST /api/printer:render?pageUid=…&blockUid=…`，与原网页按钮共用。使用当前平台登录态或平台签发的 Bearer Token，继续检查当前角色、页面、页签和区块权限。MCP 专用密钥不能调用此接口。新增接入建议使用[打印场景](scenes.md)，自定义页面、PDA 和后台服务统一使用[场景 HTTP API](application-api.md)。服务端回执只证明文件或记录处理结果。

按模板编码调用需要**打印管理区块**权限，不依赖业务按钮的预览开关。打开目标应用的模板库，在浏览器开发者工具的网络面板找到 `printer:list`，取该请求的 `pageUid` 和 `blockUid`，不要用菜单地址或其他环境的 UID 替代。保留实例自己的 API 前缀、子应用和角色请求头。业务表格的打印按钮只能导出该按钮已预览的业务批次，不能用于任意模板取数。

### 用已有数据生成 PDF

将 `PRINTER_URL` 设为带上述两个参数的完整地址，`PLATFORM_TOKEN` 使用有权访问该区块的平台令牌。下面的模板编码及字段需换成当前实例的正式版。请将敏感令牌保存在安全的环境变量中。

```sh
curl --fail-with-body -sS "$PRINTER_URL" \
  -H "Authorization: Bearer $PLATFORM_TOKEN" \
  -H 'Content-Type: application/json' \
  --data '{"templateCode":"TPL-DEMO","data":{"code":"SKU-001","name":"示例物料"},"output":{"format":"pdf"},"timeZone":"Asia/Shanghai"}' \
  --output label.pdf
```

`data` 可以是一个对象或按输出顺序排列的对象数组。直接传入打印字段，不触发业务表查询或模型映射。服务端仍校验必填字段，并提供打印人和打印时间。只使用已启用、已发布且未归档的正式版，默认沿用当前拼版。

### 按业务记录生成 PNG

使用同一地址和请求头，将请求体替换为以下内容。

```json
{
  "templateCode": "TPL-DEMO",
  "collectionName": "orders",
  "recordIds": [31, 42],
  "output": { "format": "png", "dpi": 300, "scope": "sheet", "encoding": "base64" },
  "timeZone": "Asia/Shanghai"
}
```

`recordIds` 与 `data` 二选一。记录 ID 按首次出现的顺序去重，按固定模板模式加载业务数据，沿用平台行、字段和关联表权限、模型映射及必填检查。模板需要绑定打印类型。业务表类型可省略 `collectionName`，模型类型需指定已映射的业务表。固定模板模式直接使用指定模板，不按适用规则自动选版。

| 参数 | 取值及默认行为 |
| --- | --- |
| `output.format` | 必填，可用 `pdf`、`png` 或 `html` |
| `output.encoding` | `binary` 默认返回文件。`base64` 返回 JSON，便于只接收文本的调用方处理 |
| `output.scope` | `sheet` 默认按底纸输出。`label` 只对标签有效，忽略拼版，每页一张原尺寸标签 |
| `output.dpi` | 仅影响 PNG。数字 `203`、`300` 或 `600`，默认 `300`。像素边长为毫米数乘以 dpi 再除以 25.4 后四舍五入，图片写入物理分辨率 |
| `timeZone` | 可选 IANA 时区。网页传入浏览器时区，直接调用省略时使用服务端时区。跨日日期码请显式指定 |

### 读取结果

- 文件响应按 `Content-Type` 区分 `application/pdf`、`text/html`、`image/png` 和 `application/zip`。PDF 和 HTML 均为整批一个文件，多页 PNG 为 ZIP。
- Base64 响应从 `data.files` 读取。PDF 或 HTML 各一项，PNG 每页一项，每项含 `name` 和不带 data URL 前缀的 `base64`。`data.pages` 给出每页毫米宽高 `width`、`height`，PNG 另含 `widthPx`、`heightPx`。`data.templates` 包含模板编码和正式版本号。
- 成功响应包含 `X-Printer-Job`、`X-Printer-Pages`。单一正式模板还返回 `X-Printer-Version`。排版警告可从 `X-Printer-Warning` 读取并用 `decodeURIComponent` 解码。文件响应不缓存，接口不提供历史文件下载链接。
- 失败时请先看 HTTP 状态及 `errors[0].message`，不要将 JSON 错误保存成文件。常见状态包括参数不符或缺少字段 400、未登录或无权限 401/403、正式版或快照不存在 404、预览已过期 409、请求过大 413、排版或输出超限 422、队列已满 429、渲染服务不可用 503、排队或渲染超时 504。

### 页面调用的其他模式

省略 `kind` 相当于 `published`，即上面的两种调用。页面另有以下内部用途，共用 `output` 和 `timeZone`。

| `kind` | 数据来源与限制 |
| --- | --- |
| `trial` | 打印管理区块提交`template`（[V1 模板](template-v1.md)，`pages` 恰好一个画板）、`category`（`LABEL` 或 `DOCUMENT`）、`data`、可选 `layout` 和 `copies`。试印允许组件使用测试值 |
| `business` | 使用最近一次 `printer:prepare` 的选择参数与返回的 `snapshot`。改选模板时保留按钮原有 `printMode`，带上选中的 `templateCode` 重新预览，导出时一并传入。服务端重新取数并核对快照，不能自行上传业务数据。来自业务按钮时还要求该按钮开启打印预览 |
| `history` | 打印管理区块提交 `recordId` 和同一批次的 `detailIds`，读取归档时的模板、拼版和数据 |

## 运行条件和边界

Windows 和 Linux x64 共用一个插件安装包。包内含 Playwright 驱动和排版脚本，浏览器和字体取自**运行 NocoBase 服务的机器或容器**。无需另起常驻渲染服务，不在首次导出时联网下载。普通浏览器打印保持独立。

- Windows 开发机默认查找系统或当前服务用户安装的 Google Chrome。服务用户必须有执行权限。
- Linux 默认读取 `/opt/ms-playwright` 或 `PLAYWRIGHT_BROWSERS_PATH` 下与驱动对应的 Chromium Headless Shell。其他安装位置可通过宿主环境变量 `PRINTER_CHROME_PATH` 指定完整的可执行文件绝对路径，修改后重启相应服务进程。字体缺失时会回退到系统可用字体，需复核中文、行高和分页。
- 每个应用进程首次导出才启动渲染子进程，同一时间处理一批，最多再等待 6 批。每批独立浏览器上下文，关闭外部网络，空闲 30 秒后回收进程。排队及渲染合计 90 秒超时。反向代理可能有更低的超时或请求体限制。
- 一批最多 1,000 个输出单元（数据条数 × 份数 × 画板数，跨模板累加），最多 1,000 页。每模板最多 32 个画板，每画板 500 个元素。单边最长 1,500 mm。PNG 单边最多 12,000 像素，单页 3,600 万像素，全批 1.6 亿像素。请求及渲染输入分别不超过 12 MiB，文件总量上限 32 MiB（Base64 编码前）。超限请分批导出或降低 PNG 分辨率。
- 图片需嵌入模板或数据，不能依赖外部地址。明细行超高、必填缺失等排版错误会中止整批。分批或修正数据后可重试，无需补打或回滚计次。
