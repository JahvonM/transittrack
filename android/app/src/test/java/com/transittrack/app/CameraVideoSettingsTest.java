package com.transittrack.app;

import static org.junit.Assert.*;
import org.junit.Test;

public class CameraVideoSettingsTest {
 @Test public void ultraEcoProfileIsAppliedAsSent() {
  CameraVideoSettings s=CameraVideoSettings.resolve(240,5,50);
  assertEquals(240,s.getHeight());assertEquals(426,s.getWidth());assertEquals(5,s.getFps());
  assertEquals(Integer.valueOf(50000),s.getMaxBitrateBps());
 }
 @Test public void missingOrAbsurdValuesFallBackToSafeDefaults() {
  CameraVideoSettings s=CameraVideoSettings.resolve(0,0,0);
  assertEquals(360,s.getHeight());assertEquals(15,s.getFps());assertNull(s.getMaxBitrateBps());
  assertEquals(360,CameraVideoSettings.resolve(5000,15,300).getHeight());
  assertNull(CameraVideoSettings.resolve(240,5,999999).getMaxBitrateBps());
 }
 @Test public void widthIsAlwaysEven() {
  for(int h:new int[]{144,240,360,480,720,1080})assertEquals(0,CameraVideoSettings.resolve(h,10,100).getWidth()%2);
 }
}
