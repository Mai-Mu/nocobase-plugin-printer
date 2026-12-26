# Android / PDA 接入手册

交付的 Kotlin SDK 使用 PDA 已有的平台登录身份。输入场景编码和记录 ID 或业务 JSON，输出 PNG、Bitmap、PDF 或 ZIP。正式提交还会拿到平台打印批次。连接打印机、纸张校准、蓝牙或 USB、设备回调均由 PDA 项目负责。

## 从旧版 PDA 打印接口迁移

旧版 PDA 页面通常把表名、类型编码和 ID 发给 `print-frontend:transform`，再把 `data.img` 转换为 Bitmap。使用打印场景后，在管理页配置表名、类型、模板、张数和默认分辨率，PDA 按场景编码和业务 ID 调用。

| 旧流程 | 现在怎么接 |
| --- | --- |
| 业务代码指定 `collectionName`、`orderTypeCode` | 管理员给装箱业务配置 `BOX_PRINT`，启用场景并允许 PNG |
| `ids` | `PrintRequest.records("BOX_PRINT", listOf(id))` |
| `data.img`，手工去掉数据 URI 前缀再转图 | 单页使用 `singleBitmap()`，多页按 `files` 顺序逐张处理 |
| 多张或连续打印 | 使用一次请求返回的所有文件，按实际输出页数处理。勿再次按份数复制 |
| 原有设备层 | 保留项目自己的位图消费函数。业务层按需要选择试渲染或正式提交 |

**先决定是否需要平台计次。** 如果只预览或只取图片，使用 `render`。要在平台保留正式打印批次时使用 `submit`。两者都能返回图片。平台只能确认成品已经生成、正式记录已经提交，无法判断设备是否出纸。

## 安装 SDK

把 `sdk/android/orchisky-printer-android-1.1.0.jar` 放入业务模块的 `libs`。也可以将 `sdk/android/src/main/kotlin/com/orchisky/printer` 下的四个源文件放进模块，两种接入方式选一种，避免重复类。JAR 不捆绑网络、JSON 和协程依赖。

下表对应本地验证基线。项目已有这些库时沿用统一版本。不要同时加入两套 OkHttp。

~~~kts
dependencies {
    implementation(files("libs/orchisky-printer-android-1.1.0.jar"))
    implementation("com.squareup.okhttp3:okhttp:3.14.9")
    implementation("com.google.code.gson:gson:2.8.5")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.7.3")
}
~~~

- 使用 Kotlin 1.9、JVM 目标 1.8，编译验证使用 Android 34、最低 API 24。另已在 JVM 上用 OkHttp 4.12 验证同一份 JAR。Okio 通常由 OkHttp 引入。
- 确认 Manifest 已声明 `android.permission.INTERNET`。使用真实设备可访问的 HTTPS 地址，保留网关路径与 `/api`。设备的 `localhost` 指向它自身。
- SDK 不依赖 Retrofit 实例。可以传入 Retrofit 使用的同一个 OkHttpClient，保留项目处理登录、角色、语言和平台认证的拦截器。复用当前用户的登录凭证，不应在 APK 中内置固定令牌。
- 如果模块已通过 `fileTree` 加载所有 JAR，不重复声明。内部网络客户端需避免重复自动提交及记录令牌、图片原文。

## 建立客户端

同一环境可复用一个客户端。优先传入项目已有的登录客户端。如果项目通过其他方式维护令牌，改为传入每次请求都能取到最新登录令牌的函数。两种方式只选一种，避免重复的 Authorization 请求头。

~~~kotlin
import com.orchisky.printer.PrinterClient
import okhttp3.OkHttpClient

fun loggedInPrinter(apiBase: String, loggedInHttp: OkHttpClient): PrinterClient =
    PrinterClient(apiBaseUrl = apiBase, http = loggedInHttp)

fun printerWithToken(apiBase: String, readToken: () -> String): PrinterClient =
    PrinterClient(apiBaseUrl = apiBase, tokenProvider = readToken)
~~~

