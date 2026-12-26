@file:Suppress("DEPRECATION", "DEPRECATION_ERROR")

package com.orchisky.printer

import com.google.gson.JsonObject
import kotlinx.coroutines.suspendCancellableCoroutine
import okhttp3.Call
import okhttp3.Callback
import okhttp3.HttpUrl
import okhttp3.MediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody
import okhttp3.Response
import java.io.IOException
import java.io.OutputStream
import java.net.URLDecoder
import java.util.concurrent.TimeUnit

/**
 * 传入平台 API 根地址和应用已有的登录客户端，或用 tokenProvider 动态提供当前平台令牌。
 * 使用异步调用并跟随协程取消。不保存凭证，不使用第三方应用密钥，不连接任何打印设备。
 */
class PrinterClient @JvmOverloads constructor(
    apiBaseUrl: String,
    http: OkHttpClient = OkHttpClient(),
    private val appName: String? = null,
    private val tokenProvider: (() -> String)? = null
) {
    private val base = requireNotNull(HttpUrl.parse(apiBaseUrl.trimEnd('/') + "/"))
    private val client = http.newBuilder()
        .readTimeout(105, TimeUnit.SECONDS)
        .callTimeout(110, TimeUnit.SECONDS)
        .followRedirects(false)
        .retryOnConnectionFailure(false)
        .build()

    init {
        require(base.query() == null && base.fragment() == null && base.username().isEmpty() && base.password().isEmpty())
    }

    suspend fun scenes(): List<SceneInfo> = send("scenes", JsonObject()) { response ->
        Parser.data(response).asJsonArray.map { Parser.scene(it.asJsonObject) }
    }

    suspend fun match(request: PrintRequest): Matches = send("match", request.body()) {
        Parser.match(Parser.data(it).asJsonObject)
    }

    /** 试渲染，不计次。 */
    suspend fun render(request: PrintRequest): PrintResult = files(request, null)

    /** 正式提交。网络异常后先 status，重试必须使用同一个请求号和参数。 */
    suspend fun submit(request: PrintRequest, requestId: String): PrintResult = files(request, requestId)

    suspend fun status(requestId: String): JobStatus =
        send("status", JsonObject().apply { addProperty("requestId", requestId) }) {
            Parser.status(Parser.data(it).asJsonObject)
        }

    /** 用二进制流处理大批量输出。多张 PNG 是一个 ZIP，流的关闭和失败清理由调用方负责。 */
    suspend fun renderTo(request: PrintRequest, destination: OutputStream): FileReceipt =
        stream(request, null, destination)

    suspend fun submitTo(request: PrintRequest, requestId: String, destination: OutputStream): FileReceipt =
        stream(request, requestId, destination)

    private fun payload(request: PrintRequest, id: String?, encoding: String) = request.body().apply {
        request.selection?.let { item ->
            add("selection", JsonObject().apply {
                addProperty("id", item.id)
                addProperty("copy", item.copy)
            })
        }
        if (id != null) {
            require(id.isNotBlank())
            addProperty("requestId", id)
        }
        add("output", request.output.json(encoding))
    }

    private suspend fun files(request: PrintRequest, id: String?) =
        send(if (id == null) "render" else "submit", payload(request, id, "base64")) {
            Parser.result(Parser.data(it).asJsonObject)
        }

    private suspend fun stream(request: PrintRequest, id: String?, destination: OutputStream) =
        send(if (id == null) "render" else "submit", payload(request, id, "binary")) { response ->
            fun header(key: String) = response.header("X-Printer-" + key) ?: throw IOException("PRINTER_MISSING_" + key)
            val type = response.header("Content-Type").orEmpty().substringBefore(';')
            if (type !in listOf("application/pdf", "image/png", "application/zip")) throw IOException("PRINTER_MIME_TYPE")
            val receipt = FileReceipt(header("Job"), header("Request"), response.header("X-Printer-Batch"),
                header("Replayed").toBoolean(), header("Pages").toInt(), type,
                response.header("X-Printer-Warning")?.let { URLDecoder.decode(it, "UTF-8") })
            val body = response.body() ?: throw IOException("PRINTER_EMPTY_BODY")
            val bytes = body.byteStream().copyTo(destination)
            if (bytes == 0L || (body.contentLength() >= 0 && body.contentLength() != bytes)) throw IOException("PRINTER_INCOMPLETE_FILE")
            receipt
        }

    private suspend fun <T> send(action: String, body: JsonObject, read: (Response) -> T): T {
        val url = base.newBuilder().addPathSegment("printerSdk:" + action)
        if (!appName.isNullOrBlank() && appName != "main") url.addQueryParameter("__appName", appName)
        body.addProperty("channel", "android")
        val builder = Request.Builder().url(url.build())
            .post(RequestBody.create(MediaType.parse("application/json; charset=utf-8"), body.toString()))
        tokenProvider?.let { provider ->
            val token = provider().trim().removePrefix("Bearer ").trim()
            require(token.isNotBlank())
            builder.header("Authorization", "Bearer " + token)
        }
        val call = client.newCall(builder.build())
        return suspendCancellableCoroutine { continuation ->
            continuation.invokeOnCancellation { call.cancel() }
            call.enqueue(object : Callback {
                override fun onFailure(call: Call, e: IOException) {
                    continuation.resumeWith(Result.failure(e))
                }

                override fun onResponse(call: Call, response: Response) {
                    val result = runCatching {
                        response.use {
                            if (!it.isSuccessful) throw Parser.failure(it, body["requestId"]?.asString)
                            if (!continuation.isActive) throw IOException("PRINTER_CANCELLED")
                            read(it)
                        }
                    }
                    continuation.resumeWith(result)
                }
            })
        }
    }
}
