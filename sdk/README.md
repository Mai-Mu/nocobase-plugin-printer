# 打印接入示例与 SDK

需要直接生成或校验模板时，请使用 [V1 协议](../docs/template-v1.md)、[TypeScript 类型](../docs/template-v1.d.ts) 与[离线校验器](template/check.cjs)。解压安装包后在插件目录执行 `node sdk/template/check.cjs` 即可核对随包样例。

[返回插件首页](../README.md) · [场景配置与在线调试](../docs/scenes.md) · [开发与测试](../docs/development.md#打印场景与跨端回归)

先在目标环境[用装箱标签跑通试渲染](../docs/scenes.md#用一张装箱标签跑通)，再根据调用位置选择一种接法。启用的场景在各端共用，按 ID 取数沿用当前登录用户的数据权限。

| 调用位置 | 接入方式 | 使用说明 |
| --- | --- | --- |
| 平台插件或已取得 `app` 的业务页面 | 直接使用插件提供的 [printer 服务](../src/client/sdk)，无需安装 SDK | [调用示例](../docs/web-sdk.md#已有平台插件直接调用服务) |
| 平台 React 页面 | [web](web) 提供 `@orchisky/printer-sdk` 1.2.0、按钮和 TypeScript 类型 | [Web SDK](../docs/web-sdk.md) · [工位静默打印](../docs/silent-print.md) |
| Android / PDA | [android](android) 提供 Kotlin SDK 1.1.0 源码、构建脚本和 JVM 用例，设备端负责实际出纸 | [Android SDK](../docs/android-sdk.md) |
| 其他服务端 | [http](http) 提供零依赖的 Node.js 18 示例，其他语言可按 HTTP v1 契约调用 | [第三方 API](../docs/application-api.md) · [OpenAPI](../docs/openapi.json) |

## 先验证数据，再登记打印

- 按 ID 取数可参考 [records.json](http/records.json)。直接传入箱号和张数可参考 [example.json](http/example.json)。场景的数据方式要与样例一致。
- 先匹配模板，调用 `render` 取文件。需要登记正式批次才用 `submit`。Web 的 `print` 会按场景设置预览并发起正式打印。
- 接口响应中断时保留原请求号，先查询状态并核对平台批次。对已有回执的请求，核实设备队列和实物后再决定是否补打。
- 第三方使用平台登录 Token。不要把令牌或真实业务数据写进样例。HTTP 脚本默认在运行目录下的 `printer-output/` 生成文件，可通过第三个命令行参数指定其他输出目录。

## 从源码生成开发包

在定制 NocoBase 宿主根目录执行。Web 依赖宿主工作区的构建工具，Android 离线脚本使用 JDK 17、Android 34 和本机 Gradle 缓存。只需执行所用端的命令。

```powershell
$p = 'packages/plugins/@orchisky/plugin-printer'
node "$p/sdk/web/build.cjs"
& "$p/sdk/android/build-local.ps1"
```

Web 包生成在插件的 `.cache/web/`，Android JAR 生成在 `.cache/android/`。两者均供业务项目使用。部署平台插件请按[插件构建步骤](../docs/operations.md#从源码构建)单独生成安装包。
