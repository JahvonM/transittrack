package com.transittrack.app;
import org.junit.Test;
import static org.junit.Assert.*;
import java.util.*;
import android.content.pm.PackageManager;
public class NativeUpdatePolicyTest {
    Set<String> cert(String v) { return new HashSet<>(Arrays.asList(v)); }
    @Test public void acceptsOnlyOwnHttpsReleasePath() {
        assertTrue(NativeUpdatePolicy.url("https://app.mcsweenstransport.com/native-releases/kiosk_2.apk"));
        for (String s : Arrays.asList("http://app.mcsweenstransport.com/native-releases/a.apk",
            "https://evil.test/native-releases/a.apk", "https://user@app.mcsweenstransport.com/native-releases/a.apk",
            "https://app.mcsweenstransport.com:443/native-releases/a.apk",
            "https://app.mcsweenstransport.com/native-releases/a.apk?key=secret",
            "https://app.mcsweenstransport.com/native-releases/%2e%2e/helper.apk",
            "https://eager-transit-track-go.base44.app/native-releases/a.apk",
            "file:///data/local/a.apk")) assertFalse(s, NativeUpdatePolicy.url(s));
    }
    @Test public void rejectsHelperPackageWrongKeyDowngradeDebugAndMissingSignature() {
        assertTrue(NativeUpdatePolicy.candidate("com.transittrack.app","com.transittrack.app",1,2,2,cert("old"),cert("old"),false));
        assertFalse(NativeUpdatePolicy.candidate("com.transittrack.app","com.transittrack.helper",1,2,2,cert("old"),cert("old"),false));
        assertFalse(NativeUpdatePolicy.candidate("com.transittrack.app","com.transittrack.app",1,2,2,cert("old"),cert("new"),false));
        assertFalse(NativeUpdatePolicy.candidate("com.transittrack.app","com.transittrack.app",2,1,1,cert("old"),cert("old"),false));
        assertFalse(NativeUpdatePolicy.candidate("com.transittrack.app","com.transittrack.app",2,2,2,cert("old"),cert("old"),false));
        assertFalse(NativeUpdatePolicy.candidate("com.transittrack.app","com.transittrack.app",1,3,2,cert("old"),cert("old"),false));
        assertFalse(NativeUpdatePolicy.candidate("com.transittrack.app","com.transittrack.app",1,2,2,cert("old"),cert("old"),true));
        assertFalse(NativeUpdatePolicy.candidate("com.transittrack.app","com.transittrack.app",1,2,2,Collections.emptySet(),Collections.emptySet(),false));
    }
    @Test public void readsADownloadedFilesSignersOnAndroid9To12() {
        // Android 10 (the driver tablets): both, or the file's signers come back empty.
        for (int sdk : new int[] { 28, 29, 31, 32, 33, 36 }) {
            int f = NativeUpdatePolicy.signerFlags(sdk);
            assertTrue("sdk " + sdk, (f & PackageManager.GET_SIGNATURES) != 0);
            assertTrue("sdk " + sdk, (f & PackageManager.GET_SIGNING_CERTIFICATES) != 0);
        }
        assertEquals(PackageManager.GET_SIGNATURES, NativeUpdatePolicy.signerFlags(27));
    }
    @Test public void requiresExactLengthAndSha256WithinBound() {
        String h = String.join("", Collections.nCopies(64,"a"));
        assertTrue(NativeUpdatePolicy.digest(100,100,h,h));
        assertFalse(NativeUpdatePolicy.digest(99,100,h,h));
        assertFalse(NativeUpdatePolicy.digest(101,100,h,h));
        assertFalse(NativeUpdatePolicy.digest(0,0,h,h));
        assertFalse(NativeUpdatePolicy.digest(NativeUpdatePolicy.MAX_BYTES+1,NativeUpdatePolicy.MAX_BYTES+1,h,h));
        assertFalse(NativeUpdatePolicy.digest(100,100,h,h.replace('a','b')));
    }
}
