# 通过 MCP 将标签图片导入模板库

本地 Agent 识别图片，打印插件接收版式并生成可编辑的 [V1 标签](template-v1.md)。每次成功导入都会返回模板编码和设计器链接。新模板处于「未发布」状态，默认停用，未绑定打印类型和业务字段。可在模板库按「未发布」筛选。

## 首次配置

每个应用只登记自己的客户和环境。同一台电脑可以连接多个应用，每个应用使用独立的连接名、服务地址和密钥环境变量。

1. 用 `root` 打开「打印管理 → MCP 设置」，填写客户名称、客户编码、环境名称和环境编码。编码各为 1 至 10 位英文字母或数字，以字母开头，保存时统一转为小写。不同实例要使用不同的编码组合。
2. 核对生产标记。常用生产编码（如 `prod`、`prd`、`production`、`live`）和含「生产」「正式」「线上」的环境名称会自动开启保护。其他命名的生产实例请手动勾选。
3. 保存身份后开启 MCP，给这台电脑或 Agent 创建一把个人命名密钥。完整密钥只显示一次，保存到设置页指定的用户环境变量中。**配置中的 `bearer_token_env_var` 填变量名**，密钥本身只放在环境变量的值里。
4. 将各应用生成的配置合并到 Agent。Codex 使用 `$CODEX_HOME/config.toml`，Claude Code 将连接放在同一个 `mcpServers` 对象内。保留各自的 `printerTarget` 和子应用的 `__appName`。正式环境使用 HTTPS 或受信任的内网隧道，反向代理需保留 Authorization 请求头、应用 API 前缀和查询参数。
5. 将 [orchisky-printer-label](../skills/orchisky-printer-label) 整个目录复制到 `$CODEX_HOME/skills/`，保留 `agents/openai.yaml`。完全退出并重新打开 Agent，让新环境变量和连接生效。目标必须与当前实例标识一致。

以下 Codex 配置使用示例域名，实际连接请从各应用的设置页复制。

```toml
[mcp_servers.orchisky_printer_demoa_test]
url = "https://test.example.com/api/printer:mcp?printerTarget=orchisky_printer_demoa_test"
bearer_token_env_var = "ORCHISKY_PRINTER_DEMOA_TEST_TOKEN"

[mcp_servers.orchisky_printer_demob_prod]
url = "https://production.example.com/api/printer:mcp?printerTarget=orchisky_printer_demob_prod"
bearer_token_env_var = "ORCHISKY_PRINTER_DEMOB_PROD_TOKEN"
default_tools_approval_mode = "prompt"
```

## 导入一张标签

附上标签图片，手动选择插件版技能，写明客户、环境和整张标签纸的实际宽高。可以这样写。

> $orchisky-printer-label 请将附图导入 demoa 的 test 环境，宽 70 mm，高 100 mm，名称为「收货标签」。

也可以在同一条指令中列明多个客户与环境的组合。仅在图片内容允许跨客户共享时使用。缺少目标、图片或尺寸时，技能会先询问。核对失败时不会改投其他实例或本地工作台。

打开返回的设计器链接，逐项复核以下内容。

| 检查项 | 生成规则 |
| --- | --- |
| 文字与表格 | 文字为静态内容，矩形拆成独立边线。同一行的字段优先上下居中，左右对齐沿用原图。固定分行的文字可拆成多个文本框 |
| 条码与二维码 | 只填预览示例值。未指定条码制式时使用 CODE128，请核对制式并另行配置实际码值 |
| 不清晰的内容 | 查看返回的复核说明，按原件补全。图片中的可见文字会随模板保存在目标应用中 |
| 重复提交 | 同一目标内，同名且编译内容相同的请求返回原记录，保留手改内容，不生成新版本。需要另一份时更换名称。删除从未发布的草稿会清除导入记录，归档已发布模板仍保留导入记录 |

替换码值并按需绑定字段和打印类型。试印无误后由打印管理页面的授权人员[发布 V1](designer.md#保存草稿和发布)，需要投入使用时勾选「发布后立即启用」。MCP 工具无法发布、启用或恢复模板。

## 权限与升级

只有仍具备 `root` 角色的有效用户可管理和调用 MCP。每次调用检查应用开关、个人密钥、用户状态、角色和签发密钥的工作台。各管理员分别管理自己的密钥。关闭开关会暂停本应用的所有连接，重新开启后未撤销的有效密钥可以继续使用。工作台迁移后请在新页面签发密钥并撤销旧密钥。

升级到支持版本管理的插件前，请先阅读[备份与迁移说明](../README.md#从旧版升级)。有 MCP 导入记录的旧模板如果仍为停用、没有打印类型且按模板编码查不到正式打印明细，升级后保持未发布。其余模板登记首个发布版本，保留原启停状态。发布号与模板格式独立，旧版式需重新创建。

从单连接版升级时，按宿主升级流程同步主库集合，包括 `o_printer_mcp_settings` 的可空 JSON 字段 `identity`。首次补填身份保留开关和已有密钥。未配置身份时暂停导入。旧的 `orchisky_printer` 配置缺少目标参数，请重新复制各实例的连接配置并更新技能。旧模板仍保留，按新版规则重新生成时可能创建新草稿。

只改显示名称可以直接保存。要换编码或生产标记，请先关闭本应用 MCP，让各管理员分别撤销自己的密钥，再保存新身份并重新配置。离任或失去权限前请先撤销密钥，未撤销的记录仍会阻止更换目标。

## 调用协议

入口采用无会话 Streamable HTTP，只提供 `create_label_draft`。客户端向设置页提供的地址发送 POST。单次请求最多 1 MiB、512 个输入元素。工具不接收原图、任意模板 JSON、脚本或业务字段绑定，也不提供查询业务数据、修改已有模板或直接打印的操作。

1. 先对每个指定连接调用一次 `{"operation":"identify","target":"orchisky_printer_demoa_test"}`，只传这两个参数。核对返回的客户、环境和生产标记。连接名、URL 的 `printerTarget`、请求目标与实例身份必须一致。
2. 生产目标须在核对后由用户再次确认。自建客户端也要实现此交互。服务端校验绑定到同一密钥和目标的短时确认值，确认值本身不能证明用户点过确认。
3. 分别提交 `operation=create`、`target`、`name`、`widthMm`、`heightMm`、`elements` 和可选的 `notes`。文字的 `align` 控制左右对齐，`verticalAlign` 可选 `top`、`middle`、`bottom`，默认 `middle`。只对生产目标将核对时的 `productionChallenge` 作为 `productionConfirmation` 提交，5 分钟内有效。
4. 逐一核对结果与设计器链接。各应用独立写入，部分失败时只处理未成功的目标。

## 常见问题

| 现象 | 检查方法 |
| --- | --- |
| 找不到技能或连接 | 核对当前 Codex 实际使用的配置目录、技能文件夹和环境变量名，重启客户端后开新会话 |
| 生成密钥提示无法核对页面来源 | 检查访问地址及代理转发的 Origin、Referer。开发代理改写 Host 和 Origin 时，本机开发模式可用 Referer 核对回环页面来源 |
| 服务提示缺少表或字段 | 检查宿主升级和集合同步日志。仅重启服务可能没有执行数据库升级 |
| HTTP 401 | 核对应用身份、服务开关、密钥变量和用户角色 |
| HTTP 403 | 检查 `printerTarget`、请求来源、密钥和原工作台是否仍然有效 |
| 浏览器打开地址显示 HTTP 405 | 此端点接受 MCP 客户端的 POST 请求，直接在地址栏打开会发出 GET 请求 |
