package com.cltl.vpn

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import com.facebook.react.HeadlessJsTaskService

private const val TIMES = "times"

/** Wakes the app at the times to punch by itself. Android forgets alarms after a restart or an update: see StatusRestarter. */
object PunchAlarm {
  /** Replace all planned times, in milliseconds since 1970. */
  fun plan(context: Context, times: List<Long>) {
    store(context).edit().putString(TIMES, times.joinToString(",")).apply()
    next(context)
  }

  /** Set the alarm for the first time that is still to come. */
  fun next(context: Context) {
    val alarms = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
    val intent = PendingIntent.getBroadcast(context, 0, Intent(context, PunchReceiver::class.java), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    val now = System.currentTimeMillis()
    val at = store(context).getString(TIMES, "")!!.split(",").mapNotNull { it.toLongOrNull() }.filter { it > now }.minOrNull()
    if (at == null) alarms.cancel(intent) else alarms.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, intent)
  }

  private fun store(context: Context) = context.getSharedPreferences("punches", Context.MODE_PRIVATE)
}

/** Runs the automatic punch in JavaScript, which decides whether one is due. */
class PunchReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    PunchAlarm.next(context)
    StatusService.resume(context)
    // When this fails, the reminder a little later still tells the user.
    runCatching {
      context.startService(Intent(context, ActionService::class.java).setAction("auto"))
      HeadlessJsTaskService.acquireWakeLockNow(context)
    }
  }
}
