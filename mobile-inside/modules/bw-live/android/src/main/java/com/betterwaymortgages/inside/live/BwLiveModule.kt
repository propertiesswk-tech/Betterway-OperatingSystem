package com.betterwaymortgages.inside.live

import android.annotation.SuppressLint
import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import android.view.WindowManager
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record

class StartOptions : Record {
  @Field val baseUrls: List<String> = emptyList()
  @Field val token: String = ""
  @Field val userId: Double = 0.0
  @Field val headers: Map<String, String> = emptyMap()
  @Field val pushToken: String? = null
}

/**
 * Expo Modules bridge for Betterway Inside:
 * - starts/stops the always-on foreground SSE service (`BwLiveService`),
 * - toggles `WindowManager.LayoutParams.FLAG_SECURE` on Client Privacy Vault screens,
 * - manages notification channels, ringtone playback, and Android battery/full-screen settings.
 */
class BwLiveModule : Module() {
  private var ringtone: android.media.Ringtone? = null
  private val secureLock = Any()
  private var secureRefCount = 0

  private val ctx: Context
    get() = appContext.reactContext?.applicationContext ?: throw IllegalStateException("No Android context")

  private fun applyScreenSecure(enabled: Boolean) {
    val activity = appContext.currentActivity ?: return
    activity.runOnUiThread {
      try {
        if (enabled) {
          activity.window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        } else {
          activity.window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)
        }
      } catch (_: Exception) {
        /* ignore window state race during teardown */
      }
    }
  }

  override fun definition() = ModuleDefinition {
    Name("BwLive")

    OnActivityEntersForeground { BwLiveService.onVisibilityChanged(true) }
    OnActivityEntersBackground { BwLiveService.onVisibilityChanged(false) }

    Function("start") { opts: StartOptions ->
      if (opts.token.isBlank() || opts.baseUrls.isEmpty()) return@Function false
      BwLiveStore.save(ctx, LiveConfig(opts.baseUrls, opts.token, opts.userId.toLong(), opts.headers, opts.pushToken))
      BwLiveService.onVisibilityChanged(true)
      BwLiveService.start(ctx, refresh = true)
      true
    }

    Function("stop") {
      synchronized(secureLock) { secureRefCount = 0 }
      applyScreenSecure(false)
      BwLiveStore.clear(ctx)
      BwLiveService.stop(ctx)
      BwLiveNotifier.clearAll(ctx)
    }

    Function("isRunning") { BwLiveService.instance != null }
    Function("isConnected") { BwLiveService.connected }

    Function("ensureChannels") { BwLiveNotifier.ensureChannels(ctx) }

    Function("setActiveThread") { threadId: Double ->
      val tid = threadId.toLong()
      BwLiveService.activeThreadId = tid
      if (tid > 0) BwLiveNotifier.clearThread(ctx, tid)
    }

    Function("clearThread") { threadId: Double -> BwLiveNotifier.clearThread(ctx, threadId.toLong()) }

    Function("setOngoingCall") { callId: String, title: String, video: Boolean ->
      if (callId.isBlank()) BwLiveService.clearOngoing(ctx)
      else BwLiveService.setOngoing(ctx, OngoingCall(callId, title.ifBlank { "Betterway call" }, video, System.currentTimeMillis()))
    }

    Function("cancelCallAlert") { callId: String ->
      BwLiveNotifier.cancelCall(ctx, callId)
      BwLiveService.forgetRinging(callId)
    }

    /**
     * Toggles Android FLAG_SECURE on the host activity window so screenshots, screen recording,
     * and app-switcher thumbnails are blocked while viewing Client Privacy Vault leads.
     */
    Function("setScreenSecure") { enabled: Boolean ->
      applyScreenSecure(enabled)
      null
    }

    Function("acquireScreenSecure") {
      val next = synchronized(secureLock) {
        secureRefCount += 1
        secureRefCount
      }
      if (next == 1) applyScreenSecure(true)
      next
    }

    Function("releaseScreenSecure") {
      val next = synchronized(secureLock) {
        if (secureRefCount > 0) secureRefCount -= 1
        secureRefCount
      }
      if (next == 0) applyScreenSecure(false)
      next
    }

    Function("resetScreenSecure") {
      synchronized(secureLock) { secureRefCount = 0 }
      applyScreenSecure(false)
      null
    }

    Function("batteryUnrestricted") {
      val pm = ctx.getSystemService(Context.POWER_SERVICE) as PowerManager
      pm.isIgnoringBatteryOptimizations(ctx.packageName)
    }

    Function("openBatterySettings") {
      val declared = ctx.checkSelfPermission(android.Manifest.permission.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS) == android.content.pm.PackageManager.PERMISSION_GRANTED
      @SuppressLint("BatteryLife")
      val ask = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:${ctx.packageName}"))
      if (!declared || !launch(ask)) launch(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS))
    }

    Function("canUseFullScreen") {
      if (Build.VERSION.SDK_INT >= 34) {
        ctx.getSystemService(NotificationManager::class.java)?.canUseFullScreenIntent() ?: false
      } else {
        true
      }
    }

    Function("openFullScreenSettings") {
      if (Build.VERSION.SDK_INT >= 34) {
        if (!launch(Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, Uri.parse("package:${ctx.packageName}")))) openAppNotificationSettings()
      } else {
        openAppNotificationSettings()
      }
    }

    Function("openNotificationSettings") { openAppNotificationSettings() }

    Function("startRingtone") {
      if (ringtone?.isPlaying == true) return@Function null
      val uri = android.media.RingtoneManager.getDefaultUri(android.media.RingtoneManager.TYPE_RINGTONE) ?: return@Function null
      ringtone = android.media.RingtoneManager.getRingtone(ctx, uri)?.apply {
        audioAttributes = android.media.AudioAttributes.Builder()
          .setUsage(android.media.AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
          .setContentType(android.media.AudioAttributes.CONTENT_TYPE_SONIFICATION)
          .build()
        if (Build.VERSION.SDK_INT >= 28) isLooping = true
        play()
      }
    }

    Function("stopRingtone") {
      ringtone?.stop()
      ringtone = null
    }

    OnDestroy {
      synchronized(secureLock) { secureRefCount = 0 }
      applyScreenSecure(false)
      ringtone?.stop()
      ringtone = null
    }
  }

  private fun openAppNotificationSettings() {
    val i = Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, ctx.packageName)
    if (!launch(i)) launch(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${ctx.packageName}")))
  }

  private fun launch(i: Intent): Boolean = try {
    val activity = appContext.currentActivity
    if (activity != null) activity.startActivity(i) else ctx.startActivity(i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    true
  } catch (_: Exception) {
    false
  }
}