`apiBase` 示例为 `https://erp.example.com/api`。子应用传入 `appName = "warehouse"`，SDK 自动添加 `__appName`。地址不要拼查询字符串。切换客户环境时，地址、客户端、登录用户和子应用应同时切换。用 `printer.scenes()` 查看全部启用的场景。平台登录后即可调用，按 ID 取数时仍检查业务数据权限。

## 一张图片先跑通

以下示例要求场景启用、支持读取记录和 PNG、固定或自动选版，且一条数据最终只有一页。网络访问为挂起函数，位图解码使用后台线程。可在 ViewModel 的协程里调用。

~~~kotlin
import android.graphics.Bitmap
import com.orchisky.printer.PrinterClient
import com.orchisky.printer.renderBitmap

suspend fun previewBox(printer: PrinterClient, boxId: String): Bitmap =
    printer.renderBitmap("BOX_PRINT", boxId)
~~~

如果场景可能打多张，请使用下节接口。`singleBitmap()` 遇到多页或 PDF 会明确报错。现场按 203 dpi 出图时，50 × 50 mm 的单页约为 400 × 400 像素。Bitmap 解码保留原始像素，不自动按屏幕密度缩放。多列标签卷纸需要保留拼版时采用 `sheet`。

## 手动选版与正式提交

手动场景先调用 `match`，在界面展示 `name`、模板编码和版本。下面的 `choose` 由页面实现，用户取消时返回 null。仅当实际确认打印后，才为这一笔操作分配并持久保存请求号。重试时复用已存的请求对象和请求号。

~~~kotlin
import com.orchisky.printer.Choice
import com.orchisky.printer.Output
import com.orchisky.printer.PrintRequest
import com.orchisky.printer.PrintResult
import com.orchisky.printer.PrinterClient

suspend fun prepareBoxes(
    printer: PrinterClient,
    ids: List<String>,
    choose: suspend (List<Choice>) -> Choice?
): PrintRequest? {
    val input = PrintRequest.records("BOX_PRINT", ids)
    val match = printer.match(input)
    val code = if (match.scene.printMode == "manual") {
        choose(match.matches)?.template?.code ?: return null
    } else null
    return input.copy(
        templateCode = code,
        revision = match.scene.revision,
        output = Output(format = "png")
    )
}

suspend fun submitBoxes(
    printer: PrinterClient,
    request: PrintRequest,
    savedRequestId: String
): PrintResult = printer.submit(request, savedRequestId)
~~~

自动模式允许每条记录命中不同的模板。`matches` 只列整批可以统一改选的候选，空列表未必表示自动模式不能打印。手动模式没有整批交集时请拆分。`revision` 限定场景修订号。模板本身的生效版本以出图回执 `templates` 为准。如果调试阶段需要预览，可先调用 `printer.render(request)`，再按用户确认情况决定是否提交。

## 工单序列号分组和单张打印

