package com.horaservices.leaddialer

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.provider.CallLog
import androidx.core.content.ContextCompat
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.horaservices.leaddialer.specs.NativeCallTrackerSpec

/**
 * Places calls and reads the Android call log. Android writes each call to the
 * call log when it ends, with the exact start time and talk duration, which is
 * what the JS side reports to the CRM.
 */
class NativeCallTrackerModule(reactContext: ReactApplicationContext) :
    NativeCallTrackerSpec(reactContext) {

  override fun getName(): String = NAME

  override fun getApiBaseUrl(): String = BuildConfig.API_BASE_URL

  override fun placeCall(phoneNumber: String, promise: Promise) {
    if (!granted(Manifest.permission.CALL_PHONE)) {
      promise.reject("E_PERMISSION", "Phone permission (CALL_PHONE) not granted")
      return
    }
    try {
      val intent = Intent(Intent.ACTION_CALL, Uri.fromParts("tel", phoneNumber, null))
      val activity = reactApplicationContext.currentActivity
      if (activity != null) {
        activity.startActivity(intent)
      } else {
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        reactApplicationContext.startActivity(intent)
      }
      promise.resolve(true)
    } catch (e: Exception) {
      promise.reject("E_CALL", e.message ?: "Could not start the call", e)
    }
  }

  override fun queryCallLog(fromMillis: Double, promise: Promise) {
    if (!granted(Manifest.permission.READ_CALL_LOG)) {
      promise.reject("E_PERMISSION", "Call log permission (READ_CALL_LOG) not granted")
      return
    }
    try {
      val result = Arguments.createArray()
      val projection = arrayOf(
          CallLog.Calls.NUMBER,
          CallLog.Calls.TYPE,
          CallLog.Calls.DATE,
          CallLog.Calls.DURATION,
          CallLog.Calls.PHONE_ACCOUNT_ID,
      )
      reactApplicationContext.contentResolver.query(
          CallLog.Calls.CONTENT_URI,
          projection,
          "${CallLog.Calls.DATE} >= ?",
          arrayOf(fromMillis.toLong().toString()),
          "${CallLog.Calls.DATE} DESC",
      )?.use { c ->
        val iNumber = c.getColumnIndexOrThrow(CallLog.Calls.NUMBER)
        val iType = c.getColumnIndexOrThrow(CallLog.Calls.TYPE)
        val iDate = c.getColumnIndexOrThrow(CallLog.Calls.DATE)
        val iDuration = c.getColumnIndexOrThrow(CallLog.Calls.DURATION)
        val iAccount = c.getColumnIndexOrThrow(CallLog.Calls.PHONE_ACCOUNT_ID)
        while (c.moveToNext()) {
          val entry = Arguments.createMap()
          entry.putString("number", c.getString(iNumber) ?: "")
          entry.putString("type", typeName(c.getInt(iType)))
          entry.putDouble("timestamp", c.getLong(iDate).toDouble())
          entry.putInt("duration", c.getInt(iDuration))
          entry.putString("phoneAccountId", c.getString(iAccount) ?: "")
          result.pushMap(entry)
        }
      }
      promise.resolve(result)
    } catch (e: Exception) {
      promise.reject("E_CALL_LOG", e.message ?: "Could not read the call log", e)
    }
  }

  private fun granted(permission: String): Boolean =
      ContextCompat.checkSelfPermission(reactApplicationContext, permission) ==
          PackageManager.PERMISSION_GRANTED

  private fun typeName(type: Int): String =
      when (type) {
        CallLog.Calls.OUTGOING_TYPE -> "outgoing"
        CallLog.Calls.INCOMING_TYPE -> "incoming"
        CallLog.Calls.MISSED_TYPE -> "missed"
        CallLog.Calls.REJECTED_TYPE -> "rejected"
        CallLog.Calls.BLOCKED_TYPE -> "blocked"
        CallLog.Calls.VOICEMAIL_TYPE -> "voicemail"
        CallLog.Calls.ANSWERED_EXTERNALLY_TYPE -> "answered_externally"
        else -> "other"
      }

  companion object {
    const val NAME = "NativeCallTracker"
  }
}
