package com.transittrack.app;

import static org.junit.Assert.*;
import org.junit.Test;

public class DataUsageMathTest {
 @Test public void countsOnlyTrafficThatWentOverMobileData() {
  assertEquals(500L,DataUsageMath.mobileDelta(1000L,1500L,true));
  assertEquals(0L,DataUsageMath.mobileDelta(1000L,1500L,false));
 }
 @Test public void aRestartOrFirstReadingAddsNothing() {
  assertEquals(0L,DataUsageMath.mobileDelta(-1L,9000L,true));
  assertEquals(0L,DataUsageMath.mobileDelta(5000L,200L,true));
 }
 @Test public void cameraBytesAreTheGrowthOfTheSendersCounter() {
  assertEquals(300L,DataUsageMath.cameraDelta(700L,1000L));
  assertEquals(0L,DataUsageMath.cameraDelta(1000L,1000L));
  assertEquals(0L,DataUsageMath.cameraDelta(1000L,10L));
 }
 @Test public void otherTrafficIsMobileMinusCameraAndNeverNegative() {
  assertEquals(700L,DataUsageMath.otherBytes(1000L,300L));
  assertEquals(0L,DataUsageMath.otherBytes(100L,300L));
 }
 @Test public void daysAreUtcAndRollAtMidnightUtc() {
  assertEquals("2026-12-13",DataUsageMath.dayKey(1797206399000L));
  assertEquals("2026-12-14",DataUsageMath.dayKey(1797206400000L));
 }
}
