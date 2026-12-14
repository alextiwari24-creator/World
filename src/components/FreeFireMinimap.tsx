import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AdvancedMarker,
  Map as GoogleMap,
  Pin,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import {
  Compass,
  Crosshair,
  Eye,
  Globe,
  MapPin,
  Navigation,
  Search,
  X,
} from 'lucide-react';
import type {
  BeaconItem,
  DropCenter,
  GameMode,
  PlayerState,
  VehicleItem,
  WorldViewMode,
} from '../types/game';
import { INDIAN_CITY_PRESETS } from '../types/game';
import { haversineMeters, latLngToLocalMeters } from '../utils/geo';
import { searchNominatimPlaces, type NominatimSearchResult } from '../utils/clientMapWorld';
import { triggerGmpQuotaBanner } from '../main';

interface FreeFireMinimapProps {
  playerLat: number;
  playerLng: number;
  playerHeading: number;
  cameraHeading: number;
  dropCenter: DropCenter;
  peers: PlayerState[];
  beacons: BeaconItem[];
  vehicles: VehicleItem[];
  worldMode: WorldViewMode;
  gameMode: GameMode;
  hasGoogleMaps?: boolean;
  isExpanded: boolean;
  onToggleExpand: () => void;
  onToggleWorldMode: () => void;
  onDropAtLocation: (lat: number, lng: number, label: string) => void;
}

interface ExpandedTacticalMapProps {
  playerLat: number;
  playerLng: number;
  peers: PlayerState[];
  beacons: BeaconItem[];
  vehicles: VehicleItem[];
  gameMode: GameMode;
  onClose: () => void;
  onDropAtLocation: (lat: number, lng: number, label: string) => void;
}

