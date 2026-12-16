package com.betterwaymortgages.inside.live

import android.Manifest
import android.app.NotificationManager
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.net.ConnectivityManager
import android.net.Network
import android.os.Build
import android.os.IBinder
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.URL
import java.time.Instant
import java.util.Collections
import java.util.concurrent.ConcurrentLinkedQueue
import java.util.concurrent.Executors

/**
 * Betterway Inside's always-on foreground SSE service: maintains one live connection to
 * Betterway OS (`GET /api/inside/stream`), posts deduplication acks to `POST /api/inside/live-ack`
 * so FCM never duplicates live alerts, reconnects on network change/reboot/update, and holds
 * the microphone foreground service type during active LiveKit voice/video calls.
 */
class BwLiveService : Service() {
  companion object {
    private const val ACTION_START = "com.betterwaymortgages.inside.live.START"
    private const val ACTION_REFRESH = "com.betterwaymortgages.inside.live.REFRESH"
    private const val ACTION_STOP = "com.betterwaymortgages.inside.live.STOP"
    private const val ACTION_UPDATE = "com.betterwaymortgages.inside.live.UPDATE"

    @Volatile var instance: BwLiveService? = null
    @Volatile var appVisible = false
    @Volatile var lastBackgroundAtMs = 0L
    @Volatile var activeThreadId = 0L
    @Volatile var connected = false
    @Volatile private var ongoing: OngoingCall? = null
    private val ringing: MutableSet<String> = Collections.synchronizedSet(mutableSetOf())

    fun onVisibilityChanged(visible: Boolean) {
      appVisible = visible
      if (visible) {
        lastBackgroundAtMs = 0L
        val svc = instance
        if (svc != null && !connected) svc.wakeFromStandby()
      } else if (lastBackgroundAtMs == 0L) {
        lastBackgroundAtMs = System.currentTimeMillis()
      }
    }

    fun start(ctx: Context, refresh: Boolean) {
      val intent = Intent(ctx, BwLiveService::class.java).setAction(if (refresh) ACTION_REFRESH else ACTION_START)
      try {
        ContextCompat.startForegroundService(ctx, intent)
      } catch (_: Exception) {
        /* not permitted from background right now; retried next time the app opens */
      }
    }

    fun stop(ctx: Context) {
      ongoing = null
      ringing.clear()
      try {
        ctx.startService(Intent(ctx, BwLiveService::class.java).setAction(ACTION_STOP))
      } catch (_: Exception) {
        ctx.stopService(Intent(ctx, BwLiveService::class.java))
      }
    }

    fun setOngoing(ctx: Context, call: OngoingCall?) {
      ongoing = call
      if (call != null) {
        ringing.remove(call.callId)
        BwLiveNotifier.cancelCall(ctx, call.callId)
        if (!connected) instance?.wakeFromStandby()
      }
      if (instance != null || call != null) {
        try {
          ContextCompat.startForegroundService(ctx, Intent(ctx, BwLiveService::class.java).setAction(ACTION_UPDATE))
        } catch (_: Exception) {
          /* ignore */
        }
      }
    }

    fun clearOngoing(ctx: Context) = setOngoing(ctx, null)

    fun forgetRinging(callId: String) {
      ringing.remove(callId)
    }
  }

  @Volatile private var running = false
  @Volatile private var conn: HttpURLConnection? = null
  @Volatile private var attempt = 0
  private var worker: Thread? = null
  private val sleeper = Object()
  private var netCallback: ConnectivityManager.NetworkCallback? = null
  private val ackQueue = ConcurrentLinkedQueue<String>()
  private val ackSender = Executors.newSingleThreadExecutor { r -> Thread(r, "bw-live-ack").apply { isDaemon = true } }

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onCreate() {
    super.onCreate()
    instance = this
    BwLiveNotifier.ensureChannels(this)
    registerNetworkWatch()
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    goForeground()
    when (intent?.action) {
      ACTION_STOP -> {
        shutdown()
        return START_NOT_STICKY
      }
      ACTION_REFRESH -> reconnectNow()
    }
    if (BwLiveStore.load(this) == null) {
      shutdown()
      return START_NOT_STICKY
    }
    ensureWorker()
    return START_STICKY
  }

