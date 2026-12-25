package com.cltl.vpn

import com.journeyapps.barcodescanner.CaptureActivity

/** The scanner's own screen, but upright: the manifest sets that per class. */
class ScanActivity : CaptureActivity() {
  /** Closes only this screen, never the app behind it. */
  @Deprecated("Still what Android calls here: the app does not use the newer back callbacks")
  override fun onBackPressed() {
    setResult(RESULT_CANCELED)
    finish()
  }
}
