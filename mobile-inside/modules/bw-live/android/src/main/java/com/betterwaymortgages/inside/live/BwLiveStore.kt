package com.betterwaymortgages.inside.live

import android.content.Context
import android.content.SharedPreferences
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import org.json.JSONArray
import org.json.JSONObject
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * Persists the minimal config the background service needs to reconnect to Betterway OS
 * after a reboot or app update. The bearer token is encrypted using an Android Keystore AES-256-GCM key.
 */
data class LiveConfig(
  val baseUrls: List<String>,
  val token: String,
  val userId: Long,
  val headers: Map<String, String>,
  val pushToken: String?,
)

object BwLiveStore {
  private const val PREFS = "bw_live"
  private const val KEY_ALIAS = "bw_live_session_key"
  private const val K_URLS = "urls"
  private const val K_TOKEN = "token"
  private const val K_USER = "user"
  private const val K_HEADERS = "headers"
  private const val K_PUSH = "push"
  private const val K_ENABLED = "enabled"

  private fun prefs(ctx: Context): SharedPreferences = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

  fun save(ctx: Context, cfg: LiveConfig) {
    val enc = encrypt(cfg.token) ?: return
    prefs(ctx).edit()
      .putString(K_URLS, JSONArray(cfg.baseUrls).toString())
      .putString(K_TOKEN, enc)
      .putLong(K_USER, cfg.userId)
      .putString(K_HEADERS, JSONObject(cfg.headers as Map<*, *>).toString())
      .putString(K_PUSH, cfg.pushToken ?: "")
      .putBoolean(K_ENABLED, true)
      .apply()
  }

  fun clear(ctx: Context) {
    prefs(ctx).edit().clear().apply()
  }

  fun isEnabled(ctx: Context): Boolean = prefs(ctx).getBoolean(K_ENABLED, false)

  fun load(ctx: Context): LiveConfig? {
    val p = prefs(ctx)
    if (!p.getBoolean(K_ENABLED, false)) return null
    val token = p.getString(K_TOKEN, null)?.let { decrypt(it) } ?: return null
    val urls = try {
      val arr = JSONArray(p.getString(K_URLS, "[]"))
      (0 until arr.length()).map { arr.getString(it) }.filter { it.startsWith("https://") || it.startsWith("http://") }
    } catch (_: Exception) {
      emptyList()
    }
    if (urls.isEmpty()) return null
    val headers = mutableMapOf<String, String>()
    try {
      val obj = JSONObject(p.getString(K_HEADERS, "{}") ?: "{}")
      for (k in obj.keys()) headers[k] = obj.optString(k)
    } catch (_: Exception) {
      /* keep defaults */
    }
    val push = p.getString(K_PUSH, "")?.takeIf { it.isNotBlank() }
    return LiveConfig(urls, token, p.getLong(K_USER, 0L), headers, push)
  }

  // ---------------------------------------------------------------- Keystore AES-GCM

  private fun key(): SecretKey {
    val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
    (ks.getKey(KEY_ALIAS, null) as? SecretKey)?.let { return it }
    val gen = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
    gen.init(
      KeyGenParameterSpec.Builder(KEY_ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
        .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
        .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
        .setKeySize(256)
        .build(),
    )
    return gen.generateKey()
  }

  private fun encrypt(plain: String): String? = try {
    val c = Cipher.getInstance("AES/GCM/NoPadding")
    c.init(Cipher.ENCRYPT_MODE, key())
    val out = c.doFinal(plain.toByteArray(Charsets.UTF_8))
    Base64.encodeToString(c.iv, Base64.NO_WRAP) + ":" + Base64.encodeToString(out, Base64.NO_WRAP)
  } catch (_: Exception) {
    null
  }

  private fun decrypt(stored: String): String? = try {
    val parts = stored.split(":")
    val iv = Base64.decode(parts[0], Base64.NO_WRAP)
    val data = Base64.decode(parts[1], Base64.NO_WRAP)
    val c = Cipher.getInstance("AES/GCM/NoPadding")
    c.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, iv))
    String(c.doFinal(data), Charsets.UTF_8)
  } catch (_: Exception) {
    null
  }
}
