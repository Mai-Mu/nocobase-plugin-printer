# 打印场景 HTTP API 接入手册

自定义网页、Android / PDA、ERP、MES 和后台服务使用同一套 HTTP POST 接口。用客户端已有的 HTTP 能力即可。接口版本为 v1，[OpenAPI 3.0.3 定义](openapi.json) 可导入 Postman，包含 `match`、`render`、`submit` 和 `status`。

## 联调前双方交换什么

| 实施人员提供 | 示例或说明 |
| --- | --- |
| 平台 API 根地址、必要时附子应用名 | `https://erp.example.com/api`，子应用另填 `warehouse` |
| 登录凭证 | 调用用户在目标平台的有效登录 Token，按登录会话有效期更新 |
| 场景和数据约定 | `BOX_PRINT`，直接传 `code`、`pieces` 或读取指定业务表 ID |
| 场景约定 | 数据来源、字段、模板、张数、允许的文件格式、是否更新打印次数 |

先按[配置手册](scenes.md)创建并启用场景。所有登录用户都可调用启用场景。第三方请求沿用该用户的身份，按记录 ID 查询时仍检查业务数据权限。先用 `render` 确认样张，需要正式批次时再调用 `submit`。请为各客户环境分别指定地址、子应用和该环境的登录凭证。原独立打印应用密钥不能替代平台登录 Token。

## 用一条请求联调

固定或自动选版的场景可以直接发 `render` 或 `submit`。手动选版已知道模板时直接带上 `templateCode`，否则先用 `match`。旧场景保持原来的允许格式，首次使用 HTML 前请在「打印场景 → 编辑 → 打印与输出」勾选 HTML 并保存。

1. 在「开发者接入 → 在线调试」选择场景，填写业务记录 ID 或 JSON。选择输出格式、拼版方式，按需匹配并选定模板。
2. 默认展示预览示例。点击「复制 cURL」，在 Postman 的 Import 中粘贴命令，或粘贴到新请求的地址栏。将 `$PLATFORM_TOKEN` 整段替换为平台登录令牌后再发送。切换示例和复制都不会发起请求。
3. 正式打印切换到「正式提交示例」，确认 `requestId` 唯一后发送。若只是试印，保留 `render`。页面上的「试渲染」始终只预览。

以下 cURL 可粘贴到 Postman 或在 Bash 运行。示例假设场景已允许按 ID 取数和 HTML，Bash 通过环境变量提供令牌。把地址和记录 ID 换成目标环境有权访问的数据。

~~~bash
curl --request POST 'https://erp.example.com/api/printerApi:render' \
  --header 'Content-Type: application/json' \
  --header 'X-Printer-API-Version: 1' \
  --header "Authorization: Bearer $PLATFORM_TOKEN" \
  --data-raw '{"sceneCode":"BOX_PRINT","recordIds":["1"],"output":{"format":"html","scope":"sheet","encoding":"base64"}}'
~~~

随包请求体包括[传入数据生成 PNG](http/example.json)、[按 ID 生成 PDF](http/records.json)和[按 ID 生成 HTML](http/html.json)。请避免在业务日志中写入登录令牌、原始数据或返回的文件正文。

### 一次正式请求取得 HTML 和打印记录 ID

把上例地址改为 `/api/printerApi:submit`，保留请求头，发送下列请求体。每次新的打印操作都需要新的 `requestId`。

~~~json
{
  "sceneCode": "BOX_PRINT",
  "recordIds": ["1"],
  "requestId": "MES-20261226-BOX001-01",
  "output": { "format": "html", "scope": "sheet", "encoding": "base64" }
}
~~~

| 要读取的内容 | 从哪里读取 |
| --- | --- |
| 打印主记录 ID | 正式提交响应的 `data.batchId`。二进制模式读响应头 `X-Printer-Batch`。超时确认读 `status` 响应的 `data.result.batchId` |
| 可打印的完整 HTML | 将 `data.files[0].base64` 解码为字节，按 UTF-8 读取。使用 `encoding: "binary"` 时直接读取响应体 |
| 纸页与尺寸 | `data.pageCount` 和 `data.pages` 给出实际纸页数及每页毫米宽高 |
| 本次是否重复提交 | 重试复用原请求号和参数，查看 `data.replayed` 或 `X-Printer-Replayed` |

一个批次可以有多张明细，`batchId` 对应主记录 `o_printer_record.id`。`recordIds` 是业务源记录，`requestId` 用来防重，`jobId` 用来查找调用任务。试渲染也有任务号，但没有打印主记录 ID。

