package com.transittrack.app;

import static org.junit.Assert.assertEquals;
import org.junit.Test;

public class KioskReopenPolicyTest {
    @Test public void aLockedKioskReopensAsBefore() {
        assertEquals(KioskReopenPolicy.KIOSK, KioskReopenPolicy.how(33, true, false));
        assertEquals(KioskReopenPolicy.KIOSK, KioskReopenPolicy.how(28, true, true));
    }
    @Test public void anUnlockedTabletOpensItselfWhenAndroidAllowsIt() {
        assertEquals(KioskReopenPolicy.OPEN, KioskReopenPolicy.how(28, false, false));
        assertEquals(KioskReopenPolicy.OPEN, KioskReopenPolicy.how(33, false, true));
    }
    @Test public void otherwiseItShowsTheOpenNotice() {
        assertEquals(KioskReopenPolicy.NOTIFY, KioskReopenPolicy.how(29, false, false));
        assertEquals(KioskReopenPolicy.NOTIFY, KioskReopenPolicy.how(34, false, false));
    }
}
