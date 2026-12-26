@file:Suppress("DEPRECATION")

package com.orchisky.printer

import com.google.gson.JsonElement
import com.google.gson.JsonObject
import com.google.gson.JsonParser
import okhttp3.Response
import java.io.IOException

internal object Parser {
    private fun JsonObject.value(key: String) = get(key)?.takeUnless { it.isJsonNull }
    private fun JsonObject.text(key: String) = value(key)?.asString
    private fun JsonObject.int(key: String) = value(key)?.asInt
    private fun JsonObject.string(key: String) = text(key) ?: throw IOException("PRINTER_MISSING_" + key)
    private fun JsonObject.number(key: String) = int(key) ?: throw IOException("PRINTER_MISSING_" + key)

    fun data(response: Response): JsonElement {
        val body = response.body() ?: throw IOException("PRINTER_EMPTY_BODY")
        return JsonParser().parse(body.charStream()).asJsonObject.value("data")
            ?: throw IOException("PRINTER_INVALID_RESPONSE")
    }

    fun failure(response: Response, requestId: String?): PrinterException {
        val message = runCatching {
            val json = JsonParser().parse(response.peekBody(16384).string()).asJsonObject
            json["errors"].asJsonArray[0].asJsonObject.text("message")
        }.getOrNull() ?: "HTTP " + response.code()
        return PrinterException(response.code(), requestId ?: response.header("X-Printer-Request"),
            response.header("X-Printer-Error"), message)
    }

    fun scene(obj: JsonObject) = with(obj) {
        SceneInfo(string("code"), string("name"), number("revision"), string("printMode"),
            string("input"), getAsJsonArray("formats").map { it.asString }, number("dpi"), string("scope"))
    }

    private fun JsonObject.template() = Template(string("code"), number("publishedVersion"))

    private fun serial(obj: JsonObject) = SerialPreview(obj.text("labelTitle"), obj.getAsJsonArray("groups").map { group ->
        with(group.asJsonObject) {
            SerialGroup(string("sourceId"), string("title"), getAsJsonArray("labels").map { label ->
                with(label.asJsonObject) { SerialLabel(string("id"), string("text"), number("copies")) }
            })
        }
    })

    fun match(obj: JsonObject) = Matches(scene(obj.getAsJsonObject("scene")), obj.getAsJsonArray("matches").map {
        with(it.asJsonObject) { Choice(template(), string("name"), number("count"), number("total")) }
    }, obj.value("serial")?.let { serial(it.asJsonObject) })

    fun result(obj: JsonObject) = with(obj) {
        val pages = getAsJsonArray("pages").map {
            with(it.asJsonObject) { Page(get("width").asDouble, get("height").asDouble, int("widthPx"), int("heightPx")) }
        }
        val files = getAsJsonArray("files").map {
            with(it.asJsonObject) { PrintFile(string("name"), string("base64")) }
        }
        val format = string("format")
        if (pages.isEmpty() || pages.size != number("pageCount") || files.size != (if (format == "png") pages.size else 1)) {
            throw IOException("PRINTER_PAGE_COUNT_MISMATCH")
        }
        PrintResult(string("jobId"), string("requestId"), string("sceneCode"), text("batchId"),
            get("replayed").asBoolean, number("copies"), format, string("mimeType"), pages,
            getAsJsonArray("templates").map { it.asJsonObject.template() }, files, text("warning"))
    }

    fun status(obj: JsonObject) = with(obj) {
        val result = value("result")?.asJsonObject
        JobStatus(string("jobId"), string("requestId"), string("sceneCode"), string("status"), string("action"),
            number("attempts"), int("errorStatus"), result?.text("batchId"), result?.int("copies"), result?.int("pageCount"),
            result?.getAsJsonArray("templates")?.map { it.asJsonObject.template() }.orEmpty())
    }
}