HTML 是完整的静态文档，包含打印样式、按纸型设置的 `@page`、内嵌图片和已经排好的纸页。可保存后离线打开或在隔离的 iframe 中预览。打印时使用实际尺寸、零边距并关闭浏览器页眉页脚。设备字体可能影响显示。接口不唤起打印机。

## 请求约定

所有请求都发到部署的 API 根路径，通常为 `/api`。子应用在路径后添加 `?__appName=warehouse`。使用 HTTPS，避免跨主机跳转。请求体直接传 JSON 对象，勿再包一层 `values` 或 `data`。这里的 `data` 专指内联业务数据。仅传打印应用密钥、MCP 密钥或浏览器 Cookie 均不满足此入口的登录要求。

| 请求头 | 必需 | 填写方式 |
| --- | --- | --- |
| `Content-Type` | 是 | `application/json`，UTF-8 |
| `Authorization` | 是 | `Bearer <平台登录 Token>`，与当前环境的 API 地址配套 |
| `X-Printer-API-Version` | 建议 | `1`，传其他值会拒绝 |
| `X-Locale` | 否 | 可使用 `zh-CN` 或 `en-US`。同一操作重试时保持一致 |

| 路由 | 用途 | 产生哪些记录 |
| --- | --- | --- |
| `/api/printerApi:match` | 匹配可供整批选择的模板 | 不建立任务，不计次 |
| `/api/printerApi:render` | 试渲染或仅导出 | 调用回执，无正式批次，不计次 |
| `/api/printerApi:submit` | 生成文件并正式登记打印 | 成功后同一事务写批次、明细、回执，可选更新源记录次数 |
| `/api/printerApi:status` | 按当前用户的请求号查询 | 只读取回执，不传回成品 |

## 先匹配，再决定是否选版

`match` 示例只传场景和数据。按记录取数就把 `data` 整项换成 `"recordIds": ["1","2"]`，两种方式不可同时提供。

~~~json
{
  "sceneCode": "BOX_PRINT",
  "data": { "code": "BOX-001", "pieces": 2 }
}
~~~

以下为示意响应。以实际配置的编码和修订号为准。

~~~json
{
  "data": {
    "scene": {
      "code": "BOX_PRINT", "name": "装箱打印", "revision": 3,
      "printMode": "auto", "formats": ["png", "pdf", "html"],
      "dpi": 203, "scope": "sheet"
    },
    "matches": [
      {
        "code": "TPL-BOX", "name": "外箱标签", "publishedVersion": 2,
        "count": 1, "total": 1
      }
    ]
  }
}
~~~

- `auto` 可直接调用出图接口。候选仅包含整批通用模板，各记录可以分别自动选版。候选为空时也可能按不同模板分别成组。
- `manual` 需要调用方选中候选模板，再把 `templateCode` 放入请求。没有整批交集时需拆批。`fixed` 直接使用管理员指定的模板。
- `scene.revision` 为场景修订号。出图时可传 `revision` 阻止按修改后的场景继续执行。模板发布版由正式调用时读取，`match` 本身不预留版本、次数或纸张。

## 字段与输入规则

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `sceneCode` | 字符串 | 推荐唯一入口，字母开头，最多 64 位，允许字母、数字、下划线和短横线。按原大小写传 |
| `typeCode`、`templateCode` | 字符串 | 可用类型或模板反查唯一已启用场景。多个场景符合时返回 409。搭配场景使用时仍受限制 |
| `recordIds` | 非空数组 | 字符串或安全整数。大整数、带前导零的编码应使用字符串。重复 ID 合并 |
| `data` | 对象或非空对象数组 | 替代记录查询。顶层键必须在白名单中，关联字段用嵌套对象，明细用数组 |
| `revision` | 正整数 | 可选，来自匹配返回的场景修订号 |
| `requestId` | 字符串 | 正式提交必填，试渲染省略时自动生成。首字符为字母或数字，共 1 至 96 个字符，可含 `._:-` |
| `timeZone` | 字符串 | 可传 IANA 标识，例如 `Asia/Shanghai`。需要跨环境日期一致时应显式填写 |
| `output` | 对象 | 仅渲染和提交可用，省略采用场景默认值 |
| `selection` | 对象 | 可选，用于序列号或前置拆分标签的渲染和提交。`id` 取匹配结果中的标签来源 ID，`copy` 为该来源从 1 开始的连续张号 |

按 ID 取数使用平台当前登录用户和角色，受数据表、行范围、关联和字段权限限制。业务方不能自行指定查询表、过滤器、平台角色、`channel`、`debug`、`snapshot` 或 `expectedCollection`。直接传入 `data` 以调用方提供的内容为准，不能借其中的 ID 从系统补齐其他字段。字段名不要含点号或以 `$` 开头。

