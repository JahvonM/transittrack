package com.transittrack.app

import android.content.Context
import android.content.Intent
import android.media.projection.MediaProjection
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.util.Log
import org.json.JSONArray
import org.json.JSONObject
import org.webrtc.*
import kotlinx.coroutines.*
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

/** Single video sender. It never creates a renderer or data channel. It adds one send-only audio track only when
 * the server said this view is a listening view and Android's microphone permission is already granted. */
class DirectSupportPeer(private val context:Context, private val capability:String, private val onClosed:(String)->Unit) {
 private val egl=EglBase.create()
 private val factory:PeerConnectionFactory
 private var peer:PeerConnection?=null
 private var source:VideoSource?=null
 private var track:VideoTrack?=null
 private var audioSource:AudioSource?=null
 private var audioTrack:AudioTrack?=null
 /** True while this view is sending sound. The tablet shows it on the Stop button. */
 @Volatile var listening=false;private set
 private var capturer:VideoCapturer?=null
 private var texture:SurfaceTextureHelper?=null
 private val candidates=SupportIceCandidates()
 @Volatile private var videoSender:RtpSender?=null
 @Volatile private var appliedVideo:CameraVideoSettings?=null
 @Volatile private var gatheringComplete=false
 @Volatile private var gatheringState="NEW"
 @Volatile private var iceCounts="H0/S0/R0"
 @Volatile private var relayError=0
 @Volatile private var relayTransport="NONE"
 @Volatile private var relayErrorEvents=0
 fun diagnostics():String {
  val network=try {
   val manager=context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
   val caps=manager.getNetworkCapabilities(manager.activeNetwork)
   when {
    caps==null->"NONE"
    caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)->"WIFI"
    caps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR)->"CELL"
    else->"OTHER"
   }
  }catch(_:Exception){"UNKNOWN"}
  return iceCounts+" E"+relayError+" "+relayTransport+" "+network+" G"+gatheringState
 }
 private val connected=CompletableDeferred<Unit>()
 @Volatile private var closed=false
 init {
  PeerConnectionFactory.initialize(PeerConnectionFactory.InitializationOptions.builder(context).createInitializationOptions())
  factory=PeerConnectionFactory.builder()
   .setVideoEncoderFactory(DefaultVideoEncoderFactory(egl.eglBaseContext,true,true))
   .setVideoDecoderFactory(DefaultVideoDecoderFactory(egl.eglBaseContext)).createPeerConnectionFactory()
 }
 suspend fun offer(ice:JSONArray, projection:Intent?, video:JSONObject?=null, audio:Boolean=false, onStage:(String)->Unit={}):String {
  val servers=mutableListOf<PeerConnection.IceServer>()
  var requireRelay=false
  require(ice.length()<=4)
  for(i in 0 until ice.length()) {
   val item=ice.getJSONObject(i);val urls=item.getJSONArray("urls")
   require(urls.length() in 1..3)
   val values=(0 until urls.length()).map{urls.getString(it)}
   require(values.all{it.matches(Regex("^(stun|turn|turns):[A-Za-z0-9.-]+:[0-9]{1,5}(\\?transport=(udp|tcp))?$"))})
   if(values.any{it.startsWith("turn:") || it.startsWith("turns:")}) {
    requireRelay=true
    relayTransport=when {
     values.any{it.startsWith("turns:")}->"TLS"
     values.any{it.endsWith("transport=tcp")}->"TCP"
     else->"UDP"
    }
   }
   servers.add(PeerConnection.IceServer.builder(values).setUsername(item.optString("username")).setPassword(item.optString("credential")).createIceServer())
  }
  val cfg=PeerConnection.RTCConfiguration(servers).apply {sdpSemantics=PeerConnection.SdpSemantics.UNIFIED_PLAN
   continualGatheringPolicy=PeerConnection.ContinualGatheringPolicy.GATHER_CONTINUALLY
  }
  peer=factory.createPeerConnection(cfg,object:PeerConnection.Observer {
   override fun onSignalingChange(state:PeerConnection.SignalingState) {}
   override fun onIceConnectionChange(state:PeerConnection.IceConnectionState) {
    if(state==PeerConnection.IceConnectionState.FAILED || state==PeerConnection.IceConnectionState.DISCONNECTED)lost()
   }
   override fun onConnectionChange(state:PeerConnection.PeerConnectionState) {
    if(state==PeerConnection.PeerConnectionState.CONNECTED)connected.complete(Unit)
    else if(state==PeerConnection.PeerConnectionState.FAILED || state==PeerConnection.PeerConnectionState.DISCONNECTED)lost()
   }
   private fun lost(){if(!closed)onClosed("PEER_CONNECT")}
   override fun onIceConnectionReceivingChange(receiving:Boolean) {}
   override fun onIceGatheringChange(state:PeerConnection.IceGatheringState) {gatheringState=state.name;gatheringComplete=state==PeerConnection.IceGatheringState.COMPLETE}
   override fun onIceCandidate(candidate:IceCandidate) {candidates.add(candidate.sdpMLineIndex,candidate.sdp)}
   override fun onIceCandidateError(event:IceCandidateErrorEvent) {
    // Do not log errorText, URL, address, candidate SDP or TURN credentials.
    if(closed)return
    if(event.url?.startsWith("turn:")==true || event.url?.startsWith("turns:")==true) {
     relayError=SupportIceDiagnostics.safeError(event.errorCode)
     if(relayErrorEvents++<8)Log.w("TT-RemoteSupport","Relay callback code="+relayError)
    }
   }
   override fun onIceCandidatesRemoved(candidates:Array<out IceCandidate>) {}
   override fun onAddStream(stream:MediaStream) {lost()}
   override fun onRemoveStream(stream:MediaStream) {}
   override fun onDataChannel(channel:DataChannel) {channel.close();lost()}
   override fun onRenegotiationNeeded() {}
  }) ?: error("Peer creation failed")
  val screen=capability=="screen"
  capturer=if(screen) {
   require(projection!=null)
   ScreenCapturerAndroid(projection,object:MediaProjection.Callback(){override fun onStop(){if(!closed)onClosed("CAPTURE")}})
  } else {
   val enumerator=Camera2Enumerator(context)
   val name=enumerator.deviceNames.firstOrNull{if(capability=="camera_front")enumerator.isFrontFacing(it) else enumerator.isBackFacing(it)}
    ?: error("Selected camera unavailable")
   enumerator.createCapturer(name,object:CameraVideoCapturer.CameraEventsHandler {
    override fun onCameraError(errorDescription:String){if(!closed)onClosed("CAPTURE")}
    override fun onCameraDisconnected(){if(!closed)onClosed("CAPTURE")}
    override fun onCameraFreezed(errorDescription:String){if(!closed)onClosed("CAPTURE")}
    override fun onCameraOpening(cameraName:String){}
    override fun onFirstFrameAvailable(){}
    override fun onCameraClosed(){}
   }) ?: error("Camera unavailable")
  }
  source=factory.createVideoSource(screen)
  texture=SurfaceTextureHelper.create("TT-Support-Capture",egl.eglBaseContext)
  capturer!!.initialize(texture,context,source!!.capturerObserver)
  track=factory.createVideoTrack("tt-support-video",source)
  val pc=peer!!
  val transceiver=pc.addTransceiver(track,RtpTransceiver.RtpTransceiverInit(RtpTransceiver.RtpTransceiverDirection.SEND_ONLY))
  if(audio && !screen && context.checkSelfPermission(android.Manifest.permission.RECORD_AUDIO)==android.content.pm.PackageManager.PERMISSION_GRANTED) try {
   audioSource=factory.createAudioSource(MediaConstraints())
   audioTrack=factory.createAudioTrack("tt-support-audio",audioSource)
   pc.addTransceiver(audioTrack,RtpTransceiver.RtpTransceiverInit(RtpTransceiver.RtpTransceiverDirection.SEND_ONLY))
   listening=true
  } catch(_:Exception) {listening=false}
  // Cameras follow the quality profile the server sent (default Ultra Eco); screen sharing is unchanged.
  val cam=CameraVideoSettings.resolve(video?.optInt("height",0)?:0,video?.optInt("fps",0)?:0,video?.optInt("bitrateKbps",0)?:0)
  if(!screen) try {
   val sender=transceiver.sender;videoSender=sender;appliedVideo=cam;val params=sender.parameters
   for(e in params.encodings){e.maxFramerate=cam.fps;if(cam.maxBitrateBps!=null)e.maxBitrateBps=cam.maxBitrateBps}
   sender.setParameters(params)
  } catch(_:Exception) {}
  capturer!!.startCapture(if(screen)720 else cam.width,if(screen)1280 else cam.height,if(screen)10 else cam.fps)
  val offer=createOffer(pc)
  setDescription(pc,offer,true)
  onStage("ICE_GATHERING")
  // An early empty COMPLETE is not terminal: Android may discover Wi-Fi afterward.
  // Keep callback addresses too; localDescription can lag the callback on some builds.
  return withTimeout(20000) {
   var readySdp:String?=null
   while(readySdp==null) {
    check(!closed)
    val current=candidates.merge(pc.localDescription.description)
    iceCounts=SupportIceDiagnostics.counts(current)
    if(SupportIceCandidates.ready(current,gatheringComplete,requireRelay))readySdp=current
    else delay(100)
   }
   readySdp
  }
 }
 /** Total video bytes this connection has sent so far, from WebRTC's own statistics (payload bytes, so a little under what the network carries). */
 fun pollSent(onTotal:(Long)->Unit) {
  if(closed)return
  try {
   peer?.getStats { report ->
    var total=0L
    for(stat in report.statsMap.values) if(stat.type=="outbound-rtp") (stat.members["bytesSent"] as? Number)?.let{total+=it.toLong()}
    onTotal(total)
   }
  } catch(_:Exception) {}
 }
 /** The admin enlarged or shrank the view: follow the server's profile without reconnecting. Cameras only. */
 fun applyVideo(video:JSONObject?) {
  if(closed || video==null || capability=="screen")return
  val next=CameraVideoSettings.resolve(video.optInt("height",0),video.optInt("fps",0),video.optInt("bitrateKbps",0))
  if(next==appliedVideo)return
  try {
   val sender=videoSender ?: return
   val params=sender.parameters
   for(e in params.encodings){e.maxFramerate=next.fps;e.maxBitrateBps=next.maxBitrateBps}
   sender.setParameters(params)
   (capturer as? CameraVideoCapturer)?.changeCaptureFormat(next.width,next.height,next.fps)
   appliedVideo=next
  } catch(_:Exception) {}
 }
 suspend fun answer(sdp:String) {
  require(sdp.length<=65536 && sdp.lines().count{it.startsWith("m=")}==(if(listening)2 else 1) && sdp.contains("a=recvonly") && (listening || !sdp.contains("m=audio")) && !sdp.contains("m=application"))
  val pc=peer ?:error("No peer")
  setDescription(pc,SessionDescription(SessionDescription.Type.ANSWER,sdp),false)
  withTimeout(20000){connected.await()}
 }
 private suspend fun createOffer(pc:PeerConnection):SessionDescription=suspendCancellableCoroutine { c ->
  pc.createOffer(object:SdpObserver {
   override fun onCreateSuccess(sdp:SessionDescription){if(c.isActive)c.resume(sdp)}
   override fun onCreateFailure(error:String){if(c.isActive)c.resumeWithException(IllegalStateException("Offer failed"))}
   override fun onSetSuccess(){}
   override fun onSetFailure(error:String){}
  },MediaConstraints())
 }
 private suspend fun setDescription(pc:PeerConnection,sdp:SessionDescription,local:Boolean):Unit=suspendCancellableCoroutine { c ->
  val observer=object:SdpObserver {
   override fun onCreateSuccess(sdp:SessionDescription){}
   override fun onCreateFailure(error:String){}
   override fun onSetSuccess(){if(c.isActive)c.resume(Unit)}
   override fun onSetFailure(error:String){if(c.isActive)c.resumeWithException(IllegalStateException("Description failed"))}
  }
  if(local)pc.setLocalDescription(observer,sdp)else pc.setRemoteDescription(observer,sdp)
 }
 fun close() {
  if(closed)return
  closed=true
  try{capturer?.stopCapture()}catch(_:Exception){}
  try{peer?.close();peer?.dispose()}catch(_:Exception){}
  try{capturer?.dispose()}catch(_:Exception){}
  listening=false
  try{audioTrack?.dispose();audioSource?.dispose()}catch(_:Exception){}
  try{track?.dispose();source?.dispose();texture?.dispose()}catch(_:Exception){}
  try{factory.dispose();egl.release()}catch(_:Exception){}
 }
}
