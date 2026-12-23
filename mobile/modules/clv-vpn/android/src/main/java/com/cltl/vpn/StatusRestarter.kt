package com.cltl.vpn

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/** Brings the status and the planned punches back after the phone restarts or the app is updated. */
class StatusRestarter : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action != Intent.ACTION_BOOT_COMPLETED && intent.action != Intent.ACTION_MY_PACKAGE_REPLACED) return
    PunchAlarm.next(context)
    StatusService.resume(context)
  }
}
