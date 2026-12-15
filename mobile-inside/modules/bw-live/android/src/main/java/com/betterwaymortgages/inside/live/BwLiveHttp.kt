package com.betterwaymortgages.inside.live

import android.content.Context
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

/** Background JSON requests issued by notifications and live-ack deduplication. */
object BwLiveHttp {
  fun applyHeaders(conn: HttpURLConnection, cfg: LiveConfig) {
    for ((k, v) in cfg.headers) {
      if (k.equals("authorization", ignoreCase = true)) continue
      conn.setRequestProperty(k, v)
    }
    conn.setRequestProperty("X-BW-Client", "native")
    conn.setRequestProperty("Authorization", "Bearer ${cfg.token}")
  }

  /** POSTs JSON to the first Betterway OS address that answers. Returns HTTP status (0 on network error). */
  fun post(ctx: Context, path: String, body: JSONObject): Int {
    val cfg = BwLiveStore.load(ctx) ?: return 0
    for (base in cfg.baseUrls) {
      var conn: HttpURLConnection? = null
      try {
        conn = (URL(base.trimEnd('/') + path).openConnection() as HttpURLConnection).apply {
          requestMethod = "POST"
          connectTimeout = 12_000
          readTimeout = 15_000
          doOutput = true
          setRequestProperty("Content-Type", "application/json")
          setRequestProperty("Accept", "application/json")
        }
        applyHeaders(conn, cfg)
        conn.outputStream.use { it.write(body.toString().toByteArray(Charsets.UTF_8)) }
        val code = conn.responseCode
        try {
          (if (code >= 400) conn.errorStream else conn.inputStream)?.use { it.readBytes() }
        } catch (_: Exception) {
          /* ignore */
        }
        if (code in 502..526) continue
        return code
      } catch (_: Exception) {
        conn?.disconnect()
      }
    }
    return 0
  }
}