  override fun onDestroy() {
    running = false
    connected = false
    instance = null
    try {
      conn?.disconnect()
    } catch (_: Exception) {
      /* ignore */
    }
    unregisterNetworkWatch()
    synchronized(sleeper) { sleeper.notifyAll() }
    ackSender.shutdown()
    super.onDestroy()
  }

  private fun shutdown() {
    running = false
    connected = false
    try {
      conn?.disconnect()
    } catch (_: Exception) {
      /* ignore */
    }
    ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
    stopSelf()
  }

  private fun goForeground() {
    val call = ongoing
    val n = BwLiveNotifier.statusNotification(this, connected, call)
    val micGranted = ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
    val withMic = call != null && micGranted
    try {
      when {
        Build.VERSION.SDK_INT >= 34 -> {
          var type = ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE
          if (withMic) type = type or ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
          startForeground(BwLiveNotifier.STATUS_ID, n, type)
        }
        Build.VERSION.SDK_INT >= 30 && withMic ->
          startForeground(BwLiveNotifier.STATUS_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE)
        else -> startForeground(BwLiveNotifier.STATUS_ID, n)
      }
    } catch (_: Exception) {
      try {
        if (Build.VERSION.SDK_INT >= 34) startForeground(BwLiveNotifier.STATUS_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
        else startForeground(BwLiveNotifier.STATUS_ID, n)
      } catch (_: Exception) {
        /* ignore */
      }
    }
  }

  private fun refreshStatus() {
    val nm = getSystemService(NotificationManager::class.java) ?: return
    try {
      nm.notify(BwLiveNotifier.STATUS_ID, BwLiveNotifier.statusNotification(this, connected, ongoing))
    } catch (_: SecurityException) {
      /* notifications disabled */
    }
  }

  private fun setConnected(v: Boolean) {
    if (connected == v) return
    connected = v
    if (ongoing == null) refreshStatus()
  }

  // ------------------------------------------------------------------ network

  private fun registerNetworkWatch() {
    val cm = getSystemService(ConnectivityManager::class.java) ?: return
    val cb = object : ConnectivityManager.NetworkCallback() {
      override fun onAvailable(network: Network) = reconnectNow()
      override fun onLost(network: Network) {
        try {
          conn?.disconnect()
        } catch (_: Exception) {
          /* ignore */
        }
      }
    }
    try {
      cm.registerDefaultNetworkCallback(cb)
      netCallback = cb
    } catch (_: Exception) {
      /* ignore */
    }
  }

  private fun unregisterNetworkWatch() {
    val cm = getSystemService(ConnectivityManager::class.java) ?: return
    netCallback?.let {
      try {
        cm.unregisterNetworkCallback(it)
      } catch (_: Exception) {
        /* ignore */
      }
    }
    netCallback = null
  }

  private fun wakeFromStandby() {
    attempt = 0
    synchronized(sleeper) { sleeper.notifyAll() }
  }

  private fun reconnectNow() {
    attempt = 0
    try {
      conn?.disconnect()
    } catch (_: Exception) {
      /* ignore */
    }
    synchronized(sleeper) { sleeper.notifyAll() }
  }

  private fun shouldParkForFcmStandby(cfg: LiveConfig): Boolean {
    if (appVisible || ongoing != null || ringing.isNotEmpty()) return false
    if (cfg.pushToken.isNullOrBlank()) return false
    val bgSince = lastBackgroundAtMs
    return bgSince > 0L && (System.currentTimeMillis() - bgSince) >= 60_000L
  }

  // ------------------------------------------------------------------ live SSE stream

  private fun ensureWorker() {
    if (running && worker?.isAlive == true) return
    running = true
    worker = Thread({ loop() }, "bw-live").apply {
      isDaemon = true
      start()
    }
  }

  private fun loop() {
    while (running) {
      val cfg = BwLiveStore.load(this)
      if (cfg == null) {
        running = false
        android.os.Handler(mainLooper).post { shutdown() }
        return
      }
      if (shouldParkForFcmStandby(cfg)) {
        setConnected(false)
        synchronized(sleeper) {
          try {
            sleeper.wait(300_000L)
          } catch (_: InterruptedException) {
            /* wake up */
          }
        }
        continue
      }
      when (readStream(cfg)) {
        Outcome.SIGNED_OUT -> {
          BwLiveStore.clear(this)
          running = false
          android.os.Handler(mainLooper).post { shutdown() }
          return
        }
        Outcome.BUSY -> attempt = maxOf(attempt, 4)
        Outcome.DROPPED -> Unit
      }
      setConnected(false)
      if (!running) return
      val delay = minOf(60_000L, 2_000L shl minOf(attempt, 5))
      attempt += 1
      synchronized(sleeper) {
        try {
          sleeper.wait(delay)
        } catch (_: InterruptedException) {
          /* wake up */
        }
      }
    }
  }

  private enum class Outcome { DROPPED, SIGNED_OUT, BUSY }

  private fun readStream(cfg: LiveConfig): Outcome {
    for (base in cfg.baseUrls) {
      if (!running) return Outcome.DROPPED
      var c: HttpURLConnection? = null
      try {
        c = (URL(base.trimEnd('/') + "/api/inside/stream").openConnection() as HttpURLConnection).apply {
          connectTimeout = 15_000
          readTimeout = 135_000
          setRequestProperty("Accept", "text/event-stream")
          setRequestProperty("Cache-Control", "no-cache")
          setRequestProperty("X-BW-Live-Service", "1")
          cfg.pushToken?.let { setRequestProperty("X-BW-Live-Push-Token", it) }
        }
        BwLiveHttp.applyHeaders(c, cfg)
        conn = c
        val code = c.responseCode
        if (code == 401) return Outcome.SIGNED_OUT
        if (code == 429) return Outcome.BUSY
        if (code != 200) continue
        BufferedReader(InputStreamReader(c.inputStream, Charsets.UTF_8)).use { reader ->
          var event = "message"
          val data = StringBuilder()
          while (running) {
            val line = reader.readLine() ?: break
            when {
              line.isEmpty() -> {
                if (data.isNotEmpty()) dispatch(cfg, event, data.toString())
                event = "message"
                data.setLength(0)
              }
              line.startsWith(":") -> {
                if (shouldParkForFcmStandby(cfg)) break
              }
              line.startsWith("event:") -> event = line.substring(6).trim()
              line.startsWith("data:") -> {
                if (data.isNotEmpty()) data.append('\n')
                data.append(line.substring(5).trimStart())
              }
            }
          }
        }
        return Outcome.DROPPED
      } catch (_: Exception) {
        /* back off and retry */
      } finally {
        try {
          c?.disconnect()
        } catch (_: Exception) {
          /* ignore */
        }
        if (conn === c) conn = null
      }
    }
    return Outcome.DROPPED
  }

  private fun dispatch(cfg: LiveConfig, event: String, raw: String) {
    try {
      when (event) {
        "ready" -> {
          attempt = 0
          setConnected(true)
        }
        "chat" -> onChat(cfg, JSONObject(raw))
        "notify", "notification" -> onNotify(cfg, JSONObject(raw))
      }
    } catch (_: Exception) {
      /* malformed event must never kill the live stream */
    }
  }

  /**
   * Posts live-ack to `POST /api/inside/live-ack` with `{ eventId, deviceToken, ttlSec }`
   * so Betterway OS deduplicates backup FCM push delivery for events already delivered live.
   */
  private fun ack(cfg: LiveConfig, eventId: String) {
    if (eventId.isBlank()) return
    ackQueue.add(eventId)
    try {
      ackSender.execute {
        while (true) {
          val nextId = ackQueue.poll() ?: break
          val body = JSONObject()
            .put("eventId", nextId)
            .put("deviceToken", cfg.pushToken ?: "")
            .put("ttlSec", 120)
          BwLiveHttp.post(this, "/api/inside/live-ack", body)
        }
      }
    } catch (_: Exception) {
      /* shutting down */
    }
  }

  private fun onChat(cfg: LiveConfig, e: JSONObject) {
    when (e.optString("type")) {
      "message" -> {
        val nested = e.optJSONObject("message")
        val tid = if (e.has("threadId")) e.optLong("threadId") else e.optLong("thread_id")
        if (tid <= 0) return
        val mid = nested?.optLong("id") ?: e.optLong("messageId")
        val senderId = nested?.optLong("user_id") ?: e.optLong("userId")
        if (mid > 0) ack(cfg, "chat:$mid:${cfg.userId}")
        if (senderId == cfg.userId) {
          BwLiveNotifier.clearThread(this, tid)
          return
        }
        if (e.optBoolean("muted")) return
        if (appVisible && activeThreadId == tid) return
        val kind = nested?.optString("kind") ?: e.optString("kind")
        if (kind == "system" || kind == "deleted") return
        val sender = (nested?.optString("name") ?: e.optString("senderName")).ifBlank { "Betterway team" }
        val group = e.optBoolean("group")
        val title = e.optString("thread_title").ifBlank { if (group) "Group" else sender }
        val iso = nested?.optString("created_at") ?: e.optString("createdAt")
        val time = parseTime(iso)
        val preview = if (nested != null) previewOf(nested) else e.optString("body").trim().ifBlank { "New message" }.take(500)
        BwLiveNotifier.showMessage(this, tid, title, group, sender, preview, time)
      }
      "call" -> onCall(cfg, e.optJSONObject("call") ?: e)
    }
  }

  private fun previewOf(msg: JSONObject): String {
    val body = msg.optString("body").trim()
    val file = msg.optJSONObject("file")
    val mime = file?.optString("mime").orEmpty()
    val kind = msg.optString("kind")
    return when {
      kind == "voice" || mime.startsWith("audio/") -> "Voice message"
      kind == "location" -> "Location"
      mime.startsWith("image/") -> if (body.isNotEmpty()) "Photo: $body" else "Photo"
      mime.startsWith("video/") -> if (body.isNotEmpty()) "Video: $body" else "Video"
      file != null -> "File: ${file.optString("name").ifBlank { "Attachment" }}"
      body.isNotEmpty() -> body.take(500)
      else -> "New message"
    }
  }

  private fun onCall(cfg: LiveConfig, call: JSONObject) {
    val me = cfg.userId.toString()
    val id = call.optString("id").ifBlank { call.optString("callId") }
    if (id.isEmpty()) return
    val status = call.optString("status", "ringing")
    val terminal = status != "ringing" && status != "accepted"
    val isCaller = call.optString("callerId") == me
    val group = call.optJSONObject("group")
    val video = call.optBoolean("video") || call.optString("kind") == "video"
    val ringsForMe = !terminal && !isCaller && if (group == null) {
      status == "ringing" && (call.optString("calleeId").isEmpty() || call.optString("calleeId") == me)
    } else {
      val joined = group.optJSONArray("joined")
      val declined = group.optJSONArray("declined")
      val invitees = group.optJSONArray("invitees")
      fun has(arr: org.json.JSONArray?, pick: (Int) -> String) = arr != null && (0 until arr.length()).any { pick(it) == me }
      !has(joined) { joined!!.optString(it) } && !has(declined) { declined!!.optString(it) } &&
        has(invitees) { invitees!!.optJSONObject(it)?.optString("id") ?: "" }
    }
    val name = if (group != null) group.optString("title").ifBlank { "Group call" } else call.optString("callerName").ifBlank { "Betterway team" }
    val roomName = call.optString("roomName").ifBlank { call.optString("roomId").ifBlank { "bw-room-$id" } }
    if (ringsForMe) {
      ack(cfg, "call:$id")
      if (ongoing?.callId == id) return
      if (ringing.add(id) && !appVisible) BwLiveNotifier.showIncomingCall(this, id, name, video, group != null, roomName)
      return
    }
    if (ringing.remove(id)) {
      BwLiveNotifier.cancelCall(this, id)
      val answeredByMe = group?.optJSONArray("joined")?.let { arr -> (0 until arr.length()).any { arr.optString(it) == me } } ?: (status == "accepted" || call.has("answeredAt"))
      if ((status == "missed" || status == "cancelled") && !answeredByMe) BwLiveNotifier.showMissedCall(this, id, name, video)
    }
    if (terminal && ongoing?.callId == id) clearOngoing(this)
  }

  private fun onNotify(cfg: LiveConfig, n: JSONObject) {
    val id = n.optLong("id", System.currentTimeMillis() and 0x7fffffff)
    val liveKey = n.optString("liveKey").ifBlank { "ops:$id" }
    ack(cfg, liveKey)
    val title = n.optString("title")
    val body = n.optString("body")
    val kind = n.optString("kind").ifBlank { n.optString("channel") }
    val link = n.optString("link").ifBlank { n.optString("url") }
    if (kind == "chat" && appVisible && activeThreadId > 0) return
    BwLiveNotifier.showAlert(this, id, title, body, link, urgent = kind == "sos" || kind == "call")
  }

  private fun parseTime(iso: String): Long = try {
    Instant.parse(iso).toEpochMilli()
  } catch (_: Exception) {
    System.currentTimeMillis()
  }
}
