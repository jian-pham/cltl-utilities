package com.cltl.vpn

import android.Manifest
import android.app.Activity
import android.app.ActivityManager
import android.app.AppOpsManager
import android.app.NotificationManager
import android.content.ActivityNotFoundException
import android.content.ContentValues
import android.content.ClipData
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.ServiceConnection
import android.content.pm.PackageManager
import android.media.MediaScannerConnection
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.os.Process
import android.provider.MediaStore
import android.provider.OpenableColumns
import android.provider.Settings
import com.journeyapps.barcodescanner.ScanIntentResult
import com.journeyapps.barcodescanner.ScanOptions
import de.blinkt.openvpn.api.IOpenVPNAPIService
import de.blinkt.openvpn.api.IOpenVPNStatusCallback
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File

private const val OPENVPN = "de.blinkt.openvpn"
private const val SERVICE = "$OPENVPN.api.IOpenVPNAPIService"
// Xiaomi's own permission. Without it, swiping the app away stops it for good.
private const val MIUI_OP_AUTO_START = 10008
private const val ASK_CONTROL = 7101
private const val ASK_VPN = 7102
private const val WAKE_UP = 7103
private const val SCAN = 7104
private const val PICK = 7105
// The file picker of Android itself: Google's build, then the plain one.
private val FILE_PICKERS = listOf("com.google.android.documentsui", "com.android.documentsui")

