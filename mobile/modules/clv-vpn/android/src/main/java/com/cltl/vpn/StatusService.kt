package com.cltl.vpn

import android.app.Notification
import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.Color
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import org.json.JSONArray

private const val CHANNEL = "status"
private const val NOTIFICATION = 7201
private const val STATES = "states"
private const val IS_ON = "isOn"
private const val TICK_MS = 30_000L

/**
 * The line in the notification bar that says that the app is running, and today's punches. It only shows: it never
 * logs in and never punches. A tap opens the app.
 * Its buttons run in ActionService, without opening the app. Swiping it away turns the VPN off and quits the app.
 * It gets its states ahead of time, as [{ at, text, detail, color, punch, isAuto, isBusy, until, canSkip }], so it stays right while the app sleeps.
 */
class StatusService : Service() {
  private val handler = Handler(Looper.getMainLooper())
  private var shown: String? = null
  private val tick = object : Runnable {
    override fun run() {
      refresh()
      handler.postDelayed(this, TICK_MS)
    }
  }

  override fun onCreate() {
    running = this
  }

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    // Every start must show the notification, or Android stops the app.
    shown = null
    handler.removeCallbacks(tick)
    tick.run()
    return START_STICKY
  }

  /** Swiped away from the list of recent apps: some phones end the service with it, so ask Android to start it again. */
  override fun onTaskRemoved(rootIntent: Intent?) {
    if (Build.VERSION.SDK_INT < 26 || !store(this).getBoolean(IS_ON, false)) return
    val again = PendingIntent.getForegroundService(this, 2, Intent(this, StatusService::class.java), PendingIntent.FLAG_IMMUTABLE)
    runCatching {
      (getSystemService(Context.ALARM_SERVICE) as AlarmManager)
        .setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, System.currentTimeMillis() + 1_500, again)
    }
  }

  override fun onDestroy() {
    running = null
    handler.removeCallbacks(tick)
  }

  private fun refresh() {
    val states = JSONArray(store(this).getString(STATES, "[]"))
    val now = System.currentTimeMillis()
    val state = (0 until states.length()).map { states.getJSONObject(it) }.lastOrNull { it.getLong("at") <= now }
    val text = state?.getString("text") ?: "clt"
    val detail = state?.getString("detail") ?: ""
    val color = Color.parseColor(state?.getString("color") ?: "#5c6b64")
    // "in", "out", or nothing when the app has to read the times first.
    val punch = state?.optString("punch") ?: ""
    val isAuto = state?.optBoolean("isAuto") == true
    val isBusy = state?.optBoolean("isBusy") == true
    val until = state?.optLong("until") ?: 0L
    val canSkip = state?.optBoolean("canSkip") == true
    val key = "$text|$detail|$color|$punch|$isAuto|$isBusy|$until|$canSkip"
    if (key == shown) return
    shown = key
    val notification = buildNotification(text, detail, color, punch, isAuto, isBusy, until, canSkip)
    if (Build.VERSION.SDK_INT >= 34) startForeground(NOTIFICATION, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
    else startForeground(NOTIFICATION, notification)
  }

  private fun buildNotification(
    text: String, detail: String, color: Int, punch: String, isAuto: Boolean, isBusy: Boolean, until: Long, canSkip: Boolean,
  ): Notification {
    if (Build.VERSION.SDK_INT >= 26) {
      (getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager)
        .createNotificationChannel(NotificationChannel(CHANNEL, "Trạng thái", NotificationManager.IMPORTANCE_LOW))
    }
    val builder = if (Build.VERSION.SDK_INT >= 26) Notification.Builder(this, CHANNEL) else @Suppress("DEPRECATION") Notification.Builder(this)
    builder.setSmallIcon(if (isAuto || isBusy) R.drawable.clv_live else R.drawable.clv_status).setColor(color).setContentTitle(if (isAuto) "Tự chấm đang bật" else "clt-daily đang chạy").setContentText(detail)
      .setContentIntent(openApp()).setDeleteIntent(runAction("quit"))
      // Android 14 and later let the user swipe an ongoing one away, Android 13 only one that is not. Before that it always stays.
      .setOngoing(Build.VERSION.SDK_INT >= 34).setOnlyAlertOnce(true).setShowWhen(until > 0)
    // Android itself counts down to the next punch, so the app can sleep.
    if (until > 0) builder.setWhen(until).setUsesChronometer(true).setChronometerCountDown(true)
    if (isBusy) builder.setProgress(0, 0, true)
    if (punch.isNotEmpty()) builder.addAction(button(if (punch == "in") "Chấm vào" else "Chấm ra", runAction("punch/$punch")))
    builder.addAction(button("Làm mới", runAction("refresh")))
    if (canSkip) builder.addAction(button("Bỏ qua hôm nay", runAction("skip")))
    // Android 16 can also show the short text next to the clock.
    if (Build.VERSION.SDK_INT >= 36) {
      builder.setShortCriticalText(text)
      builder.extras.putBoolean("android.requestPromotedOngoing", true)
    }
    return builder.build()
  }

  /** Not with setAuthenticationRequired: that closes the notification bar on every tap. ActionService checks the lock. */
  private fun button(label: String, intent: PendingIntent) = Notification.Action.Builder(null, label, intent).build()

  private fun runAction(action: String) =
    PendingIntent.getService(this, 0, Intent(this, ActionService::class.java).setAction(action), PendingIntent.FLAG_IMMUTABLE)

  private fun openApp() = PendingIntent.getActivity(
    this, 0, packageManager.getLaunchIntentForPackage(packageName)!!.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_IMMUTABLE,
  )

  companion object {
    @Volatile private var running: StatusService? = null

    private fun store(context: Context) = context.getSharedPreferences("status", Context.MODE_PRIVATE)

    fun show(context: Context, states: String) {
      store(context).edit().putString(STATES, states).putBoolean(IS_ON, true).apply()
      // Android refuses to start a service from the background, but a running one may change.
      val service = running
      if (service != null) service.handler.post { service.refresh() } else runCatching { start(context) }
    }

    /** Start again with the states of last time, unless the user hid it. */
    fun resume(context: Context) {
      if (store(context).getBoolean(IS_ON, false)) runCatching { start(context) }
    }

    private fun start(context: Context) {
      val intent = Intent(context, StatusService::class.java)
      if (Build.VERSION.SDK_INT >= 26) context.startForegroundService(intent) else context.startService(intent)
    }

    fun hide(context: Context) {
      // At once: the app may be about to quit.
      store(context).edit().putBoolean(IS_ON, false).commit()
      context.stopService(Intent(context, StatusService::class.java))
    }
  }
}
