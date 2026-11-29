import { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  MapPin,
  Compass,
  ExternalLink,
  Smartphone,
  Monitor,
  Maximize2,
  X,
  Layers,
} from 'lucide-react';
import type { DeviceTelemetry } from '../../hooks/useSessionTelemetry';

export interface MapUserNode {
  uid: string;
  displayName?: string;
  username?: string;
  photoURL?: string;
  isOnline?: boolean;
  sessionTelemetry?: DeviceTelemetry;
}

interface ResolvedPin {
  user: MapUserNode;
  lat: number;
  lng: number;
  isExactGps: boolean;
  accuracy?: number;
  updatedAtMs?: number;
}

interface SnapLiveMapProps {
  users: MapUserNode[];
  currentUserId?: string;
  selectedUid: string | null;
  onSelectUser: (uid: string | null) => void;
  onPingGps: (user: MapUserNode) => void;
}

type GoogleMapStyle = 'roadmap' | 'hybrid' | 'terrain';

const TILE_URLS: Record<GoogleMapStyle, string> = {
  roadmap: 'https://{s}.google.com/vt/lyrs=m&x={x}&y={y}&z={z}',
  hybrid: 'https://{s}.google.com/vt/lyrs=y&x={x}&y={y}&z={z}',
  terrain: 'https://{s}.google.com/vt/lyrs=p&x={x}&y={y}&z={z}',
};

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function formatAgo(ms?: number): string {
  if (!ms) return 'Just now';
  const diffSec = Math.max(1, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

export default function SnapLiveMap({
  users,
  currentUserId,
  selectedUid,
  onSelectUser,
  onPingGps,
}: SnapLiveMapProps) {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const markersLayerRef = useRef<L.LayerGroup | null>(null);
  const hasFittedInitialRef = useRef(false);
  const lastFlownUidRef = useRef<string | null>(null);

  const [mapStyle, setMapStyle] = useState<GoogleMapStyle>('roadmap');

  // Resolve exact GPS or approximate region coordinates for each user
  const pins = useMemo<ResolvedPin[]>(() => {
    const result: ResolvedPin[] = [];
    users.forEach((u) => {
      const tel = u.sessionTelemetry;
      if (!tel) return;

      if (tel.gps && typeof tel.gps.latitude === 'number' && typeof tel.gps.longitude === 'number') {
        result.push({
          user: u,
          lat: tel.gps.latitude,
          lng: tel.gps.longitude,
          isExactGps: true,
          accuracy: tel.gps.accuracy,
          updatedAtMs: tel.gps.capturedAtMs || tel.updatedAtMs,
        });
      } else if (typeof tel.approxLat === 'number' && typeof tel.approxLng === 'number') {
        result.push({
          user: u,
          lat: tel.approxLat,
          lng: tel.approxLng,
          isExactGps: false,
          updatedAtMs: tel.updatedAtMs,
        });
      }
    });
    return result;
  }, [users]);

  const selectedPin = useMemo(
    () => pins.find((p) => p.user.uid === selectedUid) || null,
    [pins, selectedUid]
  );

  // Initialize Real Google Maps Tile Layer (No API Key Required)
  useEffect(() => {
    if (!mapContainerRef.current || mapInstanceRef.current) return;

    const map = L.map(mapContainerRef.current, {
      center: [26.4499, 80.3319],
      zoom: 5,
      zoomControl: false,
      attributionControl: false,
    });

    const initialLayer = L.tileLayer(TILE_URLS.roadmap, {
      maxZoom: 20,
      subdomains: ['mt0', 'mt1', 'mt2', 'mt3'],
    }).addTo(map);

    L.control.zoom({ position: 'bottomright' }).addTo(map);

    const layerGroup = L.layerGroup().addTo(map);
    mapInstanceRef.current = map;
    tileLayerRef.current = initialLayer;
    markersLayerRef.current = layerGroup;

    setTimeout(() => {
      map.invalidateSize();
    }, 120);

    return () => {
      map.remove();
      mapInstanceRef.current = null;
      tileLayerRef.current = null;
      markersLayerRef.current = null;
    };
  }, []);

  // Switch between Google Map (Roadmap), Satellite (Hybrid), and Terrain
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;

    if (tileLayerRef.current) {
      tileLayerRef.current.remove();
    }

    const nextLayer = L.tileLayer(TILE_URLS[mapStyle], {
      maxZoom: 20,
      subdomains: ['mt0', 'mt1', 'mt2', 'mt3'],
    }).addTo(map);

    tileLayerRef.current = nextLayer;
  }, [mapStyle]);

  // Render Snapchat-Style Glowing Avatar Markers with Live Radar Pulse
  useEffect(() => {
    const map = mapInstanceRef.current;
    const layer = markersLayerRef.current;
    if (!map || !layer) return;

    layer.clearLayers();

    pins.forEach((pin) => {
      const { user, lat, lng, isExactGps } = pin;
      const isSelected = user.uid === selectedUid;
      const name = escapeHtml(user.displayName || user.username || 'User');
      const initial = escapeHtml((user.displayName || user.username || 'U').charAt(0).toUpperCase());
      const ringColor = isSelected ? '#00FF85' : user.isOnline ? '#00FF85' : '#2563EB';
      const avatarSize = isSelected ? '54px' : '46px';

      const avatarMarkup = user.photoURL
        ? `<img src="${escapeHtml(user.photoURL)}" alt="" style="width:100%;height:100%;object-fit:cover;border-radius:9999px;" />`
        : `<div style="width:100%;height:100%;border-radius:9999px;background:#0F2E22;color:#00FF85;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:16px;">${initial}</div>`;

      const pulseMarkup = isExactGps
        ? `<span class="sutraa-gps-pulse" style="position:absolute;inset:-8px;border-radius:9999px;border:2px solid #00FF85;pointer-events:none;"></span>`
        : '';

      const html = `
        <div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-85%);cursor:pointer;user-select:none;">
          <div style="position:relative;width:${avatarSize};height:${avatarSize};border-radius:9999px;padding:3px;background:${ringColor};box-shadow:0 6px 20px rgba(0,0,0,0.45);transition:all 0.2s;">
            ${pulseMarkup}
            ${avatarMarkup}
            ${
              user.isOnline
                ? `<span style="position:absolute;bottom:-1px;right:-1px;width:12px;height:12px;border-radius:9999px;background:#00FF85;border:2px solid #07110E;"></span>`
                : ''
            }
          </div>
          <div style="width:0;height:0;border-left:7px solid transparent;border-right:7px solid transparent;border-top:8px solid ${ringColor};margin-top:-1px;"></div>
          <div style="margin-top:4px;padding:3px 10px;border-radius:9999px;background:rgba(7,17,14,0.94);border:1px solid rgba(255,255,255,0.18);color:#fff;font-size:11px;font-weight:700;white-space:nowrap;box-shadow:0 4px 14px rgba(0,0,0,0.55);">
            ${name} ${isExactGps ? '• LIVE' : ''}
          </div>
        </div>
      `;

      const icon = L.divIcon({
        html,
        className: 'sutraa-snap-pin',
        iconSize: [0, 0],
        iconAnchor: [0, 0],
      });

      const marker = L.marker([lat, lng], { icon });
      marker.on('click', () => {
        lastFlownUidRef.current = user.uid;
        onSelectUser(user.uid);
        map.flyTo([lat, lng], isExactGps ? 16 : 12, { duration: 0.9 });
      });
      marker.addTo(layer);
    });

    if (pins.length > 0 && !hasFittedInitialRef.current) {
      hasFittedInitialRef.current = true;
      if (pins.length === 1) {
        map.setView([pins[0].lat, pins[0].lng], pins[0].isExactGps ? 15 : 11);
      } else {
        const bounds = L.latLngBounds(pins.map((p) => [p.lat, p.lng] as [number, number]));
        map.fitBounds(bounds, { padding: [60, 60], maxZoom: 14 });
      }
    }
  }, [pins, selectedUid, onSelectUser]);

  // Smooth flyTo when user selection changes
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map || !selectedPin) {
      lastFlownUidRef.current = null;
      return;
    }
    if (lastFlownUidRef.current !== selectedPin.user.uid) {
      lastFlownUidRef.current = selectedPin.user.uid;
      map.flyTo([selectedPin.lat, selectedPin.lng], selectedPin.isExactGps ? 16 : 12, {
        duration: 0.9,
      });
    }
  }, [selectedPin]);

  const handleFitAllPins = () => {
    const map = mapInstanceRef.current;
    if (!map || pins.length === 0) return;
    lastFlownUidRef.current = null;
    onSelectUser(null);
    if (pins.length === 1) {
      map.flyTo([pins[0].lat, pins[0].lng], pins[0].isExactGps ? 15 : 11, { duration: 0.8 });
    } else {
      const bounds = L.latLngBounds(pins.map((p) => [p.lat, p.lng] as [number, number]));
      map.flyToBounds(bounds, { padding: [60, 60], maxZoom: 14, duration: 0.8 });
    }
  };

  return (
    <div className="relative w-full h-[480px] sm:h-[540px] rounded-2xl overflow-hidden border border-[#00FF85]/30 bg-[#0B1412] shadow-[0_0_40px_rgba(0,255,133,0.08)]">
      <style>{`
        .leaflet-tile-container img {
          outline: 1px solid transparent;
        }
        @keyframes sutraaRadarPulse {
          0% { transform: scale(0.95); opacity: 0.9; }
          70% { transform: scale(1.45); opacity: 0; }
          100% { transform: scale(1.45); opacity: 0; }
        }
        .sutraa-gps-pulse {
          animation: sutraaRadarPulse 2s infinite ease-out;
        }
      `}</style>

      {/* Live Google Map Canvas */}
      <div ref={mapContainerRef} className="w-full h-full z-0" />

      {/* Top Overlay: Friends Avatar Strip + Map Style Switcher + All Pins */}
      <div className="absolute top-3 left-3 right-3 z-[400] flex flex-wrap items-center justify-between gap-2 pointer-events-none">
        <div className="flex items-center gap-2 overflow-x-auto py-1 px-1.5 rounded-full bg-[#07110E]/92 backdrop-blur-md border border-white/15 pointer-events-auto max-w-full sm:max-w-[55%] shadow-lg">
          {pins.length === 0 ? (
            <span className="px-3 py-1 text-[11px] text-gray-300">
              Waiting for active users to come online...
            </span>
          ) : (
            pins.map((pin) => {
              const active = pin.user.uid === selectedUid;
              return (
                <button
                  key={pin.user.uid}
                  type="button"
                  onClick={() => onSelectUser(pin.user.uid)}
                  className={`inline-flex items-center gap-2 pl-1 pr-3 py-1 rounded-full text-xs font-semibold transition shrink-0 ${
                    active
                      ? 'bg-[#00FF85] text-[#040B0A]'
                      : 'bg-white/10 hover:bg-white/15 text-white'
                  }`}
                >
                  {pin.user.photoURL ? (
                    <img
                      src={pin.user.photoURL}
                      alt=""
                      className="w-6 h-6 rounded-full object-cover"
                    />
                  ) : (
                    <span className="w-6 h-6 rounded-full bg-[#0F2E22] text-[#00FF85] flex items-center justify-center text-[11px] font-bold">
                      {(pin.user.displayName || 'U').charAt(0).toUpperCase()}
                    </span>
                  )}
                  <span className="max-w-[90px] truncate">
                    {pin.user.displayName?.split(' ')[0] || pin.user.username || 'User'}
                  </span>
                </button>
              );
            })
          )}
        </div>

        <div className="flex items-center gap-2 pointer-events-auto">
          {/* Google Map Style Switcher: Map / Satellite / Terrain */}
          <div className="inline-flex items-center p-1 rounded-full bg-[#07110E]/92 backdrop-blur-md border border-white/15 shadow-lg">
            <Layers size={13} className="text-[#00FF85] ml-2 mr-1.5 hidden sm:inline" />
            {(
              [
                { id: 'roadmap', label: 'Google Map' },
                { id: 'hybrid', label: 'Satellite' },
                { id: 'terrain', label: 'Terrain' },
              ] as const
            ).map((mode) => (
              <button
                key={mode.id}
                type="button"
                onClick={() => setMapStyle(mode.id)}
                className={`px-2.5 py-1 rounded-full text-[11px] font-bold transition ${
                  mapStyle === mode.id
                    ? 'bg-[#00FF85] text-[#040B0A]'
                    : 'text-gray-300 hover:text-white'
                }`}
              >
                {mode.label}
              </button>
            ))}
          </div>

          {pins.length > 0 && (
            <button
              type="button"
              onClick={handleFitAllPins}
              title="Show All Users on Map"
              className="px-3 py-2 rounded-full bg-[#07110E]/92 hover:bg-[#0C1B17] backdrop-blur-md border border-white/15 text-xs font-semibold text-[#00FF85] inline-flex items-center gap-1.5 shrink-0 shadow-lg"
            >
              <Maximize2 size={13} />
              <span className="hidden md:inline">All Pins ({pins.length})</span>
            </button>
          )}
        </div>
      </div>

      {/* Bottom Floating Snapchat-Style User Card */}
      {selectedPin && (
        <div className="absolute bottom-4 left-4 right-4 sm:right-auto sm:w-[375px] z-[400] bg-[#07110E]/95 backdrop-blur-xl border border-[#00FF85]/35 rounded-2xl p-4 shadow-2xl space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              {selectedPin.user.photoURL ? (
                <img
                  src={selectedPin.user.photoURL}
                  alt=""
                  className="w-11 h-11 rounded-full object-cover border border-[#00FF85]/50 shrink-0"
                />
              ) : (
                <div className="w-11 h-11 rounded-full bg-[#0F2E22] border border-[#00FF85]/40 text-[#00FF85] flex items-center justify-center font-bold text-base shrink-0">
                  {(selectedPin.user.displayName || 'U').charAt(0).toUpperCase()}
                </div>
              )}

              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <h4 className="text-sm font-bold text-white truncate">
                    {selectedPin.user.displayName || 'Sutra User'}
                  </h4>
                  <span
                    className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase ${
                      selectedPin.isExactGps
                        ? 'bg-[#00FF85]/20 text-[#00FF85]'
                        : 'bg-amber-500/20 text-amber-300'
                    }`}
                  >
                    {selectedPin.isExactGps ? 'Live GPS' : 'Approx City'}
                  </span>
                </div>
                <p className="text-xs text-gray-400 truncate">
                  {selectedPin.user.username ? `@${selectedPin.user.username} • ` : ''}
                  Updated {formatAgo(selectedPin.updatedAtMs)}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => onSelectUser(null)}
              className="p-1 rounded-lg text-gray-400 hover:text-white hover:bg-white/10"
            >
              <X size={15} />
            </button>
          </div>

          {selectedPin.user.sessionTelemetry && (
            <div className="px-3 py-2 rounded-xl bg-[#0C1B17] border border-white/5 text-[11px] text-gray-300 space-y-1">
              <div className="flex items-center gap-1.5">
                {selectedPin.user.sessionTelemetry.deviceType === 'Mobile' ? (
                  <Smartphone size={12} className="text-[#00FF85]" />
                ) : (
                  <Monitor size={12} className="text-[#00FF85]" />
                )}
                <span>
                  {selectedPin.user.sessionTelemetry.deviceType} •{' '}
                  {selectedPin.user.sessionTelemetry.os} •{' '}
                  {selectedPin.user.sessionTelemetry.browser}
                </span>
              </div>
              <div className="flex items-center gap-1.5 text-gray-400">
                <MapPin size={12} className="text-[#00FF85] shrink-0" />
                <span className="truncate">
                  {[
                    selectedPin.user.sessionTelemetry.city,
                    selectedPin.user.sessionTelemetry.region,
                    selectedPin.user.sessionTelemetry.country,
                  ]
                    .filter(Boolean)
                    .join(', ') || selectedPin.user.sessionTelemetry.timezone}{' '}
                  ({selectedPin.lat.toFixed(4)}, {selectedPin.lng.toFixed(4)})
                </span>
              </div>
            </div>
          )}

          <div className="flex items-center gap-2">
            {selectedPin.user.uid !== currentUserId && (
              <button
                type="button"
                onClick={() => onPingGps(selectedPin.user)}
                className="flex-1 py-2 px-3 rounded-xl bg-[#00FF85] hover:bg-[#00e677] text-[#040B0A] text-xs font-bold inline-flex items-center justify-center gap-1.5 transition"
              >
                <Compass size={13} />
                <span>Refresh GPS</span>
              </button>
            )}

            <a
              href={`https://www.google.com/maps?q=${selectedPin.lat},${selectedPin.lng}`}
              target="_blank"
              rel="noreferrer"
              className="flex-1 py-2 px-3 rounded-xl bg-white/10 hover:bg-white/15 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition"
            >
              <span>Directions</span>
              <ExternalLink size={12} />
            </a>
          </div>
        </div>
      )}
    </div>
  );
}