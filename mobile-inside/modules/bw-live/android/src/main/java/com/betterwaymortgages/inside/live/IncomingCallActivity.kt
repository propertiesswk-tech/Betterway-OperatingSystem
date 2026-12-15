package com.betterwaymortgages.inside.live

import android.app.Activity
import android.app.KeyguardManager
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.WindowManager
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import org.json.JSONObject
import java.lang.ref.WeakReference

/**
 * Full-screen lock-screen incoming LiveKit/PBX call UI for Betterway Inside.
 * Styled in Sovereign DIFC light palette (#F1EFE9 canvas, #070E1A ink, #0E6954 Emerald, #D7B158 Gold).
 */
class IncomingCallActivity : Activity() {
  companion object {
    const val ACTION_ANSWER = "com.betterwaymortgages.inside.live.ANSWER"
    private const val EXTRA_CALL = "callId"
    private const val EXTRA_NAME = "name"
    private const val EXTRA_VIDEO = "video"
    private const val EXTRA_GROUP = "group"
    private const val EXTRA_ROOM = "roomName"
    private var current: WeakReference<IncomingCallActivity>? = null

    fun intent(ctx: Context, callId: String, name: String, video: Boolean, group: Boolean, roomName: String, action: String?): Intent =
      Intent(ctx, IncomingCallActivity::class.java).apply {
        this.action = action ?: "com.betterwaymortgages.inside.live.SHOW_$callId"
        putExtra(EXTRA_CALL, callId)
        putExtra(EXTRA_NAME, name)
        putExtra(EXTRA_VIDEO, video)
        putExtra(EXTRA_GROUP, group)
        putExtra(EXTRA_ROOM, roomName)
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_NO_USER_ACTION)
      }