[场景设置](scenes.md#从工单打印已有序列号)中启用序列号配置打印。PDA 传工单 ID，可用返回的 `group.title` 做工单选择，`label.text` 做序列号选择。同一序列号有多份时，份号从 1 到 `label.copies`。以下自动匹配示例只试渲染第一组的第一张。

~~~kotlin
import com.orchisky.printer.LabelChoice
import com.orchisky.printer.PrintRequest
import com.orchisky.printer.PrinterClient

suspend fun previewFirst(printer: PrinterClient, orderIds: List<String>) {
    val input = PrintRequest.records("WORK_SERIAL", orderIds)
    val match = printer.match(input)
    val label = match.serial?.groups?.firstOrNull()?.labels?.firstOrNull() ?: return
    val one = input.copy(
        selection = LabelChoice(label.id, 1),
        revision = match.scene.revision
    )
    val result = printer.render(one)
}
~~~

处理整批时不传 `selection`。手动选版需再提供 `templateCode`。正式提交时保留已确认的选择，按前文分配独立请求号。若工单关联或份数已变化，请重新匹配。SDK 只负责取回文件和回执，PDA 侧负责界面和设备出纸。

## 多页、JSON 和文件流

~~~kotlin
import android.graphics.Bitmap
import com.orchisky.printer.FileReceipt
import com.orchisky.printer.Output
import com.orchisky.printer.PrintRequest
import com.orchisky.printer.PrintResult
import com.orchisky.printer.PrinterClient
import com.orchisky.printer.bitmap
import java.io.OutputStream

suspend fun previewTwo(printer: PrinterClient): PrintResult {
    val input = PrintRequest.json("BOX_PRINT", """{"code":"BOX-001","pieces":2}""")
    return printer.render(input.copy(output = Output("png", 203, "sheet")))
}

suspend fun consumePng(result: PrintResult, consume: suspend (Bitmap) -> Unit) {
    require(result.format == "png")
    for (page in result.files) {
        val bitmap = page.bitmap()
        consume(bitmap)
    }
}

suspend fun savePdf(
    printer: PrinterClient,
    input: PrintRequest,
    destination: OutputStream
): FileReceipt =
    printer.renderTo(input.copy(output = Output(format = "pdf")), destination)
~~~

| 方法 | 用途及注意事项 |
| --- | --- |
| `render`、`submit` | `PrintResult.files` 为文件列表，每项有 `name`、纯 Base64 和 `bytes()`。PDF 为一个文件，PNG 每页一个 |
| `renderTo`、`submitTo(request, requestId, stream)` | 二进制写入调用方提供的流，返回 `FileReceipt`。按 `mimeType` 区分单 PNG、多 PNG 的 ZIP 或 PDF |
| `pages`、`pageCount` | 按物理页面计数。`copies` 为展开后的份数。五列拼七张会输出两页 |
| `warning` | 提示边界或排版风险。应展示给操作员并核对样张 |

`consume` 应在一张图片使用完成后再返回。确定设备不再持有位图后，由调用方按生命周期释放。大批量优先使用流接口，调用端负责打开、关闭和清理临时文件，收到完整回执后再作为正式文件使用。切勿把返回的 ZIP 直接交给 BitmapFactory。

## 超时、取消和防重复

1. 对每次业务确认生成一个独立的 `UUID.randomUUID().toString()`。保存场景、原参数、原时区、模板选择、输出格式和请求号。防止重复点击生成两个请求号。
2. `PrinterException` 可读 `httpStatus`、`code`、`requestId` 和 `message`。网络问题可能是普通 `IOException`，协程取消也会取消网络调用。即使请求被取消，服务端也可能已经提交。
3. 遇到结果不明，先用原用户调用 `printer.status(savedRequestId)`，根据下表处理。不要因超时立即换新号。默认整次网络超时 110 秒，读取超时 105 秒。
4. 终端还应记录设备侧的打印结果。收到 `replayed = true` 时禁止无条件再向设备发一遍。平台请求去重不能代替设备侧的防重复处理。

| 查到的结果 | 下一步 |
| --- | --- |
| `completed` | 用 `batchId` 核对正式记录。文件丢失时用同参数和同号重新获取，若内容已变则人工核对 |
| `processing` | 退避后再查。处理租约 180 秒，到期后可按原请求重试 |
| `failed` | 修复临时故障后原样重试。需要改变输入时先确认原操作未提交，再使用新号 |
| 404 | 检查客户、用户、请求号，确认请求是否到达。只能对相同意图用同号重试 |
| 403、409、429 | 重新核对权限、场景修订号和原请求，或等待限流恢复。不要自动换号绕过冲突 |

如果目标是回放旧版本和原始数据，按平台「打印记录」中的补打流程操作。SDK 的重试仍会检查当前权限和数据。`render` 与 `submit` 是独立操作，正式提交不沿用试渲染任务号。

## 已验证和待现场确认

已用真实插件接口在 JVM 验证工单分组、单张选择、匹配、PNG、PDF、多图 ZIP、正式提交、查询、去重和拒绝访问。Bitmap 代码已用 Android SDK 编译并通过 D8 转换。真机图像解码、系统权限、网络代理、设备连接和走纸质量仍需在终端验收。配套文件见 `sdk/android`，服务端配置见[场景说明](scenes.md)。
