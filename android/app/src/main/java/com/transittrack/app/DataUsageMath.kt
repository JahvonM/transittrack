package com.transittrack.app

import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone

/** The arithmetic behind the tablet's mobile data counters. No Android classes, so it is unit tested on the JVM. */
object DataUsageMath {
 /** The day a count belongs to, in UTC like the server's billing cycles. */
 @JvmStatic fun dayKey(ms:Long):String {
  val f=SimpleDateFormat("yyyy-MM-dd",Locale.US); f.timeZone=TimeZone.getTimeZone("UTC"); return f.format(Date(ms))
 }
 /** What to add for the time since the last sample: only traffic that went over mobile data. A counter that went backwards (restart) adds nothing. */
 @JvmStatic fun mobileDelta(previous:Long,total:Long,cellular:Boolean):Long = if(!cellular || previous<0 || total<previous) 0L else total-previous
 /** Bytes sent by a video sender since last looked. Each connection starts again from zero. */
 @JvmStatic fun cameraDelta(last:Long,total:Long):Long = if(total>last) total-last else 0L
 /** Everything on mobile data that was not camera video (GPS, sign-in, messages, sync, and the video's own overhead). */
 @JvmStatic fun otherBytes(mobileTotal:Long,camera:Long):Long = maxOf(0L,mobileTotal-camera)
}