// Separate lazy-mounted modal so 'places', 'maps', and 'marker' libraries only load when user opens Tactical Map
const ExpandedTacticalMap: React.FC<ExpandedTacticalMapProps> = ({
  playerLat,
  playerLng,
  peers,
  beacons,
  vehicles,
  gameMode,
  onClose,
  onDropAtLocation,
}) => {
  const placesLib = useMapsLibrary('places');
  const [searchQuery, setSearchQuery] = useState('');
  const [suggestions, setSuggestions] = useState<google.maps.places.AutocompleteSuggestion[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [pendingDrop, setPendingDrop] = useState<{ lat: number; lng: number; label: string } | null>(null);
  const [mapCenter, setMapCenter] = useState<{ lat: number; lng: number }>({
    lat: playerLat,
    lng: playerLng,
  });
  const [mapZoom, setMapZoom] = useState(16);
  const [gpsStatus, setGpsStatus] = useState<string | null>(null);

  const sessionTokenRef = useRef<google.maps.places.AutocompleteSessionToken | null>(null);

  // Places Autocomplete (New) with session tokens
  useEffect(() => {
    if (!placesLib) return;
    const trimmed = searchQuery.trim();
    if (!trimmed) {
      setSuggestions([]);
      return;
    }

    const timer = window.setTimeout(async () => {
      try {
        setIsSearching(true);
        const { AutocompleteSessionToken, AutocompleteSuggestion } = placesLib;
        if (!sessionTokenRef.current) {
          sessionTokenRef.current = new AutocompleteSessionToken();
        }
        const res = await AutocompleteSuggestion.fetchAutocompleteSuggestions({
          input: trimmed,
          sessionToken: sessionTokenRef.current,
        });
        setSuggestions(res.suggestions ?? []);
      } catch (err: unknown) {
        const msg = String(err);
        if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED') || msg.includes('OVER_QUERY_LIMIT')) {
          triggerGmpQuotaBanner();
        }
        setSuggestions([]);
      } finally {
        setIsSearching(false);
      }
    }, 200);

    return () => window.clearTimeout(timer);
  }, [placesLib, searchQuery]);

  const handleSelectSuggestion = useCallback(
    async (suggestion: google.maps.places.AutocompleteSuggestion) => {
      if (!placesLib || !suggestion.placePrediction) return;
      try {
        const place = suggestion.placePrediction.toPlace();
        await place.fetchFields({
          fields: ['displayName', 'formattedAddress', 'location', 'viewport'],
        });
        const loc = place.location;
        if (loc) {
          const lat = loc.lat();
          const lng = loc.lng();
          const label = place.displayName || place.formattedAddress || suggestion.placePrediction.text.text;
          setMapCenter({ lat, lng });
          setMapZoom(17);
          setPendingDrop({ lat, lng, label });
          setSearchQuery('');
          setSuggestions([]);
        }
        sessionTokenRef.current = null;
      } catch (err: unknown) {
        const msg = String(err);
        if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED') || msg.includes('OVER_QUERY_LIMIT')) {
          triggerGmpQuotaBanner();
        }
      }
    },
    [placesLib]
  );

  const handleUseMyLocation = useCallback(() => {
    if (!navigator.geolocation) {
      setGpsStatus('Geolocation unavailable in this browser.');
      return;
    }
    setGpsStatus('Locating...');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        setMapCenter({ lat, lng });
        setMapZoom(17);
        setPendingDrop({ lat, lng, label: 'My Current Location' });
        setGpsStatus(null);
      },
      () => {
        setGpsStatus('Location access denied.');
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  }, []);

  const handleConfirmDrop = useCallback(() => {
    if (!pendingDrop) return;
    onDropAtLocation(pendingDrop.lat, pendingDrop.lng, pendingDrop.label);
    onClose();
  }, [pendingDrop, onDropAtLocation, onClose]);

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/80 flex items-center justify-center p-3 sm:p-5 pointer-events-auto">
      <div className="relative w-full max-w-5xl h-[90vh] max-h-[680px] rounded-2xl bg-slate-900 border border-white/15 shadow-2xl overflow-hidden flex flex-col">
        {/* Top Search Header */}
        <div className="flex items-center gap-2.5 px-4 py-3 bg-slate-950 border-b border-white/10">
          <div className="flex items-center gap-2 shrink-0">
            <Compass className="w-5 h-5 text-amber-400" />
            <span className="font-display font-bold text-sm sm:text-base tracking-wide text-white whitespace-nowrap">
              Tactical Drop Map
            </span>
          </div>

          <div className="relative flex-1 max-w-xl">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search Mumbai, Delhi, Jaipur, or any street..."
              className="w-full h-10 pl-9 pr-4 rounded-xl bg-slate-900 border border-white/15 text-sm text-white placeholder:text-slate-400 focus:outline-none focus:border-amber-400"
            />

            {(suggestions.length > 0 || isSearching) && (
              <div className="absolute left-0 right-0 top-11 z-30 rounded-xl bg-slate-950 border border-white/15 shadow-2xl overflow-hidden max-h-60 overflow-y-auto">
                {isSearching && suggestions.length === 0 && (
                  <div className="px-4 py-2.5 text-xs text-slate-400">Searching places...</div>
                )}
                {suggestions.map((s, idx) => (
                  <button
                    key={s.placePrediction?.placeId || idx}
                    type="button"
                    onClick={() => void handleSelectSuggestion(s)}
                    className="w-full text-left px-4 py-2.5 hover:bg-slate-800/90 border-b border-white/5 last:border-none flex items-center gap-2.5 text-xs sm:text-sm text-slate-100"
                  >
                    <MapPin className="w-4 h-4 text-amber-400 shrink-0" />
                    <span className="truncate">{s.placePrediction?.text.text}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={handleUseMyLocation}
            className="min-h-[40px] px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-sky-300 flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Crosshair className="w-4 h-4" />
            <span className="hidden sm:inline">My GPS</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close tactical map"
            className="min-h-[40px] min-w-[40px] rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 flex items-center justify-center shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Indian City Quick-Jump Bar */}
        <div className="flex items-center gap-2 px-4 py-2 bg-slate-900 border-b border-white/10 overflow-x-auto">
          <span className="text-xs font-medium text-slate-400 shrink-0">Quick Drop:</span>
          {INDIAN_CITY_PRESETS.map((city) => (
            <button
              key={city.label}
              type="button"
              onClick={() => {
                setMapCenter({ lat: city.lat, lng: city.lng });
                setMapZoom(17);
                setPendingDrop({ lat: city.lat, lng: city.lng, label: city.label });
              }}
              className="min-h-[34px] px-3 py-1 rounded-lg bg-slate-950 hover:bg-slate-800 border border-white/10 text-xs font-medium text-slate-200 whitespace-nowrap shrink-0"
            >
              {city.label}
            </button>
          ))}
        </div>

        {gpsStatus && (
          <div className="px-4 py-1.5 bg-slate-900 border-b border-white/10 text-xs text-amber-300">
            {gpsStatus}
          </div>
        )}

        {/* Google Map Canvas */}
        <div className="relative flex-1 w-full min-h-[240px]">
          <GoogleMap
            mapId="DEMO_MAP_ID"
            center={mapCenter}
            zoom={mapZoom}
            gestureHandling="greedy"
            disableDefaultUI={true}
            onCameraChanged={(ev) => {
              setMapCenter(ev.detail.center);
              setMapZoom(ev.detail.zoom);
            }}
            onClick={(ev) => {
              const latLng = ev.detail.latLng;
              if (latLng) {
                setPendingDrop({
                  lat: latLng.lat,
                  lng: latLng.lng,
                  label: `Pin (${latLng.lat.toFixed(4)}, ${latLng.lng.toFixed(4)})`,
                });
              }
            }}
            internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
            style={{ width: '100%', height: '100%' }}
          >
            <AdvancedMarker position={{ lat: playerLat, lng: playerLng }} title="You">
              <Pin background="#fbbf24" borderColor="#0f172a" glyphColor="#0f172a" scale={1.1} />
            </AdvancedMarker>

            {peers.map((p) => (
              <AdvancedMarker key={p.id} position={{ lat: p.lat, lng: p.lng }} title={p.name}>
                <Pin background={p.color} borderColor="#ffffff" glyphColor="#ffffff" scale={0.85} />
              </AdvancedMarker>
            ))}

            {beacons.map((b) => (
              <AdvancedMarker key={b.id} position={{ lat: b.lat, lng: b.lng }} title={b.label}>
                <Pin
                  background={b.kind === 'crown' ? '#f59e0b' : b.kind === 'boost' ? '#06b6d4' : '#10b981'}
                  borderColor="#020617"
                  glyphColor="#ffffff"
                  scale={0.8}
                />
              </AdvancedMarker>
            ))}

            {vehicles.map((v) => (
              <AdvancedMarker key={v.id} position={{ lat: v.lat, lng: v.lng }} title={v.label}>
                <Pin
                  background="#38bdf8"
                  borderColor="#020617"
                  glyphColor="#020617"
                  scale={0.78}
                />
              </AdvancedMarker>
            ))}

            {pendingDrop && (
              <AdvancedMarker position={{ lat: pendingDrop.lat, lng: pendingDrop.lng }} title={pendingDrop.label}>
                <Pin background="#ef4444" borderColor="#ffffff" glyphColor="#ffffff" scale={1.25} />
              </AdvancedMarker>
            )}
          </GoogleMap>

          {/* Floating Bottom Action Strip inside Map */}
          <div className="absolute bottom-3 left-3 right-3 flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 rounded-xl bg-slate-950/90 border border-white/15">
            <div className="flex items-center gap-4 text-xs text-slate-300">
              <span className="font-mono-tabular">
                {playerLat.toFixed(5)}, {playerLng.toFixed(5)}
              </span>
              <span aria-hidden="true">·</span>
              <span>
                {vehicles.length} vehicles · {beacons.length} beacons · {peers.length} {gameMode === 'online' ? 'players' : 'bots'}
              </span>
              {pendingDrop && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-amber-300 font-medium truncate max-w-[200px]">
                    Target: {pendingDrop.label} ({Math.round(haversineMeters(playerLat, playerLng, pendingDrop.lat, pendingDrop.lng))}m)
                  </span>
                </>
              )}
            </div>

            <div className="flex items-center gap-2 ml-auto">
              {pendingDrop ? (
                <button
                  type="button"
                  onClick={handleConfirmDrop}
                  className="min-h-[40px] px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-display font-bold text-xs sm:text-sm flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Navigation className="w-4 h-4" />
                  <span>{gameMode === 'online' ? 'Drop Squad Here' : 'Drop Here'}</span>
                </button>
              ) : (
                <span className="text-xs text-slate-400">
                  Search above or tap anywhere on the map to set a drop pin
                </span>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

const OsmExpandedTacticalMap: React.FC<ExpandedTacticalMapProps> = ({
  playerLat,
  playerLng,
  peers,
  beacons,
  vehicles,
  gameMode,
  onClose,
  onDropAtLocation,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [results, setResults] = useState<NominatimSearchResult[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [pendingDrop, setPendingDrop] = useState<{ lat: number; lng: number; label: string } | null>(null);
  const [gpsStatus, setGpsStatus] = useState<string | null>(null);

  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (!trimmed) {
      setResults([]);
      return;
    }
    const timer = window.setTimeout(async () => {
      setIsSearching(true);
      const found = await searchNominatimPlaces(trimmed);
      setResults(found);
      setIsSearching(false);
    }, 320);
    return () => window.clearTimeout(timer);
  }, [searchQuery]);

  const handleUseMyLocation = useCallback(() => {
    if (!navigator.geolocation) {
      setGpsStatus('Geolocation unavailable in this browser.');
      return;
    }
    setGpsStatus('Locating...');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setPendingDrop({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          label: 'My Current Location',
        });
        setGpsStatus(null);
      },
      () => {
        setGpsStatus('Location access denied.');
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  }, []);

  const handleConfirmDrop = useCallback(() => {
    if (!pendingDrop) return;
    onDropAtLocation(pendingDrop.lat, pendingDrop.lng, pendingDrop.label);
    onClose();
  }, [pendingDrop, onDropAtLocation, onClose]);

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/85 flex items-center justify-center p-3 sm:p-5 pointer-events-auto">
      <div className="relative w-full max-w-4xl rounded-2xl bg-slate-900 border border-white/15 shadow-2xl overflow-hidden flex flex-col">
        <div className="flex items-center gap-2.5 px-4 py-3 bg-slate-950 border-b border-white/10">
          <div className="flex items-center gap-2 shrink-0">
            <Compass className="w-5 h-5 text-amber-400" />
            <span className="font-display font-bold text-sm sm:text-base tracking-wide text-white whitespace-nowrap">
              Tactical Drop Search (OpenStreetMap)
            </span>
          </div>

          <div className="relative flex-1 max-w-xl">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search any city, landmark, or street..."
              className="w-full h-10 pl-9 pr-4 rounded-xl bg-slate-900 border border-white/15 text-sm text-white placeholder:text-slate-400 focus:outline-none focus:border-amber-400"
            />
            {(results.length > 0 || isSearching) && (
              <div className="absolute left-0 right-0 top-11 z-30 rounded-xl bg-slate-950 border border-white/15 shadow-2xl overflow-hidden max-h-60 overflow-y-auto">
                {isSearching && results.length === 0 && (
                  <div className="px-4 py-2.5 text-xs text-slate-400">Searching OpenStreetMap...</div>
                )}
                {results.map((r, idx) => (
                  <button
                    key={`${r.lat}_${r.lng}_${idx}`}
                    type="button"
                    onClick={() => {
                      setPendingDrop(r);
                      setSearchQuery('');
                      setResults([]);
                    }}
                    className="w-full text-left px-4 py-2.5 hover:bg-slate-800/90 border-b border-white/5 last:border-none flex items-center gap-2.5 text-xs sm:text-sm text-slate-100"
                  >
                    <MapPin className="w-4 h-4 text-amber-400 shrink-0" />
                    <span className="truncate">{r.label}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={handleUseMyLocation}
            className="min-h-[40px] px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-sky-300 flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Crosshair className="w-4 h-4" />
            <span className="hidden sm:inline">My GPS</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close tactical map"
            className="min-h-[40px] min-w-[40px] rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 flex items-center justify-center shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 bg-slate-900 space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {INDIAN_CITY_PRESETS.map((city) => {
              const active =
                pendingDrop &&
                Math.abs(pendingDrop.lat - city.lat) < 0.0001 &&
                Math.abs(pendingDrop.lng - city.lng) < 0.0001;
              return (
                <button
                  key={city.label}
                  type="button"
                  onClick={() => setPendingDrop({ lat: city.lat, lng: city.lng, label: city.label })}
                  className={`px-3 py-2.5 rounded-xl border text-left transition-colors ${
                    active
                      ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                      : 'bg-slate-950/80 hover:bg-slate-800 border-white/10 text-slate-200'
                  }`}
                >
                  <div className="text-xs font-semibold truncate">{city.label}</div>
                  <div className="text-[10px] text-slate-400 font-mono-tabular mt-0.5">
                    {city.lat.toFixed(3)}, {city.lng.toFixed(3)}
                  </div>
                </button>
              );
            })}
          </div>

          {gpsStatus && <div className="text-xs text-amber-300">{gpsStatus}</div>}

          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl bg-slate-950/90 border border-white/15">
            <div className="flex flex-wrap items-center gap-3 text-xs text-slate-300">
              <span className="font-mono-tabular">
                Current: {playerLat.toFixed(5)}, {playerLng.toFixed(5)}
              </span>
              <span aria-hidden="true">·</span>
              <span>
                {vehicles.length} vehicles · {beacons.length} beacons · {peers.length}{' '}
                {gameMode === 'online' ? 'players' : 'bots'}
              </span>
            </div>

            {pendingDrop ? (
              <button
                type="button"
                onClick={handleConfirmDrop}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-display font-bold text-xs sm:text-sm flex items-center gap-1.5 whitespace-nowrap ml-auto"
              >
                <Navigation className="w-4 h-4" />
                <span>Drop at {pendingDrop.label.split(',')[0]}</span>
              </button>
            ) : (
              <span className="text-xs text-slate-400 ml-auto">
                Search any city/street above or choose a quick drop
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export const FreeFireMinimap: React.FC<FreeFireMinimapProps> = ({
  playerLat,
  playerLng,
  cameraHeading,
  dropCenter,
  peers,
  beacons,
  vehicles,
  worldMode,
  gameMode,
  hasGoogleMaps = true,
  isExpanded,
  onToggleExpand,
  onToggleWorldMode,
  onDropAtLocation,
}) => {
  const radarRadiusM = 140;
  const radarPx = 68;

  const projectToRadar = (lat: number, lng: number) => {
    const { x, z } = latLngToLocalMeters(playerLat, playerLng, lat, lng);
    const rad = (-cameraHeading * Math.PI) / 180;
    const rx = x * Math.cos(rad) - z * Math.sin(rad);
    const rz = x * Math.sin(rad) + z * Math.cos(rad);
    const scale = (radarPx - 10) / radarRadiusM;
    let px = rx * scale;
    let py = rz * scale;
    const mag = Math.hypot(px, py);
    const maxR = radarPx - 7;
    if (mag > maxR) {
      px = (px / mag) * maxR;
      py = (py / mag) * maxR;
    }
    return { cx: radarPx + px, cy: radarPx + py };
  };

  return (
    <>
      {/* TOP-LEFT FREE FIRE RADAR MINIMAP + QUICK MAP/VIEW ACTIONS */}
      <div className="fixed top-3 left-3 z-30 flex items-start gap-2.5 pointer-events-auto">
        <div className="flex flex-col items-start gap-1.5">
          <button
            type="button"
            onClick={onToggleExpand}
            aria-label="Open tactical map and location search"
            className="group relative w-[124px] h-[124px] sm:w-[136px] sm:h-[136px] rounded-2xl bg-slate-950/80 border border-white/20 shadow-xl overflow-hidden hover:border-amber-400/70 transition-colors focus-visible:outline-2 focus-visible:outline-amber-400"
          >
            <svg viewBox="0 0 136 136" className="w-full h-full">
              <circle cx="68" cy="68" r="62" fill="#09111e" stroke="rgba(148,163,184,0.22)" strokeWidth="1" />
              <circle cx="68" cy="68" r="42" fill="none" stroke="rgba(148,163,184,0.16)" strokeWidth="1" strokeDasharray="3 3" />
              <circle cx="68" cy="68" r="21" fill="none" stroke="rgba(148,163,184,0.16)" strokeWidth="1" />
              <line x1="68" y1="6" x2="68" y2="130" stroke="rgba(148,163,184,0.12)" strokeWidth="1" />
              <line x1="6" y1="68" x2="130" y2="68" stroke="rgba(148,163,184,0.12)" strokeWidth="1" />

              <path
                d="M 68 68 L 43 18 A 56 56 0 0 1 93 18 Z"
                fill="rgba(56, 189, 248, 0.14)"
              />

              {(() => {
                const northAngle = (-cameraHeading * Math.PI) / 180;
                const nx = 68 + Math.sin(northAngle) * 56;
                const ny = 68 - Math.cos(northAngle) * 56;
                return (
                  <g>
                    <circle cx={nx} cy={ny} r="7" fill="#ef4444" />
                    <text
                      x={nx}
                      y={ny + 3}
                      textAnchor="middle"
                      fontSize="8"
                      fontWeight="700"
                      fill="#ffffff"
                    >
                      N
                    </text>
                  </g>
                );
              })()}

              {beacons.map((b) => {
                const pt = projectToRadar(b.lat, b.lng);
                const fill = b.kind === 'crown' ? '#f59e0b' : b.kind === 'boost' ? '#06b6d4' : '#10b981';
                return (
                  <rect
                    key={b.id}
                    x={pt.cx - 3}
                    y={pt.cy - 3}
                    width="6"
                    height="6"
                    rx="1.5"
                    transform={`rotate(45 ${pt.cx} ${pt.cy})`}
                    fill={fill}
                    stroke="#020617"
                    strokeWidth="1"
                  />
                );
              })}

              {vehicles.map((v) => {
                const pt = projectToRadar(v.lat, v.lng);
                return (
                  <rect
                    key={v.id}
                    x={pt.cx - 3.5}
                    y={pt.cy - 2.5}
                    width="7"
                    height="5"
                    rx="1.5"
                    fill="#38bdf8"
                    stroke="#f8fafc"
                    strokeWidth="0.9"
                  />
                );
              })}

              {peers.map((p) => {
                const pt = projectToRadar(p.lat, p.lng);
                return (
                  <circle
                    key={p.id}
                    cx={pt.cx}
                    cy={pt.cy}
                    r="4"
                    fill={p.color}
                    stroke="#ffffff"
                    strokeWidth="1.2"
                  />
                );
              })}

              <polygon
                points="68,59 74,73 68,69 62,73"
                fill="#fbbf24"
                stroke="#0f172a"
                strokeWidth="1.2"
              />
            </svg>

            <div className="absolute inset-x-0 bottom-0 px-2 py-1 bg-slate-950/85 border-t border-white/10 flex items-center justify-between text-[10px] font-medium text-slate-200">
              <span className="truncate max-w-[78px]">{dropCenter.label}</span>
              <span className="text-amber-400 font-display font-bold shrink-0">MAP</span>
            </div>
          </button>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onToggleExpand}
              className="min-h-[40px] px-3 py-1.5 rounded-xl bg-slate-950/85 hover:bg-slate-900 border border-white/15 text-xs font-semibold text-white flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
            >
              <Search className="w-3.5 h-3.5 text-amber-400" />
              <span>Search Map</span>
            </button>

            {hasGoogleMaps && (
              <button
                type="button"
                onClick={onToggleWorldMode}
                className="min-h-[40px] px-3 py-1.5 rounded-xl bg-slate-950/85 hover:bg-slate-900 border border-white/15 text-xs font-semibold text-white flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
              >
                {worldMode === 'streetview' ? (
                  <>
                    <Globe className="w-3.5 h-3.5 text-sky-400" />
                    <span>3D City</span>
                  </>
                ) : (
                  <>
                    <Eye className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Street 3D</span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      </div>

      {isExpanded &&
        (hasGoogleMaps ? (
          <ExpandedTacticalMap
            playerLat={playerLat}
            playerLng={playerLng}
            peers={peers}
            beacons={beacons}
            vehicles={vehicles}
            gameMode={gameMode}
            onClose={onToggleExpand}
            onDropAtLocation={onDropAtLocation}
          />
        ) : (
          <OsmExpandedTacticalMap
            playerLat={playerLat}
            playerLng={playerLng}
            peers={peers}
            beacons={beacons}
            vehicles={vehicles}
            gameMode={gameMode}
            onClose={onToggleExpand}
            onDropAtLocation={onDropAtLocation}
          />
        ))}
    </>
  );
};
