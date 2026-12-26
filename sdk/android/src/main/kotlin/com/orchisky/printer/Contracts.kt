@file:Suppress("DEPRECATION", "DEPRECATION_ERROR")

package com.orchisky.printer

import com.google.gson.JsonArray
import com.google.gson.JsonElement
import com.google.gson.JsonObject
import com.google.gson.JsonParser
import okio.ByteString
import java.io.IOException
import java.util.TimeZone

/** 留空使用场景设置。label 为单张标签，sheet 保留拼版。 */
data class Output(val format: String? = null, val dpi: Int? = null, val scope: String? = null) {
    init {
        require(format == null || format in listOf("png", "pdf"))
        require(dpi == null || dpi in listOf(203, 300, 600))
        require(scope == null || scope in listOf("label", "sheet"))
    }

    internal fun json(encoding: String) = JsonObject().apply {
        addProperty("encoding", encoding)
        format?.let { addProperty("format", it) }
        dpi?.let { addProperty("dpi", it) }
        scope?.let { addProperty("scope", it) }
    }
}

/** 工单按序列号选择一张。copy 从 1 开始，与拼版页码无关。 */
data class LabelChoice(val id: String, val copy: Int = 1) {
    init { require(id.isNotBlank() && copy > 0) }
}

data class PrintRequest private constructor(
    val sceneCode: String,
    private val ids: List<String>?,
    private val data: JsonElement?,
    val templateCode: String? = null,
    val revision: Int? = null,
    val output: Output = Output(),
    val timeZone: String = TimeZone.getDefault().id,
    val selection: LabelChoice? = null
) {
    init {
        require(sceneCode.isNotBlank())
        require((ids == null) != (data == null))
        require(selection == null || ids != null)
    }

    companion object {
        /** 统一转换为字符串，保留长 ID 和前导零。 */
        @JvmStatic fun records(sceneCode: String, ids: List<Any>): PrintRequest {
            require(ids.isNotEmpty() && ids.all { (it is Number || it is String) && it.toString().isNotBlank() })
            return PrintRequest(sceneCode, ids.map { it.toString() }, null)
        }

        @JvmStatic fun json(sceneCode: String, json: String): PrintRequest {
            val rows = JsonParser().parse(json)
            require(rows.isJsonObject || (rows.isJsonArray && rows.asJsonArray.size() > 0 && rows.asJsonArray.all { it.isJsonObject }))
            return PrintRequest(sceneCode, null, rows)
        }
    }

    internal fun body() = JsonObject().apply {
        addProperty("sceneCode", sceneCode)
        addProperty("timeZone", timeZone)
        revision?.let { addProperty("revision", it) }
        templateCode?.let { addProperty("templateCode", it) }
        if (ids != null) add("recordIds", JsonArray().also { array -> ids.forEach { array.add(it) } })
        else add("data", data)
    }

    override fun toString() = "PrintRequest(sceneCode=$sceneCode)"
}

data class SceneInfo(
    val code: String, val name: String, val revision: Int, val printMode: String,
    val input: String, val formats: List<String>, val dpi: Int, val scope: String
)
data class Template(val code: String, val version: Int)
data class Choice(val template: Template, val name: String, val count: Int, val total: Int)
data class SerialLabel(val id: String, val text: String, val copies: Int)
data class SerialGroup(val sourceId: String, val title: String, val labels: List<SerialLabel>)
data class SerialPreview(val labelTitle: String?, val groups: List<SerialGroup>)
data class Matches(val scene: SceneInfo, val matches: List<Choice>, val serial: SerialPreview? = null)
data class Page(val width: Double, val height: Double, val widthPx: Int?, val heightPx: Int?)
data class PrintFile(val name: String, val base64: String) {
    fun bytes(): ByteArray = ByteString.decodeBase64(base64)?.toByteArray()
        ?: throw IOException("PRINTER_INVALID_BASE64")

    override fun toString() = "PrintFile(" + name + ")"
}

data class PrintResult(
    val jobId: String, val requestId: String, val sceneCode: String, val batchId: String?,
    val replayed: Boolean, val copies: Int, val format: String, val mimeType: String,
    val pages: List<Page>, val templates: List<Template>, val files: List<PrintFile>, val warning: String?
)
data class FileReceipt(
    val jobId: String, val requestId: String, val batchId: String?, val replayed: Boolean,
    val pageCount: Int, val mimeType: String, val warning: String?
)
data class JobStatus(
    val jobId: String, val requestId: String, val sceneCode: String, val status: String,
    val action: String, val attempts: Int, val errorStatus: Int?, val batchId: String?,
    val copies: Int?, val pageCount: Int?, val templates: List<Template>
)
class PrinterException(
    val httpStatus: Int,
    val requestId: String?,
    val code: String?,
    message: String
) : IOException(message)
