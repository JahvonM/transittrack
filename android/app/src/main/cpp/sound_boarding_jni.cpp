// Sound boarding (trial): the native half of SoundBoardingDecoder.java.
//
// One ggwave receiver per listening session, set to the two sounds the phones
// send: ultrasound "fastest" (15-19.5 kHz) and audible "fastest" (for
// microphones that filter out high sounds), fixed length
// (SoundBoardingProtocol.PAYLOAD_BYTES), 16-bit mono at the recorder's rate.
// Every other ggwave protocol is off, so other chirps are ignored and noise has
// fewer ways to look like a code.
#include <jni.h>
#include <mutex>
#include "ggwave/ggwave.h"

#define JNI_FN(name, type) extern "C" JNIEXPORT type JNICALL Java_com_transittrack_app_SoundBoardingDecoder_##name

namespace {
std::mutex setup;  // ggwave's protocol switches are shared by all instances.
}

JNI_FN(nativeOpen, jint)(JNIEnv*, jclass, jint sampleRate, jint payloadLength) {
    std::lock_guard<std::mutex> lock(setup);
    ggwave_setLogFile(nullptr);
    for (int id = 0; id < GGWAVE_PROTOCOL_COUNT; ++id)
        ggwave_rxToggleProtocol((ggwave_ProtocolId) id,
            id == GGWAVE_PROTOCOL_ULTRASOUND_FASTEST || id == GGWAVE_PROTOCOL_AUDIBLE_FASTEST ? 1 : 0);
    ggwave_Parameters p = ggwave_getDefaultParameters();
    p.payloadLength = payloadLength;
    p.sampleRateInp = (float) sampleRate;
    p.sampleFormatInp = GGWAVE_SAMPLE_FORMAT_I16;
    p.operatingMode = GGWAVE_OPERATING_MODE_RX;
    return ggwave_init(p);  // -1 if ggwave refused the settings
}

// Feeds samples; returns the payload once one has been heard, else null.
JNI_FN(nativeDecode, jbyteArray)(JNIEnv* env, jclass, jint instance, jshortArray samples, jint count) {
    if (instance < 0 || samples == nullptr || count <= 0 || count > env->GetArrayLength(samples)) return nullptr;
    jshort* pcm = env->GetShortArrayElements(samples, nullptr);
    if (pcm == nullptr) return nullptr;
    char payload[256];
    int n = ggwave_ndecode(instance, pcm, count * (int) sizeof(jshort), payload, (int) sizeof(payload));
    env->ReleaseShortArrayElements(samples, pcm, JNI_ABORT);
    if (n <= 0) return nullptr;
    jbyteArray out = env->NewByteArray(n);
    if (out != nullptr) env->SetByteArrayRegion(out, 0, n, reinterpret_cast<const jbyte*>(payload));
    return out;
}

JNI_FN(nativeClose, void)(JNIEnv*, jclass, jint instance) {
    if (instance >= 0) ggwave_free(instance);
}