### 按工单打印一张或全部序列号

配置方法见[工单序列号](scenes.md#从工单打印已有序列号)。请求 `printerApi:match` 时，传入工单 ID，例如 `{"sceneCode":"WORK_SERIAL","recordIds":[12,15]}`。响应的 `data.serial` 包含可用工单分组。下方节选一组。

~~~json
{
  "labelTitle": "产品序列号",
  "groups": [
    { "sourceId": 12, "title": "WO-012", "labels": [
      { "id": 93, "text": "SN-093", "copies": 2 }
    ] }
  ]
}
~~~

要输出 SN-093 的第二份，保持原工单列表，在 `printerApi:render` 请求中指定 `selection`。用返回的 `id` 定位，显示文字或工单 ID 不能替代。手动选版时一并提交匹配到的 `templateCode`。

~~~json
{
  "sceneCode": "WORK_SERIAL",
  "recordIds": [12, 15],
  "selection": { "id": 93, "copy": 2 },
  "output": { "format": "png", "dpi": 300 }
}
~~~

去掉 `selection` 即按整批输出。提交到 `printerApi:submit` 时增加唯一 `requestId`。所选记录已不在本批或张号超出范围会被拒绝，应重新匹配。当前张与整批属于不同操作，分别使用新请求号。

### 选择前置拆分后的标签

打印类型可绑定[业务插件的服务端 Hook](hooks/README.md)。调用参数仍按场景约定传，不能通过请求指定 Hook。匹配统计中的 `total` 以拆分后、展开份数前的条目为准。普通拆分标签返回 `data.serial.split=true`，读取 `groups[0].labels` 中每项的 `id` 与 `copies`。工单场景保留工单分组。

例如 42 号来源拆为 6 箱，每箱两份，匹配响应中该来源的 `copies` 为 12。要单打尾箱第二份，在原数据上增加 `"selection": {"id":42,"copy":12}`。直接传入数据时相应 ID 为 `"input-1"` 等批内临时值。正式提交只归档本次选择，事务中的后置写入失败会终止提交。渲染、匹配和已成功请求的重放不重复登记业务流水。

## 渲染与正式提交

以下为一个完整的正式请求示例。试渲染可将路径改为 `printerApi:render` 并移除 `requestId`。真实业务需为新操作生成独立请求号，保留原参数以便重试。

~~~json
{
  "sceneCode": "BOX_PRINT",
  "requestId": "MES-20261226-BOX001-01",
  "data": { "code": "BOX-001", "pieces": 2 },
  "timeZone": "Asia/Shanghai",
  "output": { "format": "png", "encoding": "base64", "dpi": 203, "scope": "sheet" }
}
~~~

| `output` 参数 | 有效值和默认行为 |
| --- | --- |
| `format` | `png`、`pdf` 或 `html`，须在场景已开放的格式内。省略时按 PNG、PDF、HTML 的顺序取首个允许格式 |
| `encoding` | `base64` 返回 JSON，默认使用。`binary` 返回文件 |
| `dpi` | 数字 203、300、600。仅 PNG 使用，默认取场景分辨率。PDF 和 HTML 按纸张毫米尺寸排版 |
| `scope` | `sheet` 使用模板拼版，`label` 忽略拼版，只限标签。未指定则采用场景默认值 |

**JSON 回执** 包裹在 `data` 内。以下示意省略了图片正文。将每个 `files[i].base64` 按纯 Base64 解码即可，不含 `data:image/png;base64,` 前缀。`pages` 中的宽高单位为毫米。

~~~json
{
  "data": {
    "jobId": "a3319702-df40-4af0-a399-87affbddeef3",
    "requestId": "MES-20261226-BOX001-01",
    "sceneCode": "BOX_PRINT", "replayed": false,
    "batchId": 86, "copies": 2, "pageCount": 2,
    "format": "png", "encoding": "base64", "mimeType": "image/png",
    "scope": "sheet", "dpi": 203,
    "templates": [{ "code": "TPL-BOX", "publishedVersion": 2 }],
    "pages": [
      { "width": 50, "height": 50, "widthPx": 400, "heightPx": 400 },
      { "width": 50, "height": 50, "widthPx": 400, "heightPx": 400 }
    ],
    "files": [
      { "name": "print-a3319702-0001.png", "base64": "..." },
      { "name": "print-a3319702-0002.png", "base64": "..." }
    ]
  }
}
~~~

**二进制响应** 在 HTTP 成功时直接读取响应体。先校验状态和 Content-Type，避免把错误 JSON 当作文件。二进制可减少 Base64 带来的额外传输，适合大批量下载。

| 输出 | Base64 模式 | 二进制模式 |
| --- | --- | --- |
| PNG 一页 | 一个文件 | `image/png` |
| PNG 多页 | 每页一个，保持页序 | `application/zip`，按文件序号取图 |
| PDF 任意页 | 一个文件 | `application/pdf` |
| HTML 任意页 | 一个文件，Base64 解码后按 UTF-8 读取 | `text/html`，下载一个完整的 .html 文件 |

响应头 `X-Printer-Job`、`X-Printer-Request`、`X-Printer-Replayed`、`X-Printer-Pages` 提供任务号、请求号、重试标识和页数。正式成功有 `X-Printer-Batch`。仅一套模板时可读 `X-Printer-Version`。出现 `X-Printer-Warning` 时按 URL 编码解码后展示，JSON 也可能含 `warning`。需要核对多个模板版本时查询任务。

## 超时后怎么查

向 `/api/printerApi:status` 发送的 JSON 只包含当前登录用户的请求号。

~~~json
{ "requestId": "MES-20261226-BOX001-01" }
~~~

`data` 包含 `jobId`、`requestId`、`sceneCode`、`action`、`attempts`、`status` 等字段。成功任务的 `result` 含 `templates`、`copies`、`pageCount`，正式提交还含 `batchId`。失败任务可查看 `errorStatus`。请用原提交用户的登录身份查询。所有入口在同一用户下共享请求号，请为请求号添加业务前缀。

1. 每次独立业务操作先在调用方持久保存一个请求号。试渲染和正式提交使用不同的号码。所有节点应使用相同的业务请求号。
2. 超时或断线先查状态。`processing` 时退避再查，180 秒处理租约到期后可用完全相同的参数重试。`failed` 表示正式提交没有完成，排除临时故障后可原样重试。
3. `completed` 表示该请求已经完成。首次文件未能保存时，可按同一地址、请求号、参数和语言重发。平台复核启用状态与数据权限、模板和业务快照，成功时重新生成文件并返回 `replayed = true`，不新增批次和次数。内容已变时返回冲突，请用原批次核对。
4. 状态查询不返回原文件。要留存原件时由调用方保存首次生成的文件。重复回执不代表设备需要再次出纸。真正的补打应通过平台历史功能处理。

### 从原有接入方式切换

自定义页面、手持端和后台程序都使用上表的四个 HTTP 路由。原客户端中的场景编码、业务输入和选版字段可直接作为请求体参数。去掉渠道标记，按需使用当前用户的平台令牌。浏览器打印、PDA 设备通信和文件落盘由调用方处理。内置表格按钮的预览和工位提交由平台内部处理。

## 错误与容量

为保持已有 HTTP 调用方的错误处理逻辑，部分错误码继续使用 `SDK.` 前缀。

错误响应通常为 `{"errors":[{"message":"提示信息"}]}`。优先区分 HTTP 状态，若有 `X-Printer-Error` 可进一步判断原因。平台鉴权、网关和部分排版错误可能没有该头。不要依赖固定中文文案分支。

| 状态 | 可能的错误标识或原因 | 建议处理 |
| --- | --- | --- |
| 400 | `SDK.DataFields`、`SDK.Copies`、`SDK.Choose`、`SDK.RequestId` | 核对白名单、张数、手动选版、请求号和必填字段 |
| 401、403 | 令牌缺失或失效、`SDK.Credentials`、`SDK.Forbidden` | 检查平台登录状态、目标环境、场景是否启用、数据范围与关联权限 |
| 404 | `SDK.NotFound` | 当前用户查不到该请求号。先核对客户环境和提交身份 |
| 409 | `SDK.Processing`、`SDK.Conflict`、`SDK.Revision`、`SDK.Changed`、`SDK.Ambiguous` | 查原任务，核对参数和最新配置，必要时明确场景编码 |
| 413 | 记录、页数、像素、输入或输出超过限制 | 拆批，调低 PNG 分辨率或下载 PDF |
| 422 | 排版数据、模板或元素无法渲染 | 通过调试页核对报错的行、字段、元素尺寸和模板内容 |
| 429 | 渲染排队已满或平台限流 | 有 `Retry-After` 时按秒等待，否则逐步延长重试间隔 |
| 5xx | 浏览器不可用、排版超时、服务异常 | 先查正式任务状态，携带任务号和请求号排查 |

单次最多 1000 条、展开后最多 1000 份、最多 1000 页。输入及排版数据分别受 12 MiB 限制，输出文件总量 32 MiB。PNG 单边不超过 12000 像素，单页最多 3600 万像素，全批上限 1.6 亿像素。反向代理、平台和客户端可能还有更低的限制。场景启用后先从一条记录开始联调。