/** Starts and stops the VPN through the app "OpenVPN for Android", which must be installed. */
class ClvVpnModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()
  private var service: IOpenVPNAPIService? = null
  private var waiting: Promise? = null
  private var scanning: Promise? = null
  private var picking: Promise? = null

  private val callback = object : IOpenVPNStatusCallback.Stub() {
    override fun newStatus(uuid: String?, state: String?, message: String?, level: String?) {
      sendEvent("onStatus", mapOf("state" to state, "level" to level))
    }
  }

  private val connection = object : ServiceConnection {
    override fun onServiceConnected(name: ComponentName, binder: IBinder) {
      service = IOpenVPNAPIService.Stub.asInterface(binder)
      askNext()
    }

    override fun onServiceDisconnected(name: ComponentName) {
      service = null
    }
  }

  override fun definition() = ModuleDefinition {
    Name("ClvVpn")
    Events("onStatus")

    Function("isInstalled") {
      runCatching { context.packageManager.getPackageInfo(OPENVPN, 0) }.isSuccess
    }

    // expo-network reports a VPN over Wi-Fi as Wi-Fi, so ask Android directly.
    Function("isVpnOn") {
      val manager = context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
      manager.getNetworkCapabilities(manager.activeNetwork)?.hasTransport(NetworkCapabilities.TRANSPORT_VPN) == true
    }

    /** Get the two permissions: to control the VPN app, and for that app to open a VPN. Only asked the first time. */
    AsyncFunction("prepare") { promise: Promise ->
      waiting?.reject(CodedException("REPLACED", "Replaced by a newer request", null))
      waiting = promise
      if (service != null) {
        askNext()
      } else if (!bind()) {
        wakeUp()
      }
    }

    /** Returns once the request is handed over. What happens next arrives as onStatus events. */
    AsyncFunction("start") { config: String ->
      val api = service ?: throw CodedException("NO_SERVICE", "The VPN app is not connected", null)
      api.registerStatusCallback(callback)
      api.startVPN(config)
    }

    AsyncFunction("stop") {
      service?.disconnect()
    }

    /** Write files where the user can see them. Since Android 11 an app may do so in Documents without a permission. */
    AsyncFunction("writeDocuments") { folder: String, files: Map<String, String> ->
      val target = File(documents(), folder)
      if (!target.isDirectory && !target.mkdirs()) throw CodedException("NO_FOLDER", "Cannot create $folder", null)
      // Another VPN file from before is out of date.
      target.listFiles { file -> file.extension == "ovpn" && file.name !in files }?.forEach { it.delete() }
      val written = files.map { (name, text) -> File(target, name).apply { writeText(text) }.path }
      // Makes them show up over USB too.
      MediaScannerConnection.scanFile(context, written.toTypedArray(), null, null)
    }

    AsyncFunction("deleteDocuments") { folder: String ->
      File(documents(), folder).deleteRecursively()
    }

    /** Close the screen and take it off the list of recent apps. */
    AsyncFunction("closeApp") { appContext.currentActivity?.let { activity -> activity.runOnUiThread { activity.finishAndRemoveTask() } } }

    /** End everything: the status, the screens and the process. The planned punches stay with Android. */
    AsyncFunction("quitApp") {
      StatusService.hide(context)
      (context.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager).appTasks.forEach { it.finishAndRemoveTask() }
      // Leaves the screens a moment to close.
      Handler(Looper.getMainLooper()).postDelayed({ Process.killProcess(Process.myPid()) }, 500)
    }

    /** Scan a QR code with the camera. Returns its text, or null when the user went back. */
    AsyncFunction("scanQr") { prompt: String, promise: Promise ->
      scanning?.resolve(null)
      scanning = promise
      val options = ScanOptions().setCaptureActivity(ScanActivity::class.java).setOrientationLocked(false)
        .setDesiredBarcodeFormats(ScanOptions.QR_CODE).setBeepEnabled(false).setPrompt(prompt)
      try {
        appContext.throwingActivity.startActivityForResult(options.createScanIntent(context), SCAN)
      } catch (error: Exception) {
        scanning = null
        promise.reject(CodedException("NO_CAMERA", error.message ?: "Cannot open the scanner", error))
      }
    }

    /** Let the user choose files of any type. Returns the uri, name and mimeType of each, none when the user went back. */
    AsyncFunction("pickFiles") { promise: Promise ->
      picking?.resolve(emptyList<Any>())
      picking = promise
      try {
        openFilePicker()
      } catch (error: Exception) {
        picking = null
        promise.reject(CodedException("NO_PICKER", error.message ?: "Cannot open the file picker", error))
      }
    }

    /** The texts of the QR codes in a picture. */
    AsyncFunction("readQr") { uri: String -> QrReader.read(context, Uri.parse(uri)) }

    /** Write a new text file to Download. Never replaces one: the user may have filled it in. Returns its address. */
    AsyncFunction("writeDownload") { name: String, text: String ->
      if (Build.VERSION.SDK_INT < 29) throw CodedException("TOO_OLD", "Needs Android 10", null)
      val resolver = context.contentResolver
      val values = ContentValues().apply {
        put(MediaStore.MediaColumns.DISPLAY_NAME, name)
        put(MediaStore.MediaColumns.MIME_TYPE, "text/plain")
        put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS)
      }
      val uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values) ?: throw CodedException("NO_FILE", "Cannot create $name", null)
      resolver.openOutputStream(uri)!!.use { it.write(text.toByteArray()) }
      uri.toString()
    }

    /** Let the user pick an app to edit a text file with, or to send it with. */
    AsyncFunction("openText") { address: String, isSent: Boolean ->
      val uri = Uri.parse(address)
      val intent = if (isSent) Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_STREAM, uri)
        else Intent(Intent.ACTION_VIEW).setDataAndType(uri, "text/plain")
      intent.clipData = ClipData.newRawUri("", uri)
      intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or (if (isSent) 0 else Intent.FLAG_GRANT_WRITE_URI_PERMISSION))
      appContext.throwingActivity.startActivity(Intent.createChooser(intent, null))
    }

    /** The times at which the app punches by itself, in milliseconds since 1970. Replaces the earlier ones. */
    AsyncFunction("planPunches") { times: List<Double> -> PunchAlarm.plan(context, times.map { it.toLong() }) }

    /** `states` is JSON, see StatusService. */
    AsyncFunction("showStatus") { states: String -> StatusService.show(context, states) }
    /** "allowed", "blocked", or "none" on phones without this permission or when it cannot be told. */
    Function("autoStart") {
      if (autoStartPage().resolveActivity(context.packageManager) == null) return@Function "none"
      runCatching {
        val check = AppOpsManager::class.java.getMethod("checkOpNoThrow", Int::class.java, Int::class.java, String::class.java)
        val mode = check.invoke(context.getSystemService(Context.APP_OPS_SERVICE), MIUI_OP_AUTO_START, Process.myUid(), context.packageName)
        if (mode == AppOpsManager.MODE_ALLOWED) "allowed" else "blocked"
      }.getOrDefault("none")
    }

    Function("hasNotifications") {
      (context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).areNotificationsEnabled()
    }
    AsyncFunction("openNotifications") {
      appContext.throwingActivity.startActivity(Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName))
    }

    /** Whether Android lets the app run while the phone sleeps. */
    Function("isBatteryFree") {
      (context.getSystemService(Context.POWER_SERVICE) as PowerManager).isIgnoringBatteryOptimizations(context.packageName)
    }
    AsyncFunction("askBattery") {
      appContext.throwingActivity.startActivity(Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:${context.packageName}")))
    }

    AsyncFunction("openAutoStart") { appContext.throwingActivity.startActivity(autoStartPage()) }
    AsyncFunction("hideStatus") { StatusService.hide(context) }

    OnActivityResult { _, payload ->
      if (payload.requestCode == SCAN) {
        val promise = scanning
        scanning = null
        try {
          val text = ScanIntentResult.parseActivityResult(payload.resultCode, payload.data).contents
          val isAllowed = context.checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED
          if (text == null && !isAllowed) promise?.reject(CodedException("NO_PERMISSION", "The camera is not allowed", null))
          else promise?.resolve(text)
        } catch (error: Exception) {
          promise?.reject(CodedException("NO_CAMERA", error.message ?: "Cannot read the scanned code", error))
        }
      } else if (payload.requestCode == PICK) {
        val promise = picking
        picking = null
        try {
          promise?.resolve(if (payload.resultCode == Activity.RESULT_OK) chosenFiles(payload.data) else emptyList())
        } catch (error: Exception) {
          promise?.reject(CodedException("NO_FILE", error.message ?: "Cannot read the chosen files", error))
        }
      } else if (payload.requestCode == WAKE_UP) {
        if (!bind()) finish("NO_SERVICE")
      } else if (payload.requestCode == ASK_CONTROL || payload.requestCode == ASK_VPN) {
        if (payload.resultCode == Activity.RESULT_OK) askNext() else finish("REFUSED")
      }
    }

    OnDestroy {
      runCatching { context.unbindService(connection) }
    }
  }

  /**
   * Names the picker of Android: Xiaomi replaces an unnamed one with its own, which shows little but pictures.
   * Phones without it get whatever they have.
   */
  private fun openFilePicker() {
    val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*")
      .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
    for (picker in FILE_PICKERS) {
      try {
        return appContext.throwingActivity.startActivityForResult(Intent(intent).setPackage(picker), PICK)
      } catch (_: ActivityNotFoundException) {
        // Try the next one.
      }
    }
    appContext.throwingActivity.startActivityForResult(intent, PICK)
  }

  private fun chosenFiles(data: Intent?): List<Map<String, String?>> {
    // Several files come in clipData, a single one in data.
    val clip = data?.clipData
    val uris = if (clip != null) List(clip.itemCount) { clip.getItemAt(it).uri } else listOfNotNull(data?.data)
    return uris.map { uri ->
      val name = context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)
        ?.use { if (it.moveToFirst()) it.getString(0) else null }
      mapOf("uri" to uri.toString(), "name" to (name ?: uri.lastPathSegment), "mimeType" to context.contentResolver.getType(uri))
    }
  }

  private fun autoStartPage() =
    Intent().setClassName("com.miui.securitycenter", "com.miui.permcenter.autostart.AutoStartManagementActivity")

  private fun documents() = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOCUMENTS)

  private fun bind() = context.bindService(Intent(SERVICE).setPackage(OPENVPN), connection, Context.BIND_AUTO_CREATE)

  /**
   * Xiaomi and others refuse to start the service of an app that was swiped away, but do let its screens open.
   * This one only checks the VPN permission and closes itself.
   */
  private fun wakeUp() {
    try {
      val screen = Intent().setClassName(OPENVPN, "$OPENVPN.api.GrantPermissionsActivity")
      appContext.throwingActivity.startActivityForResult(screen, WAKE_UP)
    } catch (error: Exception) {
      finish("NO_SERVICE", error)
    }
  }

  private fun askNext() {
    if (waiting == null) return
    try {
      val api = service ?: return finish("NO_SERVICE")
      val control = api.prepare(context.packageName)
      if (control != null) return appContext.throwingActivity.startActivityForResult(control, ASK_CONTROL)
      val vpn = api.prepareVPNService()
      if (vpn != null) return appContext.throwingActivity.startActivityForResult(vpn, ASK_VPN)
      finish(null)
    } catch (error: Exception) {
      finish("FAILED", error)
    }
  }

  private fun finish(code: String?, cause: Throwable? = null) {
    val promise = waiting
    waiting = null
    if (code == null) promise?.resolve(null) else promise?.reject(CodedException(code, cause?.message ?: code, cause))
  }
}
