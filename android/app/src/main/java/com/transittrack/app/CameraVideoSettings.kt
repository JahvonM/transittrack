package com.transittrack.app

/**
 * Capture size, frame rate and bitrate for a live camera view. The server picks a quality profile;
 * this clamps whatever it sent to safe bounds, so a malformed value can never raise data use above
 * the old defaults' range or make the camera fail. Screen sharing does not use it.
 */
data class CameraVideoSettings(val width:Int, val height:Int, val fps:Int, val maxBitrateBps:Int?) {
 companion object {
  const val DEFAULT_HEIGHT=360
  const val DEFAULT_FPS=15
  @JvmStatic fun resolve(height:Int, fps:Int, bitrateKbps:Int):CameraVideoSettings {
   val h=if(height in 120..1080) height else DEFAULT_HEIGHT
   val f=if(fps in 1..30) fps else DEFAULT_FPS
   val w=((h*16/9)/2)*2 // 16:9, even
   val bps=if(bitrateKbps in 10..4000) bitrateKbps*1000 else null
   return CameraVideoSettings(w,h,f,bps)
  }
 }
}