    fun dismissIfShowing(callId: String) {
      val a = current?.get() ?: return
      if (a.callId == callId) a.runOnUiThread { a.finish() }
    }
  }

  private var callId = ""
  private var callName = "Betterway team"
  private var callVideo = false
  private var callGroup = false
  private var callRoomName = ""

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    showOverLockScreen()
    handle(intent)
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    setIntent(intent)
    handle(intent)
  }

  override fun onDestroy() {
    if (current?.get() === this) current = null
    super.onDestroy()
  }

  private fun handle(i: Intent) {
    callId = i.getStringExtra(EXTRA_CALL) ?: ""
    if (callId.isEmpty()) return finish()
    current = WeakReference(this)
    callName = i.getStringExtra(EXTRA_NAME)?.ifBlank { "Betterway team" } ?: "Betterway team"
    callVideo = i.getBooleanExtra(EXTRA_VIDEO, false)
    callGroup = i.getBooleanExtra(EXTRA_GROUP, false)
    callRoomName = i.getStringExtra(EXTRA_ROOM)?.ifBlank { "bw-room-$callId" } ?: "bw-room-$callId"
    if (i.action == ACTION_ANSWER) return answer()
    setContentView(buildUi(callName, callVideo, callGroup))
  }

  @Suppress("DEPRECATION")
  private fun showOverLockScreen() {
    if (Build.VERSION.SDK_INT >= 27) {
      setShowWhenLocked(true)
      setTurnScreenOn(true)
    } else {
      window.addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON)
    }
    window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    window.statusBarColor = Color.parseColor("#F1EFE9")
    window.navigationBarColor = Color.parseColor("#F1EFE9")
    if (Build.VERSION.SDK_INT >= 26) {
      window.decorView.systemUiVisibility = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR or View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR
    }
  }

  private fun answer() {
    val id = callId
    BwLiveNotifier.cancelCall(applicationContext, id)
    BwLiveService.forgetRinging(id)
    val deepLink = Uri.Builder()
      .scheme("betterwayinside")
      .authority("call")
      .appendPath(id)
      .appendQueryParameter("answer", "1")
      .appendQueryParameter("video", if (callVideo) "1" else "0")
      .appendQueryParameter("group", if (callGroup) "1" else "0")
      .appendQueryParameter("title", callName)
      .appendQueryParameter("roomName", callRoomName)
      .build()
    val open = Intent(Intent.ACTION_VIEW, deepLink).apply {
      setPackage(packageName)
      addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    }
    val km = getSystemService(KeyguardManager::class.java)
    if (km != null && km.isKeyguardLocked) {
      km.requestDismissKeyguard(this, object : KeyguardManager.KeyguardDismissCallback() {
        override fun onDismissSucceeded() {
          startActivity(open)
          finish()
        }

        override fun onDismissCancelled() {
          /* remain visible so the user can retry */
        }
      })
    } else {
      startActivity(open)
      finish()
    }
  }

  private fun decline() {
    val id = callId
    val ctx = applicationContext
    BwLiveNotifier.cancelCall(ctx, id)
    BwLiveService.forgetRinging(id)
    Thread {
      BwLiveHttp.post(ctx, "/api/inside/live-ack", JSONObject().put("eventId", "call:decline:$id").put("ttlSec", 120))
    }.start()
    finish()
  }

  // ------------------------------------------------------------------ Sovereign DIFC UI

  private fun dp(v: Int) = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v.toFloat(), resources.displayMetrics).toInt()

  private fun initials(name: String): String =
    name.split(" ").filter { it.isNotBlank() }.take(2).joinToString("") { it.first().uppercase() }.ifEmpty { "B" }

  private fun buildUi(name: String, video: Boolean, group: Boolean): View {
    val root = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      setBackgroundColor(Color.parseColor("#F1EFE9"))
      gravity = Gravity.CENTER_HORIZONTAL
      setPadding(dp(24), dp(48), dp(24), dp(40))
    }
    val top = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      gravity = Gravity.CENTER_HORIZONTAL
    }
    top.addView(TextView(this).apply {
      text = "Betterway Inside"
      setTextColor(Color.parseColor("#0E6954"))
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 15f)
      typeface = Typeface.DEFAULT_BOLD
      gravity = Gravity.CENTER
    })
    val avatar = TextView(this).apply {
      text = initials(name)
      setTextColor(Color.parseColor("#070E1A"))
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 38f)
      typeface = Typeface.DEFAULT_BOLD
      gravity = Gravity.CENTER
      background = GradientDrawable().apply {
        shape = GradientDrawable.OVAL
        setColor(Color.parseColor("#FFFFFF"))
        setStroke(dp(3), Color.parseColor("#D7B158"))
      }
    }
    top.addView(avatar, LinearLayout.LayoutParams(dp(120), dp(120)).apply { topMargin = dp(36) })
    top.addView(TextView(this).apply {
      text = name
      setTextColor(Color.parseColor("#070E1A"))
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 28f)
      typeface = Typeface.DEFAULT_BOLD
      gravity = Gravity.CENTER
      maxLines = 2
    }, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(20) })
    top.addView(TextView(this).apply {
      text = "Incoming ${if (group) "group " else ""}${if (video) "video" else "voice"} call"
      setTextColor(Color.parseColor("#475569"))
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 17f)
      gravity = Gravity.CENTER
    }, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(8) })
    root.addView(top, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f))

    val row = LinearLayout(this).apply {
      orientation = LinearLayout.HORIZONTAL
      gravity = Gravity.CENTER
    }
    row.addView(roundButton("Decline", "#DC2626", "✕") { decline() }, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))
    row.addView(roundButton(if (video) "Answer video" else "Answer", "#0E6954", "✆") { answer() }, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))
    root.addView(row, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT))
    return root
  }

  private fun roundButton(label: String, color: String, glyph: String, onClick: () -> Unit): View {
    val col = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      gravity = Gravity.CENTER_HORIZONTAL
    }
    val circle = FrameLayout(this).apply {
      background = GradientDrawable().apply {
        shape = GradientDrawable.OVAL
        setColor(Color.parseColor(color))
      }
      isClickable = true
      isFocusable = true
      contentDescription = label
      setOnClickListener { onClick() }
    }
    circle.addView(TextView(this).apply {
      text = glyph
      setTextColor(Color.WHITE)
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 30f)
      gravity = Gravity.CENTER
    }, FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT))
    col.addView(circle, LinearLayout.LayoutParams(dp(76), dp(76)))
    col.addView(TextView(this).apply {
      text = label
      setTextColor(Color.parseColor("#070E1A"))
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 15f)
      gravity = Gravity.CENTER
    }, LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(10) })
    return col
  }
}
