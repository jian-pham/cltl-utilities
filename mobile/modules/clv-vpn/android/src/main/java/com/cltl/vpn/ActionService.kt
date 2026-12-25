package com.cltl.vpn

import android.app.KeyguardManager
import android.content.Context
import android.content.Intent
import com.facebook.react.HeadlessJsTaskService
import com.facebook.react.bridge.Arguments
import com.facebook.react.jstasks.HeadlessJsTaskConfig

private const val TIMEOUT_MS = 240_000L

/** Runs an action in JavaScript, without opening the app: "refresh", "punch/in", "punch/out", "skip" or "quit" from the notification, "auto" from PunchAlarm. */
class ActionService : HeadlessJsTaskService() {
  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    super.onStartCommand(intent, flags, startId)
    // Never deliver it again after a crash: a punch must not be sent twice.
    return START_NOT_STICKY
  }

  override fun getTaskConfig(intent: Intent?): HeadlessJsTaskConfig? {
    val action = intent?.action ?: return null
    val data = Arguments.createMap().apply {
      putString("action", action)
      // Nobody but the owner may punch from the lock screen.
      putBoolean("isLocked", (getSystemService(Context.KEYGUARD_SERVICE) as KeyguardManager).isDeviceLocked)
    }
    return HeadlessJsTaskConfig("clv-action", data, TIMEOUT_MS, true)
  }
}
