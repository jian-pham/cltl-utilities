package com.cltl.vpn

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.net.Uri
import com.google.zxing.BinaryBitmap
import com.google.zxing.DecodeHintType
import com.google.zxing.LuminanceSource
import com.google.zxing.NotFoundException
import com.google.zxing.RGBLuminanceSource
import com.google.zxing.common.GlobalHistogramBinarizer
import com.google.zxing.common.HybridBinarizer
import com.google.zxing.multi.qrcode.QRCodeMultiReader

private const val MAX_SIDE = 2400

/** Finds the QR codes in a picture. Works on the phone alone: a 2FA code never leaves it. */
object QrReader {
  /** The texts of all codes found, or an empty list. */
  fun read(context: Context, uri: Uri): List<String> {
    val picture = load(context, uri) ?: return emptyList()
    // A photo of a screen is often read better when it is smaller.
    for (scale in listOf(1f, 0.5f, 0.25f)) {
      val source = toSource(picture, scale)
      for (view in listOf(source, source.invert())) {
        for (image in listOf(BinaryBitmap(HybridBinarizer(view)), BinaryBitmap(GlobalHistogramBinarizer(view)))) {
          val texts = decode(image)
          if (texts.isNotEmpty()) return texts
        }
      }
    }
    return emptyList()
  }

  private fun decode(image: BinaryBitmap): List<String> = try {
    QRCodeMultiReader().decodeMultiple(image, mapOf(DecodeHintType.TRY_HARDER to true)).mapNotNull { it.text }.distinct()
  } catch (_: NotFoundException) {
    emptyList()
  }

  private fun load(context: Context, uri: Uri): Bitmap? {
    val open = { options: BitmapFactory.Options -> context.contentResolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, options) } }
    val size = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    open(size)
    var sample = 1
    while (maxOf(size.outWidth, size.outHeight) / sample > MAX_SIDE) sample *= 2
    return open(BitmapFactory.Options().apply { inSampleSize = sample })
  }

  private fun toSource(picture: Bitmap, scale: Float): LuminanceSource {
    val width = maxOf(1, (picture.width * scale).toInt())
    val height = maxOf(1, (picture.height * scale).toInt())
    val flat = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
    // White below transparent pictures, which would read as all black.
    Canvas(flat).apply {
      drawColor(Color.WHITE)
      drawBitmap(Bitmap.createScaledBitmap(picture, width, height, true), 0f, 0f, null)
    }
    val pixels = IntArray(width * height)
    flat.getPixels(pixels, 0, width, 0, 0, width, height)
    return RGBLuminanceSource(width, height, pixels)
  }
}
