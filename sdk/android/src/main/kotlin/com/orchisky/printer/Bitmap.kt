package com.orchisky.printer

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.IOException

/** 只负责将一个 PNG 文件解码为原像素尺寸。位图交给调用方自行使用和释放。 */
suspend fun PrintFile.bitmap(): Bitmap = withContext(Dispatchers.Default) {
    val bytes = bytes()
    BitmapFactory.decodeByteArray(bytes, 0, bytes.size, BitmapFactory.Options().apply {
        inScaled = false
    }) ?: throw IOException("PRINTER_INVALID_PNG")
}

/** 只适用于预期单页的场景，绝不丢弃其它页。 */
suspend fun PrintResult.singleBitmap(): Bitmap {
    require(format == "png" && files.size == 1) { "PRINTER_EXPECTED_ONE_PNG" }
    return files.single().bitmap()
}

suspend fun PrinterClient.renderBitmap(sceneCode: String, id: Any, dpi: Int? = null): Bitmap {
    val request = PrintRequest.records(sceneCode, listOf(id)).copy(output = Output("png", dpi))
    return render(request).singleBitmap()
}
