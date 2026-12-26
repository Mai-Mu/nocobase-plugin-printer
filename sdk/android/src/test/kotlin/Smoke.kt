import com.orchisky.printer.*
import kotlinx.coroutines.runBlocking
import okhttp3.OkHttpClient
import java.io.ByteArrayOutputStream
import java.io.ByteArrayInputStream
import javax.imageio.ImageIO
import java.util.UUID

/** 由插件的内存数据库用例提供仅限该实例的临时身份，程序不会读取用户配置。 */
fun main(args: Array<String>) {
    require(args.size == 1 && args[0].startsWith("http://127.0.0.1:"))
    val token = requireNotNull(readLine())
    val http = OkHttpClient.Builder().addInterceptor { chain ->
        chain.proceed(chain.request().newBuilder().header("X-Authenticator", "basic").build())
    }.build()
    val printer = PrinterClient(args[0], http) { token }
    try {
        runBlocking {
            check(printer.scenes().any { it.code == "BOX_PRINT" })
            val request = PrintRequest.records("BOX_PRINT", listOf(1))
            val match = printer.match(request)
            check(match.matches.size == 2 && match.matches.first().template.version == 3)
            val input = request.copy(templateCode = "TWO", revision = match.scene.revision, output = Output("png", 203))
            val png = printer.render(input)
            check(png.files.size == 2 && png.pages.size == 2 && png.batchId == null)
            for (file in png.files) {
                val image = ImageIO.read(ByteArrayInputStream(file.bytes()))
                check(image.width == 400 && image.height == 400)
            }
            val orders = PrintRequest.records("WORK_SERIAL", listOf(2, 1))
        val serial = requireNotNull(printer.match(orders).serial)
        check(serial.groups.map { it.title } == listOf("B-002", "A-001"))
        val label = serial.groups.last().labels.last()
        check(label.text == "SN-2" && label.copies == 2)
        val one = printer.render(orders.copy(selection = LabelChoice(label.id, 2)))
        check(one.copies == 1 && one.files.size == 1 && one.batchId == null)
        val json = PrintRequest.json("BOX_PRINT", """{"code":"PDA 01","pieces":1}""")
            val pdf = printer.render(json.copy(output = Output("pdf")))
            check(pdf.files.single().bytes().take(4).toByteArray().decodeToString() == "%PDF")
            val output = ByteArrayOutputStream()
            val zip = printer.renderTo(input, output)
            check(zip.mimeType == "application/zip" && zip.pageCount == 2 && output.toByteArray()[0] == 80.toByte())
            val id = UUID.randomUUID().toString()
            val first = printer.submit(input, id)
            check(!first.replayed && first.batchId != null)
            val retry = printer.submit(input, id)
            check(retry.replayed && retry.jobId == first.jobId && retry.batchId == first.batchId)
            val status = printer.status(id)
            check(status.status == "completed" && status.copies == 2 && status.templates.single().code == "TWO")
            val error = runCatching { printer.match(PrintRequest.records("BOX_PRINT", listOf(2))) }.exceptionOrNull()
            check(error is PrinterException && error.httpStatus == 403)
            println("ANDROID_SDK_OK")
        }
    } finally {
        http.dispatcher().executorService().shutdown()
        http.connectionPool().evictAll()
    }
}
