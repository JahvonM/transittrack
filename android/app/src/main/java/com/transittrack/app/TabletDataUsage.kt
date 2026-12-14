package com.transittrack.app

import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.TrafficStats
import android.os.Process
import org.json.JSONObject

/**
 * Today's mobile data use by this app, kept on the tablet so a restart loses nothing, and read by the
 * kiosk page, which reports it to the server with the tablet's own credentials (vehicleData).
 *
 * - camera: video bytes sent for live camera views, from the WebRTC sender's own statistics.
 * - mobile: everything this app sent and received while the active network was mobile data
 *   (Android's per-app counters). Sampled whenever the counters are read and while a camera view runs,
 *   so time spent on Wi-Fi is not counted, but a switch between samples is approximate.
 * - other = mobile - camera. Audio is not captured today, so it is always 0.
 * Counts are per UTC day and only ever grow within a day.
 */
object TabletDataUsage {
 private const val PREFS="tt_data_usage"
 private fun prefs(c:Context)=c.applicationContext.getSharedPreferences(PREFS,Context.MODE_PRIVATE)
 private fun cellular(c:Context):Boolean=try {
  val m=c.applicationContext.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
  m.getNetworkCapabilities(m.activeNetwork)?.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR)==true
 } catch(_:Exception) {false}
 private fun roll(c:Context) {
  val p=prefs(c); val today=DataUsageMath.dayKey(System.currentTimeMillis())
  if(p.getString("day","")!=today)p.edit().putString("day",today).putLong("camera",0L).putLong("mobile",0L).apply()
 }
 @Synchronized fun addCamera(c:Context,bytes:Long) {
  if(bytes<=0)return
  roll(c); val p=prefs(c); p.edit().putLong("camera",p.getLong("camera",0L)+bytes).apply()
 }
 @Synchronized fun sampleApp(c:Context) {
  roll(c)
  val uid=Process.myUid(); val tx=TrafficStats.getUidTxBytes(uid); val rx=TrafficStats.getUidRxBytes(uid)
  if(tx==TrafficStats.UNSUPPORTED.toLong() || rx==TrafficStats.UNSUPPORTED.toLong())return
  val total=tx+rx; val p=prefs(c)
  val add=DataUsageMath.mobileDelta(p.getLong("uid_prev",-1L),total,cellular(c))
  p.edit().putLong("uid_prev",total).putLong("mobile",p.getLong("mobile",0L)+add).apply()
 }
 @Synchronized fun snapshot(c:Context):JSONObject {
  sampleApp(c); val p=prefs(c); val camera=p.getLong("camera",0L)
  return JSONObject().put("day",p.getString("day","")).put("camera_bytes",camera)
   .put("app_bytes",DataUsageMath.otherBytes(p.getLong("mobile",0L),camera)).put("audio_bytes",0L)
 }
}
