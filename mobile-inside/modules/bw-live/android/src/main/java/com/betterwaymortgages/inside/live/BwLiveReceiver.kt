package com.betterwaymortgages.inside.live

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import androidx.core.app.RemoteInput
import org.json.JSONObject

/** Notification actions handled directly from the shade: Reply, Mark as read, Decline call, Hang up. */
class BwLiveReceiver : BroadcastReceiver() {
  companion object {
    const val ACTION_REPLY = "com.betterwaymortgages.inside.live.REPLY"
    const val ACTION_READ = "com.betterwaymortgages.inside.live.READ"
    const val ACTION_DISMISSED = "com.betterwaymortgages.inside.live.DISMISSED"
    const val ACTION_DECLINE = "com.betterwaymortgages.inside.live.DECLINE"
    const val ACTION_END_CALL = "com.betterwaymortgages.inside.live.END_CALL"
    const val EXTRA_THREAD = "threadId"
    const val EXTRA_CALL = "callId"
  }

  override fun onReceive(context: Context, intent: Intent) {
    val ctx = context.applicationContext
    val tid = intent.getLongExtra(EXTRA_THREAD, 0L)
    val callId = intent.getStringExtra(EXTRA_CALL) ?: ""
    when (intent.action) {
      ACTION_DISMISSED -> if (tid > 0) BwLiveNotifier.forgetThread(ctx, tid)
      ACTION_READ -> {
        if (tid <= 0) return
        BwLiveNotifier.clearThread(ctx, tid)
        background { BwLiveHttp.post(ctx, "/api/notifications/read-all", JSONObject()) }
      }
      ACTION_REPLY -> {
        val text = RemoteInput.getResultsFromIntent(intent)?.getCharSequence(BwLiveNotifier.KEY_REPLY)?.toString()?.trim().orEmpty()
        if (tid <= 0 || text.isEmpty()) return
        BwLiveNotifier.clearThread(ctx, tid)
        background {
          val code = BwLiveHttp.post(ctx, "/api/chat/threads/$tid/messages", JSONObject().put("body", text.take(4000)))
          if (code !in 200..299) {
            BwLiveNotifier.showAlert(ctx, -tid, "Reply not sent", "Open Betterway Inside and try again: \"${text.take(80)}\"", "/chat/$tid", false)
          }
        }
      }
      ACTION_DECLINE -> {
        if (callId.isEmpty()) return
        BwLiveNotifier.cancelCall(ctx, callId)
        BwLiveService.forgetRinging(callId)
        background {
          BwLiveHttp.post(ctx, "/api/inside/live-ack", JSONObject().put("eventId", "call:decline:$callId").put("ttlSec", 120))
        }
      }
      ACTION_END_CALL -> {
        if (callId.isEmpty()) return
        BwLiveService.clearOngoing(ctx)
        background {
          BwLiveHttp.post(ctx, "/api/inside/live-ack", JSONObject().put("eventId", "call:end:$callId").put("ttlSec", 120))
        }
      }
    }
  }

  private fun background(work: () -> Unit) {
    val pending = goAsync()
    Thread {
      try {
        work()
      } catch (_: Exception) {
        /* best effort */
      } finally {
        pending.finish()
      }
    }.start()
  }
}

/** Restarts the foreground SSE service after device reboot or app update when signed in. */
class BwBootReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val action = intent.action ?: return
    if (action != Intent.ACTION_BOOT_COMPLETED && action != Intent.ACTION_MY_PACKAGE_REPLACED) return
    if (BwLiveStore.isEnabled(context)) BwLiveService.start(context.applicationContext, refresh = false)
  }
}
