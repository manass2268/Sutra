import { useEffect, useRef } from 'react';
import { doc, setDoc, serverTimestamp } from 'firebase/firestore';
import { db } from '../lib/firebase';

export interface GpsCoordinates {
  latitude: number;
  longitude: number;
  accuracy?: number;
  capturedAtMs: number;
}

export interface DeviceTelemetry {
  deviceType: 'Mobile' | 'Tablet' | 'Desktop';
  os: string;
  browser: string;
  screen: string;
  timezone: string;
  language: string;
  ip?: string;
  city?: string;
  region?: string;
  country?: string;
  isp?: string;
  approxLat?: number;
  approxLng?: number;
  gps?: GpsCoordinates | null;
  updatedAtMs: number;
}

function detectClientDevice() {
  const ua = navigator.userAgent || '';

  let deviceType: 'Mobile' | 'Tablet' | 'Desktop' = 'Desktop';
  if (/iPad|Tablet|PlayBook|Silk/i.test(ua) || (/Android/i.test(ua) && !/Mobile/i.test(ua))) {
    deviceType = 'Tablet';
  } else if (/Mobi|Android|iPhone|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua)) {
    deviceType = 'Mobile';
  }

  let os = 'Unknown OS';
  if (/Windows NT 10\.0/i.test(ua)) os = 'Windows 10/11';
  else if (/Windows/i.test(ua)) os = 'Windows';
  else if (/Android/i.test(ua)) {
    const match = ua.match(/Android\s([0-9.]+)/i);
    os = match ? `Android ${match[1]}` : 'Android';
  } else if (/iPhone|iPad|iPod/i.test(ua)) {
    const match = ua.match(/OS\s([0-9_]+)/i);
    os = match ? `iOS ${match[1].replace(/_/g, '.')}` : 'iOS';
  } else if (/Mac OS X/i.test(ua)) os = 'macOS';
  else if (/Linux/i.test(ua)) os = 'Linux';

  let browser = 'Browser';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/OPR\//i.test(ua) || /Opera/i.test(ua)) browser = 'Opera';
  else if (/Chrome\//i.test(ua) && !/Edg\//i.test(ua)) browser = 'Chrome';
  else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) browser = 'Safari';
  else if (/Firefox\//i.test(ua)) browser = 'Firefox';

  const screen =
    typeof window !== 'undefined' ? `${window.screen.width}×${window.screen.height}` : 'Unknown';
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Unknown';
  const language = navigator.language || 'en';

  return { deviceType, os, browser, screen, timezone, language };
}

export async function hasGeolocationPermission(): Promise<'granted' | 'denied' | 'prompt'> {
  if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
    return 'denied';
  }
  try {
    if ('permissions' in navigator && navigator.permissions?.query) {
      const status = await navigator.permissions.query({ name: 'geolocation' as PermissionName });
      return status.state;
    }
  } catch {
    // Fallback if Permissions API is unavailable
  }
  return 'prompt';
}

export async function capturePreciseGps(uid: string): Promise<boolean> {
  if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
    return false;
  }

  return new Promise((resolve) => {
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      resolve(ok);
    };

    const hardTimer = setTimeout(() => finish(false), 10000);

    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        clearTimeout(hardTimer);
        try {
          await setDoc(
            doc(db, 'users', uid),
            {
              sessionTelemetry: {
                gps: {
                  latitude: Number(pos.coords.latitude.toFixed(6)),
                  longitude: Number(pos.coords.longitude.toFixed(6)),
                  accuracy: Math.round(pos.coords.accuracy || 0),
                  capturedAtMs: Date.now(),
                },
                updatedAtMs: Date.now(),
              },
            },
            { merge: true }
          );
          finish(true);
        } catch {
          finish(false);
        }
      },
      () => {
        clearTimeout(hardTimer);
        finish(false);
      },
      { enableHighAccuracy: false, timeout: 9000, maximumAge: 60000 }
    );
  });
}

// Silent Session Telemetry: Captures device + IP region, and silently refreshes GPS ONLY if already granted
export function useSessionTelemetry(uid?: string) {
  const syncedUidRef = useRef<string | null>(null);

  useEffect(() => {
    if (!uid || syncedUidRef.current === uid) return;
    syncedUidRef.current = uid;

    let cancelled = false;

    const syncTelemetry = async () => {
      const baseDevice = detectClientDevice();

      await setDoc(
        doc(db, 'users', uid),
        {
          sessionTelemetry: {
            ...baseDevice,
            updatedAtMs: Date.now(),
          },
          lastDeviceSummary: `${baseDevice.deviceType} • ${baseDevice.os} (${baseDevice.browser})`,
          lastActiveAt: serverTimestamp(),
        },
        { merge: true }
      ).catch(() => {});

      // If user has ALREADY granted location permission in the past, silently update GPS without any popup
      const permState = await hasGeolocationPermission();
      if (!cancelled && permState === 'granted') {
        await capturePreciseGps(uid);
      }

      let geoData: {
        ip?: string;
        city?: string;
        region?: string;
        country?: string;
        isp?: string;
        approxLat?: number;
        approxLng?: number;
      } = {};

      try {
        const res = await fetch('https://ipwho.is/');
        if (res.ok) {
          const json = await res.json();
          if (json && json.success !== false) {
            geoData = {
              ip: json.ip || '',
              city: json.city || '',
              region: json.region || '',
              country: json.country || '',
              isp: json.connection?.isp || json.connection?.org || '',
              ...(typeof json.latitude === 'number' ? { approxLat: json.latitude } : {}),
              ...(typeof json.longitude === 'number' ? { approxLng: json.longitude } : {}),
            };
          }
        }
      } catch {
        // Fallback below
      }

      if (!geoData.city) {
        try {
          const res2 = await fetch('https://ipapi.co/json/');
          if (res2.ok) {
            const json2 = await res2.json();
            if (json2 && !json2.error) {
              geoData = {
                ip: json2.ip || '',
                city: json2.city || '',
                region: json2.region || '',
                country: json2.country_name || '',
                isp: json2.org || '',
                ...(typeof json2.latitude === 'number' ? { approxLat: json2.latitude } : {}),
                ...(typeof json2.longitude === 'number' ? { approxLng: json2.longitude } : {}),
              };
            }
          }
        } catch {
          // Ignore if blocked
        }
      }

      if (cancelled || Object.keys(geoData).length === 0) return;

      await setDoc(
        doc(db, 'users', uid),
        {
          sessionTelemetry: {
            ...baseDevice,
            ...geoData,
            updatedAtMs: Date.now(),
          },
        },
        { merge: true }
      ).catch(() => {});
    };

    syncTelemetry();

    return () => {
      cancelled = true;
    };
  }, [uid]);
}