import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { APIProvider } from '@vis.gl/react-google-maps';
import {
  ExternalLink,
  Gauge,
  MapPin,
  Menu,
  RefreshCw,
  RotateCw,
  Shield,
  Sparkles,
  Trophy,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { StreetViewArena } from './components/StreetViewArena';
import { Aerial3DArena } from './components/Aerial3DArena';
import { WorldOverlay3D } from './components/WorldOverlay3D';
import { FreeFireMinimap } from './components/FreeFireMinimap';
import { TouchControls, type DriveControlKey } from './components/TouchControls';
import { LobbyModal } from './components/LobbyModal';
import { CheatPhoneModal } from './components/CheatPhoneModal';
import { isBikeKind } from './three/VehicleRig';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  auth,
  loadRiderProfile,
  loadTopLeaderboard,
  saveRiderCloudState,
  signInWithGoogle,
  signOutFirebase,
  type LeaderboardEntryRecord,
} from './firebase';
import {
  OPERATOR_SKINS,
  type ActivityToast,
  type AiWorldBlueprint,
  type BeaconItem,
  type CheatEntry,
  type DropCenter,
  type GameMode,
  type LivePose,
  type OperatorSkin,
  type PlayerAction,
  type PlayerState,
  type StuntRamp,
  type VehicleItem,
  type VehicleKind,
  type WorldViewMode,
} from './types/game';
import {
  bearingDegrees,
  haversineMeters,
  latLngToLocalMeters,
  moveLatLngByMeters,
  normalizeAngle,
  shortestAngleDiff,
} from './utils/geo';
import { sfx } from './utils/audio';
import { buildClientMapWorld } from './utils/clientMapWorld';

const INITIAL_DROP: DropCenter = {
  lat: 18.9432,
  lng: 72.8235,
  label: 'Mumbai Marine Drive',
};

const ENV_MAPS_KEY = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined) || '';
const mapsConfigPromise: Promise<string> | null = ENV_MAPS_KEY
  ? null
  : fetch('/api/maps-config', { signal: AbortSignal.timeout(1600) })
      .then((res) => {
        const ctype = res.headers.get('content-type') || '';
        if (!res.ok || !ctype.includes('application/json')) return null;
        return res.json();
      })
      .then((data: { apiKey?: string } | null) => data?.apiKey || '')
      .catch(() => '');

function getVehicleLabel(kind: VehicleKind): string {
  switch (kind) {
    case 'duke':
      return 'Duke 390 Stunt';
    case 'bullet':
      return 'Bullet 350 Classic';
    case 'hayabusa':
      return 'Hayabusa 1300R';
    case 'auto':
      return 'Desi Auto-Rickshaw';
    case 'thar':
      return 'Thar 4x4 Black';
    case 'f1':
      return 'Formula 1 Racer';
    case 'car':
      return 'Super Coupe';
    case 'buggy':
      return 'Dune Buggy';
    default:
      return 'Street Moto';
  }
}

function createOfflineBots(centerLat: number, centerLng: number): PlayerState[] {
  const botSpecs: Array<{ id: string; name: string; color: string; vehicleType: VehicleKind | null }> = [
    { id: 'bot_1', name: 'Kabir', color: '#f97316', vehicleType: 'duke' },
    { id: 'bot_2', name: 'Ananya', color: '#10b981', vehicleType: null },
    { id: 'bot_3', name: 'Arjun', color: '#2563eb', vehicleType: 'bullet' },
    { id: 'bot_4', name: 'Meera', color: '#ef4444', vehicleType: null },
  ];
  return botSpecs.map((b, idx) => {
    const angle = (idx * 90 + 25) * (Math.PI / 180);
    const dist = 26 + idx * 13;
    const pos = moveLatLngByMeters(centerLat, centerLng, Math.cos(angle) * dist, Math.sin(angle) * dist);
    return {
      id: b.id,
      name: b.name,
      color: b.color,
      lat: pos.lat,
      lng: pos.lng,
      heading: normalizeAngle(idx * 90 + 180),
      altitude: 0,
      action: b.vehicleType ? 'drive' : 'walk',
      vehicleType: b.vehicleType,
      score: 0,
      hp: 100,
      tags: 0,
      isBot: true,
    };
  });
}

function createOfflineVehicles(centerLat: number, centerLng: number): VehicleItem[] {
  const specs: Array<{ kind: VehicleKind; dist: number; angleDeg: number; color: string }> = [
    { kind: 'duke', dist: 7.5, angleDeg: 14, color: '#f97316' },
    { kind: 'bullet', dist: 15, angleDeg: 342, color: '#18181b' },
    { kind: 'auto', dist: 24, angleDeg: 65, color: '#eab308' },
    { kind: 'thar', dist: 33, angleDeg: 145, color: '#111827' },
    { kind: 'hayabusa', dist: 44, angleDeg: 250, color: '#2563eb' },
    { kind: 'f1', dist: 52, angleDeg: 310, color: '#e11d48' },
  ];
  return specs.map((s, idx) => {
    const rad = (s.angleDeg * Math.PI) / 180;
    const pos = moveLatLngByMeters(centerLat, centerLng, Math.cos(rad) * s.dist, Math.sin(rad) * s.dist);
    return {
      id: `off_veh_${Date.now()}_${idx}`,
      kind: s.kind,
      lat: pos.lat,
      lng: pos.lng,
      heading: normalizeAngle(s.angleDeg + 90),
      color: s.color,
      label: getVehicleLabel(s.kind),
    };
  });
}

function createStuntRamps(centerLat: number, centerLng: number): StuntRamp[] {
  const specs = [
    { dist: 28, angleDeg: 5, heading: 0, width: 4.8, length: 12, height: 3.1 },
    { dist: 56, angleDeg: 95, heading: 90, width: 5.2, length: 14, height: 3.8 },
    { dist: 64, angleDeg: 215, heading: 180, width: 4.6, length: 11, height: 2.9 },
  ];
  return specs.map((s, idx) => {
    const rad = (s.angleDeg * Math.PI) / 180;
    const pos = moveLatLngByMeters(centerLat, centerLng, Math.cos(rad) * s.dist, Math.sin(rad) * s.dist);
    return {
      id: `rmp_${Date.now()}_${idx}`,
      lat: pos.lat,
      lng: pos.lng,
      heading: s.heading,
      width: s.width,
      length: s.length,
      height: s.height,
    };
  });
}

function createOfflineBeacons(centerLat: number, centerLng: number, count = 7): BeaconItem[] {
  const items: BeaconItem[] = [];
  for (let i = 0; i < count; i++) {
    const angle = (i * (360 / count) + Math.random() * 35) * (Math.PI / 180);
    const dist = 26 + Math.random() * 88;
    const pos = moveLatLngByMeters(centerLat, centerLng, Math.cos(angle) * dist, Math.sin(angle) * dist);
    const roll = Math.random();
    const kind: BeaconItem['kind'] = roll > 0.8 ? 'crown' : roll > 0.45 ? 'boost' : 'supply';
    items.push({
      id: `off_bcn_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 6)}`,
      lat: pos.lat,
      lng: pos.lng,
      kind,
      points: kind === 'crown' ? 250 : kind === 'boost' ? 150 : 100,
      label: kind === 'crown' ? 'Apex Relay' : kind === 'boost' ? 'Turbo Cell' : 'Supply Drop',
    });
  }
  return items;
}

export default function App() {
  const [mapsApiKey, setMapsApiKey] = useState<string>(ENV_MAPS_KEY);
  const [mapsConfigReady, setMapsConfigReady] = useState<boolean>(Boolean(ENV_MAPS_KEY));
  const [quotaExceeded, setQuotaExceeded] = useState(false);

  // Lobby & mode state
  const [showLobby, setShowLobby] = useState(true);
  const [showPhone, setShowPhone] = useState(false);
  const [gameMode, setGameMode] = useState<GameMode>('offline');
  const [worldMode, setWorldMode] = useState<WorldViewMode>('streetview');
  const [playerName, setPlayerName] = useState('Rohan');
  const [roomCode, setRoomCode] = useState('INDIA-1');
  const [selectedSkin, setSelectedSkin] = useState<OperatorSkin>(OPERATOR_SKINS[0]);
  const [isMapExpanded, setIsMapExpanded] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [dismissPortraitHint, setDismissPortraitHint] = useState(false);

  // World & match state
  const [dropCenter, setDropCenter] = useState<DropCenter>(INITIAL_DROP);
  const [dropToken, setDropToken] = useState(1);

  const [playerLat, setPlayerLat] = useState(INITIAL_DROP.lat);
  const [playerLng, setPlayerLng] = useState(INITIAL_DROP.lng);
  const [cameraHeading, setCameraHeading] = useState(0);

  const [isRunning, setIsRunning] = useState(false);
  const [isRiding, setIsRiding] = useState(false);
  const [isRidingBike, setIsRidingBike] = useState(false);
  const [isWheelie, setIsWheelie] = useState(false);
  const [activeVehicleColor, setActiveVehicleColor] = useState('#f97316');
  const [speedKmh, setSpeedKmh] = useState(0);
  const [stamina, setStamina] = useState(100);
  const [dashCooldownRatio, setDashCooldownRatio] = useState(0);
  const [score, setScore] = useState(0);
  const [tags, setTags] = useState(0);
  const [hp, setHp] = useState(100);

  const [peers, setPeers] = useState<PlayerState[]>(() => createOfflineBots(INITIAL_DROP.lat, INITIAL_DROP.lng));
  const [beacons, setBeacons] = useState<BeaconItem[]>(() => createOfflineBeacons(INITIAL_DROP.lat, INITIAL_DROP.lng));
  const [vehicles, setVehicles] = useState<VehicleItem[]>(() => createOfflineVehicles(INITIAL_DROP.lat, INITIAL_DROP.lng));
  const [stuntRamps, setStuntRamps] = useState<StuntRamp[]>(() => createStuntRamps(INITIAL_DROP.lat, INITIAL_DROP.lng));
  const [toasts, setToasts] = useState<ActivityToast[]>([]);
  const [wsConnected, setWsConnected] = useState(false);

  // AI Street View & 3D World Fallback State
  const [aiWorldActive, setAiWorldActive] = useState(false);
  const [aiBlueprint, setAiBlueprint] = useState<AiWorldBlueprint | null>(null);
  const [isGeneratingAi, setIsGeneratingAi] = useState(false);
  const [aiWorldError, setAiWorldError] = useState<string | null>(null);
  const aiGenSeqRef = useRef(0);
  const lastAutoAnalyzeAtRef = useRef(0);

  // Firebase Auth & Firestore Cloud Save / Leaderboard State
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [cloudBestScore, setCloudBestScore] = useState(0);
  const [cloudTotalTags, setCloudTotalTags] = useState(0);
  const [isSyncingCloud, setIsSyncingCloud] = useState(false);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntryRecord[]>([]);
  const lastSavedSigRef = useRef('');

  // Live mutable refs for 60fps physics loop
  const physRef = useRef({
    lat: INITIAL_DROP.lat,
    lng: INITIAL_DROP.lng,
    heading: 0,
    altitude: 0,
    vx: 0,
    vz: 0,
    vy: 0,
    turnRate: 0,
    steerInput: 0,
    wheelieInput: false,
    wheelieAngle: 0,
    wheelieStuntTimer: 0,
    superJump: false,
    infNitro: false,
    wasOnRamp: false,
    rampMaxY: 0,
    rampSlopeRatio: 0.25,
    impactIntensity: 0,
    cameraShake: 0,
    coyoteTimer: 0,
    jumpBufferTimer: 0,
    lastBumpAt: 0,
    action: 'idle' as PlayerAction,
    vehicleType: null as VehicleKind | null,
    vehicleColor: '#f97316',
    camHeading: 0,
    camPitch: -11,
    camZoom: 1,
    stamina: 100,
    isRunning: false,
    dashTimer: 0,
    dashCooldown: 0,
    stepTimer: 0,
  });

  const livePoseRef = useRef<LivePose>({
    lat: INITIAL_DROP.lat,
    lng: INITIAL_DROP.lng,
    heading: 0,
    altitude: 0,
    vx: 0,
    vz: 0,
    vy: 0,
    speed: 0,
    signedSpeed: 0,
    isBraking: false,
    turnRate: 0,
    steerInput: 0,
    wheelieAngle: 0,
    nitroActive: false,
    impactIntensity: 0,
    cameraShake: 0,
    action: 'idle',
    vehicleType: null,
    camHeading: 0,
    camPitch: -11,
    camZoom: 1,
    isMoving: false,
  });

  const joystickRef = useRef({ vx: 0, vy: 0 });
  const driveControlsRef = useRef<Record<DriveControlKey, boolean>>({
    left: false,
    right: false,
    accel: false,
    brake: false,
  });
  const keysRef = useRef<Record<string, boolean>>({});
  const peersRef = useRef<PlayerState[]>(peers);
  const beaconsRef = useRef<BeaconItem[]>(beacons);
  const vehiclesRef = useRef<VehicleItem[]>(vehicles);
  const rampsRef = useRef<StuntRamp[]>(stuntRamps);
  const gameModeRef = useRef<GameMode>(gameMode);
  const wsRef = useRef<WebSocket | null>(null);
  const selfWsIdRef = useRef<string>('');
  const dropCenterRef = useRef<DropCenter>(dropCenter);

  peersRef.current = peers;
  beaconsRef.current = beacons;
  vehiclesRef.current = vehicles;
  rampsRef.current = stuntRamps;
  gameModeRef.current = gameMode;
  dropCenterRef.current = dropCenter;

  const pushToast = useCallback((text: string, tone: ActivityToast['tone'] = 'info') => {
    const id = `tst_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-2), { id, text, tone }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3200);
  }, []);

  // Firebase Auth Readiness Gate & Initial Cloud Profile Load
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setAuthReady(true);
      if (!user) {
        setCloudBestScore(0);
        setCloudTotalTags(0);
        setLeaderboard([]);
        lastSavedSigRef.current = '';
        return;
      }

      void (async () => {
        try {
          const [profile, topBoard] = await Promise.all([
            loadRiderProfile(user.uid),
            loadTopLeaderboard(),
          ]);
          if (profile) {
            setPlayerName(profile.displayName);
            const matchedSkin = OPERATOR_SKINS.find((s) => s.id === profile.skinId);
            if (matchedSkin) setSelectedSkin(matchedSkin);
            setCloudBestScore(profile.bestScore);
            setCloudTotalTags(profile.totalTags);
            lastSavedSigRef.current = `${profile.displayName}|${profile.skinId}|${profile.bestScore}|${profile.totalTags}|${profile.lastDropLabel}`;
          } else if (user.displayName) {
            setPlayerName(user.displayName.split(' ')[0].slice(0, 24) || 'Rohan');
          }
          setLeaderboard(topBoard);
        } catch (err) {
          console.error('Failed to load Firebase profile:', err);
        }
      })();
    });
    return () => unsub();
  }, []);

  const syncCloudProfile = useCallback(
    async (silent = false) => {
      const user = firebaseUser;
      if (!authReady || !user) return;
      const nextBest = Math.max(cloudBestScore, score);
      const nextTags = Math.max(cloudTotalTags, tags);
      const sig = `${playerName}|${selectedSkin.id}|${nextBest}|${nextTags}|${dropCenter.label}`;
      if (silent && sig === lastSavedSigRef.current) return;

      setIsSyncingCloud(true);
      try {
        await saveRiderCloudState({
          uid: user.uid,
          displayName: playerName,
          skinId: selectedSkin.id,
          bestScore: nextBest,
          totalTags: nextTags,
          lastDropLabel: dropCenter.label,
          lastDropLat: dropCenter.lat,
          lastDropLng: dropCenter.lng,
        });
        lastSavedSigRef.current = sig;
        setCloudBestScore(nextBest);
        setCloudTotalTags(nextTags);
        const topBoard = await loadTopLeaderboard();
        setLeaderboard(topBoard);
        if (!silent) {
          pushToast('Synced progress & rankings to Firebase', 'score');
        }
      } catch (err) {
        if (!silent) {
          const msg = err instanceof Error ? err.message : 'Cloud sync failed';
          pushToast(msg.includes('Quota') ? 'Firestore daily quota reached' : 'Cloud sync failed', 'alert');
        }
      } finally {
        setIsSyncingCloud(false);
      }
    },
    [
      authReady,
      firebaseUser,
      cloudBestScore,
      cloudTotalTags,
      score,
      tags,
      playerName,
      selectedSkin.id,
      dropCenter.label,
      dropCenter.lat,
      dropCenter.lng,
      pushToast,
    ]
  );

  // Debounced cloud progress save (only when authenticated & milestone metrics change, >= 6s)
  useEffect(() => {
    if (!authReady || !firebaseUser) return;
    const nextBest = Math.max(cloudBestScore, score);
    const nextTags = Math.max(cloudTotalTags, tags);
    const sig = `${playerName}|${selectedSkin.id}|${nextBest}|${nextTags}|${dropCenter.label}`;
    if (sig === lastSavedSigRef.current) return;

    const timer = window.setTimeout(() => {
      void syncCloudProfile(true);
    }, 6000);
    return () => window.clearTimeout(timer);
  }, [
    authReady,
    firebaseUser,
    cloudBestScore,
    cloudTotalTags,
    score,
    tags,
    playerName,
    selectedSkin.id,
    dropCenter.label,
    syncCloudProfile,
  ]);

  const handleGoogleSignIn = useCallback(async () => {
    try {
      const user = await signInWithGoogle();
      pushToast(`Signed in as ${user.displayName || 'Rider'}`, 'score');
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('unauthorized-domain')) {
        pushToast('Add this domain in Firebase Auth -> Authorized domains', 'alert');
      } else if (!msg.includes('popup-closed-by-user')) {
        pushToast('Google Sign-In failed — try again', 'alert');
      }
    }
  }, [pushToast]);

  const handleFirebaseSignOut = useCallback(async () => {
    await signOutFirebase();
    pushToast('Signed out from cloud save', 'info');
  }, [pushToast]);

  // Resolve eager Maps config if VITE_GOOGLE_MAPS_API_KEY wasn't injected at build time
  useEffect(() => {
    if (mapsApiKey) {
      setMapsConfigReady(true);
      return;
    }
    if (!mapsConfigPromise) {
      setMapsConfigReady(true);
      return;
    }
    let active = true;
    void mapsConfigPromise
      .then((key) => {
        if (active && key) {
          setMapsApiKey(key);
        }
      })
      .finally(() => {
        if (active) {
          setMapsConfigReady(true);
        }
      });
    return () => {
      active = false;
    };
  }, [mapsApiKey]);

  // WebSocket Online Multiplayer Lifecycle
  useEffect(() => {
    if (gameMode !== 'online') {
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
      setWsConnected(false);
      physRef.current.vehicleType = null;
      physRef.current.wheelieInput = false;
      setIsRiding(false);
      setIsRidingBike(false);
      setIsWheelie(false);
      setPeers(createOfflineBots(physRef.current.lat, physRef.current.lng));
      setBeacons(createOfflineBeacons(physRef.current.lat, physRef.current.lng));
      setVehicles(createOfflineVehicles(physRef.current.lat, physRef.current.lng));
      setStuntRamps(createStuntRamps(physRef.current.lat, physRef.current.lng));
      return;
    }

    let closedByUser = false;
    let reconnectTimer = 0;

    const connect = () => {
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${proto}//${window.location.host}/ws`);
      wsRef.current = ws;

      ws.onopen = () => {
        setWsConnected(true);
        ws.send(
          JSON.stringify({
            type: 'join',
            roomId: roomCode || 'GLOBAL-1',
            name: playerName || 'Alex',
            color: selectedSkin.color,
            lat: physRef.current.lat,
            lng: physRef.current.lng,
            label: dropCenterRef.current.label,
          })
        );
      };

      ws.onmessage = (event) => {
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(String(event.data));
        } catch {
          return;
        }
        const type = msg.type;
        if (type === 'room:init') {
          selfWsIdRef.current = String(msg.selfId || '');
          physRef.current.vehicleType = null;
          physRef.current.wheelieInput = false;
          setIsRiding(false);
          setIsRidingBike(false);
          setIsWheelie(false);
          const dc = msg.dropCenter as DropCenter | undefined;
          if (dc) {
            setDropCenter(dc);
            physRef.current.lat = dc.lat;
            physRef.current.lng = dc.lng;
            livePoseRef.current.lat = dc.lat;
            livePoseRef.current.lng = dc.lng;
            setPlayerLat(dc.lat);
            setPlayerLng(dc.lng);
            setStuntRamps(createStuntRamps(dc.lat, dc.lng));
            setDropToken((t) => t + 1);
          }
          const incomingPlayers = (msg.players as PlayerState[]) || [];
          setPeers(incomingPlayers.filter((p) => p.id !== selfWsIdRef.current));
          if (Array.isArray(msg.beacons)) {
            setBeacons(msg.beacons as BeaconItem[]);
          }
          if (Array.isArray(msg.vehicles)) {
            setVehicles(msg.vehicles as VehicleItem[]);
          }
          pushToast(`Joined squad room ${String(msg.roomId || roomCode)}`, 'info');
        } else if (type === 'player:joined') {
          const p = msg.player as PlayerState | undefined;
          if (!p || p.id === selfWsIdRef.current) return;
          setPeers((prev) => {
            if (prev.some((x) => x.id === p.id)) return prev;
            return [...prev, p];
          });
          pushToast(`${p.name} dropped into the street`, 'info');
        } else if (type === 'player:updated') {
          const upd = msg.player as Partial<PlayerState> & { id: string };
          if (!upd?.id || upd.id === selfWsIdRef.current) return;
          setPeers((prev) =>
            prev.map((p) => (p.id === upd.id ? { ...p, ...upd } : p))
          );
        } else if (type === 'player:left') {
          const pid = String(msg.playerId || '');
          setPeers((prev) => prev.filter((p) => p.id !== pid));
        } else if (type === 'vehicle:entered') {
          const pid = String(msg.playerId || '');
          const vid = String(msg.vehicleId || '');
          const vtype = msg.vehicleType as VehicleKind;
          const vcolor = String(msg.vehicleColor || '#f97316');
          const vlabel = String(msg.vehicleLabel || getVehicleLabel(vtype));
          if (vid) {
            setVehicles((prev) => prev.filter((v) => v.id !== vid));
          }
          if (pid === selfWsIdRef.current) {
            physRef.current.vehicleType = vtype;
            physRef.current.vehicleColor = vcolor;
            setActiveVehicleColor(vcolor);
            setIsRiding(true);
            setIsRidingBike(isBikeKind(vtype));
            sfx.playVehicleEnter();
            pushToast(`Riding ${vlabel}`, 'info');
          } else {
            setPeers((prev) =>
              prev.map((p) => (p.id === pid ? { ...p, vehicleType: vtype, action: 'drive' } : p))
            );
          }
        } else if (type === 'vehicle:exited') {
          const pid = String(msg.playerId || '');
          const parked = msg.vehicle as VehicleItem | undefined;
          if (parked) {
            setVehicles((prev) => [...prev, parked]);
          }
          if (pid === selfWsIdRef.current) {
            physRef.current.vehicleType = null;
            physRef.current.wheelieInput = false;
            setIsRiding(false);
            setIsRidingBike(false);
            setIsWheelie(false);
            sfx.playVehicleExit();
          } else {
            setPeers((prev) =>
              prev.map((p) => (p.id === pid ? { ...p, vehicleType: null, action: 'idle' } : p))
            );
          }
        } else if (type === 'beacon:captured') {
          const bid = String(msg.beaconId || '');
          const pid = String(msg.playerId || '');
          const pname = String(msg.playerName || 'Player');
          const pts = Number(msg.points || 100);
          const rep = msg.replacement as BeaconItem | undefined;
          setBeacons((prev) => {
            const filtered = prev.filter((b) => b.id !== bid);
            return rep ? [...filtered, rep] : filtered;
          });
          if (pid === selfWsIdRef.current) {
            setScore(Number(msg.newScore || 0));
            sfx.playCollect();
            pushToast(`+${pts} Supply Drop captured`, 'score');
          } else {
            setPeers((prev) =>
              prev.map((p) => (p.id === pid ? { ...p, score: Number(msg.newScore || p.score) } : p))
            );
            pushToast(`${pname} captured +${pts}`, 'info');
          }
        } else if (type === 'player:tagged') {
          const attackerId = String(msg.attackerId || '');
          const targetId = String(msg.targetId || '');
          const eliminated = Boolean(msg.eliminated);
          if (attackerId === selfWsIdRef.current) {
            setScore(Number(msg.attackerScore || 0));
            setTags(Number(msg.attackerTags || 0));
            sfx.playTag();
            pushToast(
              eliminated ? `Eliminated ${String(msg.targetName)} (+150)` : `Tagged ${String(msg.targetName)} (+75)`,
              'score'
            );
          } else if (targetId === selfWsIdRef.current) {
            const newHp = Number(msg.targetHp ?? 100);
            setHp(newHp);
            if (eliminated) {
              const tLat = Number(msg.targetLat ?? dropCenterRef.current.lat);
              const tLng = Number(msg.targetLng ?? dropCenterRef.current.lng);
              physRef.current.lat = tLat;
              physRef.current.lng = tLng;
              physRef.current.vehicleType = null;
              physRef.current.wheelieInput = false;
              setIsRiding(false);
              setIsRidingBike(false);
              setIsWheelie(false);
              livePoseRef.current.lat = tLat;
              livePoseRef.current.lng = tLng;
              setPlayerLat(tLat);
              setPlayerLng(tLng);
              pushToast(`Tagged out by ${String(msg.attackerName)} — Respawned`, 'alert');
            }
          }
        } else if (type === 'room:dropped') {
          const dc = msg.dropCenter as DropCenter | undefined;
          physRef.current.vehicleType = null;
          physRef.current.wheelieInput = false;
          setIsRiding(false);
          setIsRidingBike(false);
          setIsWheelie(false);
          if (dc) {
            setDropCenter(dc);
            setAiWorldActive(false);
            setAiBlueprint(null);
            setAiWorldError(null);
            physRef.current.lat = dc.lat;
            physRef.current.lng = dc.lng;
            livePoseRef.current.lat = dc.lat;
            livePoseRef.current.lng = dc.lng;
            setPlayerLat(dc.lat);
            setPlayerLng(dc.lng);
            setStuntRamps(createStuntRamps(dc.lat, dc.lng));
            setDropToken((t) => t + 1);
            sfx.playDrop();
            pushToast(`${String(msg.droppedBy || 'Squad')} dropped at ${dc.label}`, 'info');
          }
          if (Array.isArray(msg.beacons)) {
            setBeacons(msg.beacons as BeaconItem[]);
          }
          if (Array.isArray(msg.vehicles)) {
            setVehicles(msg.vehicles as VehicleItem[]);
          }
          if (Array.isArray(msg.players)) {
            setPeers((msg.players as PlayerState[]).filter((p) => p.id !== selfWsIdRef.current));
          }
        }
      };

      ws.onclose = () => {
        setWsConnected(false);
        if (!closedByUser && gameModeRef.current === 'online') {
          reconnectTimer = window.setTimeout(connect, 2000);
        }
      };
    };

    connect();

    return () => {
      closedByUser = true;
      window.clearTimeout(reconnectTimer);
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [gameMode, roomCode, playerName, selectedSkin.color, pushToast]);

  // Action handlers
  const handleJump = useCallback(() => {
    const p = physRef.current;
    const baseImpulse = p.vehicleType ? 7.2 : 8.6;
    const jumpImpulse = p.superJump ? baseImpulse * 1.95 : baseImpulse;
    if (p.altitude <= 0.12 || p.coyoteTimer > 0 || p.wasOnRamp) {
      p.vy = jumpImpulse;
      p.altitude = Math.max(0.12, p.altitude + 0.08);
      p.coyoteTimer = 0;
      p.jumpBufferTimer = 0;
      sfx.playJump();
    } else {
      p.jumpBufferTimer = 0.14;
    }
  }, []);

  const handleToggleRun = useCallback(() => {
    setIsRunning((prev) => {
      const next = !prev;
      physRef.current.isRunning = next;
      return next;
    });
  }, []);

  const handleWheelieChange = useCallback((active: boolean) => {
    physRef.current.wheelieInput = active;
    setIsWheelie(active);
  }, []);

  const handleHorn = useCallback(() => {
    sfx.playHorn(isBikeKind(physRef.current.vehicleType));
  }, []);

  const handleDash = useCallback(() => {
    const p = physRef.current;
    if (p.dashCooldown > 0 || (!p.infNitro && p.stamina < 15)) return;
    p.dashTimer = p.vehicleType ? 0.72 : 0.28;
    p.dashCooldown = p.infNitro ? 0.6 : 1.8;
    if (!p.infNitro) {
      p.stamina = Math.max(0, p.stamina - 18);
    }
    const boostSpeed =
      p.vehicleType === 'f1'
        ? 58
        : p.vehicleType === 'hayabusa'
          ? 44
          : p.vehicleType === 'duke'
            ? 38
            : p.vehicleType
              ? 35
              : 18.5;
    const rad = (p.heading * Math.PI) / 180;
    p.vz = Math.cos(rad) * boostSpeed;
    p.vx = Math.sin(rad) * boostSpeed;
    p.cameraShake = Math.max(p.cameraShake, p.vehicleType ? 0.38 : 0.25);
    sfx.playDash();
  }, []);

  const handleToggleVehicle = useCallback(() => {
    const p = physRef.current;
    if (p.vehicleType) {
      const kind = p.vehicleType;
      const color = p.vehicleColor;
      const label = getVehicleLabel(kind);

      if (gameModeRef.current === 'online' && wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: 'vehicle:exit', color }));
      } else {
        const parked: VehicleItem = {
          id: `off_veh_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          kind,
          lat: p.lat,
          lng: p.lng,
          heading: p.heading,
          color,
          label,
        };
        setVehicles((prev) => [...prev.slice(-7), parked]);
        p.vehicleType = null;
        p.steerInput = 0;
        p.wheelieInput = false;
        setIsRiding(false);
        setIsRidingBike(false);
        setIsWheelie(false);
        sfx.playVehicleExit();
        pushToast(`Exited ${label}`, 'info');
      }

      const leftRad = ((p.heading - 90) * Math.PI) / 180;
      const stepOut = moveLatLngByMeters(p.lat, p.lng, Math.cos(leftRad) * 1.7, Math.sin(leftRad) * 1.7);
      p.lat = stepOut.lat;
      p.lng = stepOut.lng;
      p.vx *= 0.25;
      p.vz *= 0.25;
      return;
    }

    let nearest: VehicleItem | null = null;
    let nearestDist = 10.5;
    for (const v of vehiclesRef.current) {
      const d = haversineMeters(p.lat, p.lng, v.lat, v.lng);
      if (d < nearestDist) {
        nearestDist = d;
        nearest = v;
      }
    }

    if (nearest) {
      if (gameModeRef.current === 'online' && wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(
          JSON.stringify({
            type: 'vehicle:enter',
            vehicleId: nearest.id,
            kind: nearest.kind,
            color: nearest.color,
          })
        );
      } else {
        setVehicles((prev) => prev.filter((v) => v.id !== nearest!.id));
        p.lat = nearest.lat;
        p.lng = nearest.lng;
        p.heading = nearest.heading;
        p.vehicleType = nearest.kind;
        p.vehicleColor = nearest.color;
        p.altitude = 0;
        p.vy = 0;
        setActiveVehicleColor(nearest.color);
        setIsRiding(true);
        setIsRidingBike(isBikeKind(nearest.kind));
        sfx.playVehicleEnter();
        pushToast(`Riding ${nearest.label}`, 'info');
      }
      return;
    }

    // No parked vehicle nearby -> summon Duke 390 Stunt Bike right beneath you!
    if (gameModeRef.current === 'online' && wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({ type: 'vehicle:enter', vehicleId: '', kind: 'duke', color: '#f97316' })
      );
    } else {
      p.vehicleType = 'duke';
      p.vehicleColor = '#f97316';
      p.altitude = 0;
      p.vy = 0;
      setActiveVehicleColor('#f97316');
      setIsRiding(true);
      setIsRidingBike(true);
      sfx.playVehicleEnter();
      pushToast('Summoned Duke 390 Stunt Bike!', 'info');
    }
  }, [pushToast]);

  const handleActivateCheat = useCallback(
    (entry: CheatEntry) => {
      const p = physRef.current;
      if (entry.vehicleKind) {
        const kind = entry.vehicleKind;
        const color = entry.vehicleColor || '#f97316';
        if (gameModeRef.current === 'online' && wsRef.current?.readyState === WebSocket.OPEN) {
          wsRef.current.send(
            JSON.stringify({ type: 'vehicle:enter', vehicleId: '', kind, color })
          );
        } else {
          p.vehicleType = kind;
          p.vehicleColor = color;
          p.altitude = 0.25;
          p.vy = 0;
          setActiveVehicleColor(color);
          setIsRiding(true);
          setIsRidingBike(isBikeKind(kind));
          sfx.playVehicleEnter();
          pushToast(`Cheat ${entry.code}: Spawned ${entry.label}!`, 'score');
        }
        return;
      }

      if (entry.buff === 'ramps') {
        const rad = (p.heading * Math.PI) / 180;
        const pos1 = moveLatLngByMeters(p.lat, p.lng, Math.cos(rad) * 18, Math.sin(rad) * 18);
        const pos2 = moveLatLngByMeters(p.lat, p.lng, Math.cos(rad) * 44, Math.sin(rad) * 44);
        const spawned: StuntRamp[] = [
          { id: `rmp_c1_${Date.now()}`, lat: pos1.lat, lng: pos1.lng, heading: p.heading, width: 5.5, length: 13, height: 3.6 },
          { id: `rmp_c2_${Date.now()}`, lat: pos2.lat, lng: pos2.lng, heading: p.heading, width: 6.2, length: 16, height: 4.8 },
        ];
        setStuntRamps((prev) => [...prev.slice(-4), ...spawned]);
        pushToast('Cheat 7777: Mega Stunt Ramps spawned ahead!', 'score');
      } else if (entry.buff === 'superjump') {
        p.superJump = !p.superJump;
        pushToast(p.superJump ? 'Cheat 1215: Super Jump ON!' : 'Super Jump OFF', 'score');
      } else if (entry.buff === 'skyfall') {
        p.altitude = 24;
        p.vy = 0;
        sfx.playDrop();
        pushToast('Cheat 1120: Skyfall Stunt Drop!', 'score');
      } else if (entry.buff === 'nitro') {
        p.infNitro = !p.infNitro;
        p.stamina = 100;
        setHp(100);
        pushToast(p.infNitro ? 'Cheat 9129: Max HP & Infinite Nitro!' : 'Infinite Nitro OFF', 'score');
      }
    },
    [pushToast]
  );

  const handleInteractAction = useCallback(() => {
    const p = physRef.current;
    const nearBeacon = beaconsRef.current.find(
      (b) => haversineMeters(p.lat, p.lng, b.lat, b.lng) <= 24
    );
    if (nearBeacon) {
      if (gameModeRef.current === 'offline') {
        setBeacons((prev) => [
          ...prev.filter((b) => b.id !== nearBeacon.id),
          ...createOfflineBeacons(dropCenterRef.current.lat, dropCenterRef.current.lng, 1),
        ]);
        setScore((s) => s + nearBeacon.points);
        sfx.playCollect();
        pushToast(`+${nearBeacon.points} ${nearBeacon.label} collected`, 'score');
      }
      return;
    }

    const nearPeer = peersRef.current.find(
      (peer) => haversineMeters(p.lat, p.lng, peer.lat, peer.lng) <= 22
    );
    if (nearPeer) {
      if (gameModeRef.current === 'online' && wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: 'player:tag', targetId: nearPeer.id }));
      } else if (gameModeRef.current === 'offline') {
        sfx.playTag();
        setScore((s) => s + 125);
        setTags((t) => t + 1);
        const angle = Math.random() * Math.PI * 2;
        const respawn = moveLatLngByMeters(
          dropCenterRef.current.lat,
          dropCenterRef.current.lng,
          Math.cos(angle) * 55,
          Math.sin(angle) * 55
        );
        setPeers((prev) =>
          prev.map((bot) =>
            bot.id === nearPeer.id
              ? { ...bot, lat: respawn.lat, lng: respawn.lng, hp: 100 }
              : bot
          )
        );
        pushToast(`Tagged ${nearPeer.name} (+125)`, 'score');
      }
    }
  }, [pushToast]);

  const handleDropAtLocation = useCallback(
    (lat: number, lng: number, label: string) => {
      physRef.current.vehicleType = null;
      physRef.current.wheelieInput = false;
      setIsRiding(false);
      setIsRidingBike(false);
      setIsWheelie(false);
      setAiWorldActive(false);
      setAiBlueprint(null);
      setAiWorldError(null);
      if (gameModeRef.current === 'online' && wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: 'room:drop', lat, lng, label }));
        return;
      }
      setDropCenter({ lat, lng, label });
      physRef.current.lat = lat;
      physRef.current.lng = lng;
      physRef.current.altitude = 2.4;
      physRef.current.vy = 0;
      physRef.current.vx = 0;
      physRef.current.vz = 0;
      livePoseRef.current.lat = lat;
      livePoseRef.current.lng = lng;
      livePoseRef.current.altitude = 2.4;
      setPlayerLat(lat);
      setPlayerLng(lng);
      setDropToken((t) => t + 1);
      setPeers(createOfflineBots(lat, lng));
      setBeacons(createOfflineBeacons(lat, lng));
      setVehicles(createOfflineVehicles(lat, lng));
      setStuntRamps(createStuntRamps(lat, lng));
      sfx.playDrop();
      pushToast(`Dropped at ${label}`, 'info');
    },
    [pushToast]
  );

  // Keyboard bindings (WASD / Arrows / Space / Shift / C / E / F / R / H / P / M / V)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;

      const code = e.code;
      keysRef.current[code] = true;

      if (code === 'Space') {
        e.preventDefault();
        handleJump();
      } else if (code === 'ShiftLeft' || code === 'ShiftRight') {
        physRef.current.isRunning = true;
        setIsRunning(true);
      } else if (code === 'KeyR') {
        physRef.current.wheelieInput = true;
        setIsWheelie(true);
      } else if (code === 'KeyH') {
        handleHorn();
      } else if (code === 'KeyP') {
        setShowPhone((v) => !v);
      } else if (code === 'KeyC') {
        handleDash();
      } else if (code === 'KeyE') {
        handleInteractAction();
      } else if (code === 'KeyF') {
        handleToggleVehicle();
      } else if (code === 'KeyM') {
        setIsMapExpanded((v) => !v);
      } else if (code === 'KeyV') {
        setWorldMode((v) => (v === 'streetview' ? '3d' : 'streetview'));
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      keysRef.current[e.code] = false;
      if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
        physRef.current.isRunning = false;
        setIsRunning(false);
      } else if (e.code === 'KeyR') {
        physRef.current.wheelieInput = false;
        setIsWheelie(false);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [handleJump, handleDash, handleInteractAction, handleToggleVehicle, handleHorn]);

  // Main 60fps Human + Vehicle Physics + Offline Bot AI + Online State Broadcast Loop
  useEffect(() => {
    let rafId = 0;
    let lastTime = performance.now();
    let uiSyncAccum = 0;
    let wsSyncAccum = 0;
    let botAccum = 0;

    const step = (now: number) => {
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      const p = physRef.current;
      const keys = keysRef.current;

      if (keys['KeyQ']) {
        p.camHeading = normalizeAngle(p.camHeading - 110 * dt);
      }

      p.cameraShake = Math.max(0, p.cameraShake - dt * 2.6);
      p.impactIntensity = Math.max(0, p.impactIntensity - dt * 2.5);

      let inputX = joystickRef.current.vx;
      let inputY = joystickRef.current.vy;

      if (keys['KeyW'] || keys['ArrowUp']) inputY += 1;
      if (keys['KeyS'] || keys['ArrowDown']) inputY -= 1;
      if (keys['KeyD'] || keys['ArrowRight']) inputX += 1;
      if (keys['KeyA'] || keys['ArrowLeft']) inputX -= 1;

      const inputMag = Math.min(1, Math.hypot(inputX, inputY));
      const grounded = p.altitude <= 0.05;

      let targetVx = 0;
      let targetVz = 0;
      let turnRate = 0;
      let signedForwardSpeed = 0;
      let isBrakingNow = false;

      if (p.vehicleType) {
        // Indian Bike / Auto / SUV / F1 Driving Physics (Left/Right Steer + Accelerate/Brake/Reverse)
        const dCtrl = driveControlsRef.current;
        const steerLeft =
          dCtrl.left || Boolean(keys['KeyA'] || keys['ArrowLeft']) || joystickRef.current.vx < -0.25;
        const steerRight =
          dCtrl.right || Boolean(keys['KeyD'] || keys['ArrowRight']) || joystickRef.current.vx > 0.25;
        const throttleAccel =
          dCtrl.accel || Boolean(keys['KeyW'] || keys['ArrowUp']) || joystickRef.current.vy > 0.25;
        const throttleBrake =
          dCtrl.brake || Boolean(keys['KeyS'] || keys['ArrowDown']) || joystickRef.current.vy < -0.25;

        const steerDir = (steerRight ? 1 : 0) - (steerLeft ? 1 : 0);

        const prevRad = (p.heading * Math.PI) / 180;
        const prevFwdX = Math.sin(prevRad);
        const prevFwdZ = Math.cos(prevRad);
        const forwardSpeed = p.vx * prevFwdX + p.vz * prevFwdZ;

        const maxTurnDegPerSec =
          p.vehicleType === 'auto'
            ? 185
            : p.vehicleType === 'duke' || p.vehicleType === 'moto'
              ? 168
              : p.vehicleType === 'f1'
                ? 162
                : p.vehicleType === 'bullet'
                  ? 145
                  : p.vehicleType === 'hayabusa'
                    ? 142
                    : p.vehicleType === 'thar'
                      ? 135
                      : 135;

        if (steerDir !== 0) {
          const steerAuthority = Math.min(1, 0.38 + Math.abs(forwardSpeed) / 5.5);
          const reverseSign = forwardSpeed < -0.45 ? -1 : 1;
          const stepTurn = steerDir * reverseSign * maxTurnDegPerSec * steerAuthority * dt;
          turnRate = stepTurn / Math.max(0.001, dt);
          p.heading = normalizeAngle(p.heading + stepTurn);
          p.steerInput += (steerDir - p.steerInput) * Math.min(1, dt * 13);
        } else {
          p.steerInput += (0 - p.steerInput) * Math.min(1, dt * 12);
        }

        // Chase camera follow assist while driving
        if (throttleAccel || throttleBrake || steerDir !== 0 || Math.abs(forwardSpeed) > 1.5) {
          const camFollowDiff = shortestAngleDiff(p.camHeading, p.heading);
          const camFollowRate = steerDir !== 0 ? 2.4 : 1.75;
          p.camHeading = normalizeAngle(p.camHeading + camFollowDiff * Math.min(1, dt * camFollowRate));
        }

        const baseTopSpeed =
          p.vehicleType === 'f1'
            ? 46.0
            : p.vehicleType === 'hayabusa'
              ? 35.5
              : p.vehicleType === 'car'
                ? 30.0
                : p.vehicleType === 'duke'
                  ? 28.5
                  : p.vehicleType === 'thar'
                    ? 25.5
                    : p.vehicleType === 'bullet'
                      ? 23.5
                      : p.vehicleType === 'auto'
                        ? 19.5
                        : 25.0;

        const wantTurbo = (p.isRunning || p.dashTimer > 0) && (p.infNitro || p.stamina > 2);
        if (throttleAccel && p.isRunning && !p.infNitro) {
          p.stamina = Math.max(0, p.stamina - 8 * dt);
        } else {
          p.stamina = Math.min(100, p.stamina + 18 * dt);
        }

        const nitroTop = p.vehicleType === 'f1' ? 58 : p.vehicleType === 'hayabusa' ? 44 : 36;
        const hRad = (p.heading * Math.PI) / 180;
        const fwdX = Math.sin(hRad);
        const fwdZ = Math.cos(hRad);
        const reverseTopSpeed = isBikeKind(p.vehicleType) ? -5.8 : -9.0;

        let accelBlendRate = 1.45;
        if (throttleBrake) {
          if (forwardSpeed > 0.8) {
            // Active braking from forward motion
            isBrakingNow = true;
            targetVx = 0;
            targetVz = 0;
            accelBlendRate = p.vehicleType === 'f1' ? 12.5 : 9.4;
          } else {
            // Reverse gear
            targetVx = fwdX * reverseTopSpeed;
            targetVz = fwdZ * reverseTopSpeed;
            accelBlendRate = 4.6;
          }
        } else if (p.dashTimer > 0) {
          targetVx = fwdX * nitroTop;
          targetVz = fwdZ * nitroTop;
          accelBlendRate = 9.0;
        } else if (throttleAccel) {
          const topSpeed = wantTurbo ? baseTopSpeed * 1.18 : baseTopSpeed;
          targetVx = fwdX * topSpeed;
          targetVz = fwdZ * topSpeed;
          accelBlendRate = p.vehicleType === 'f1' ? 6.8 : 4.9;
        } else {
          // Coasting with gentle rolling drag while preserving forward heading momentum
          targetVx = fwdX * forwardSpeed * 0.92;
          targetVz = fwdZ * forwardSpeed * 0.92;
          accelBlendRate = 1.65;
        }

        p.action = 'drive';

        // Bike Wheelie Physics!
        const canWheelie = isBikeKind(p.vehicleType) && p.wheelieInput && forwardSpeed > 3.2;
        const targetWheelie = canWheelie ? 0.54 : 0;
        p.wheelieAngle += (targetWheelie - p.wheelieAngle) * Math.min(1, dt * 9);
        if (canWheelie && p.altitude <= 0.15) {
          p.wheelieStuntTimer += dt;
          if (p.wheelieStuntTimer >= 1.6) {
            p.wheelieStuntTimer = 0;
            setScore((s) => s + 50);
            sfx.playCollect();
            pushToast('+50 Wheelie Stunt!', 'score');
          }
        } else {
          p.wheelieStuntTimer = 0;
        }

        if (throttleBrake) {
          p.dashTimer = 0;
        } else if (p.dashTimer > 0) {
          p.dashTimer = Math.max(0, p.dashTimer - dt);
        }

        if (grounded) {
          const blend = 1 - Math.exp(-accelBlendRate * dt);
          p.vx += (targetVx - p.vx) * blend;
          p.vz += (targetVz - p.vz) * blend;
        } else {
          const airDrag = Math.exp(-0.35 * dt);
          p.vx *= airDrag;
          p.vz *= airDrag;
        }
        signedForwardSpeed = p.vx * fwdX + p.vz * fwdZ;
      } else {
        // Human on-foot locomotion physics
        p.steerInput = 0;
        p.wheelieAngle += (0 - p.wheelieAngle) * Math.min(1, dt * 12);
        if (inputMag > 0.08) {
          const nx = inputX / Math.max(1, Math.hypot(inputX, inputY));
          const ny = inputY / Math.max(1, Math.hypot(inputX, inputY));

          const camRad = (p.camHeading * Math.PI) / 180;
          const northDir = ny * Math.cos(camRad) - nx * Math.sin(camRad);
          const eastDir = ny * Math.sin(camRad) + nx * Math.cos(camRad);

          const moveHeading = normalizeAngle((Math.atan2(eastDir, northDir) * 180) / Math.PI);
          const diff = shortestAngleDiff(p.heading, moveHeading);
          const stepTurn = diff * Math.min(1, dt * 13);
          turnRate = stepTurn / Math.max(0.001, dt);
          p.heading = normalizeAngle(p.heading + stepTurn);

          const wantSprint = (p.isRunning || inputMag > 0.92) && p.stamina > 2;
          if (p.dashTimer > 0) {
            p.action = 'dash';
          } else if (wantSprint) {
            p.action = 'run';
            p.stamina = Math.max(0, p.stamina - 16 * dt);
            if (p.stamina <= 1 && p.isRunning) {
              p.isRunning = false;
              setIsRunning(false);
            }
          } else {
            p.action = 'walk';
            p.stamina = Math.min(100, p.stamina + 14 * dt);
          }

          const maxSpeed = p.dashTimer > 0 ? 18.5 : p.action === 'run' ? 11.4 : 5.8 * inputMag;
          targetVx = eastDir * maxSpeed;
          targetVz = northDir * maxSpeed;
        } else {
          p.action = p.dashTimer > 0 ? 'dash' : 'idle';
          p.stamina = Math.min(100, p.stamina + 22 * dt);
        }

        if (p.dashTimer > 0) {
          p.dashTimer = Math.max(0, p.dashTimer - dt);
        } else if (grounded) {
          const rate = inputMag > 0.08 ? 42 : 14;
          const blend = 1 - Math.exp(-rate * dt);
          p.vx += (targetVx - p.vx) * blend;
          p.vz += (targetVz - p.vz) * blend;
        } else {
          if (inputMag > 0.08) {
            const airBlend = 1 - Math.exp(-3.4 * dt);
            p.vx += (targetVx - p.vx) * airBlend;
            p.vz += (targetVz - p.vz) * airBlend;
          } else {
            const airDrag = Math.exp(-0.75 * dt);
            p.vx *= airDrag;
            p.vz *= airDrag;
          }
        }
      }

      p.turnRate = turnRate;

      if (p.dashCooldown > 0) {
        p.dashCooldown = Math.max(0, p.dashCooldown - dt);
      }

      const speed = Math.hypot(p.vx, p.vz);
      if (speed > 0.04) {
        const nextPos = moveLatLngByMeters(p.lat, p.lng, p.vz * dt, p.vx * dt);
        p.lat = nextPos.lat;
        p.lng = nextPos.lng;
      } else {
        p.vx = 0;
        p.vz = 0;
      }

      if (!p.vehicleType && grounded && speed > 0.8) {
        p.stepTimer += dt * Math.min(3.1, 0.9 + speed * 0.16);
        if (p.stepTimer >= 1) {
          p.stepTimer = 0;
          sfx.playStep();
        }
      }

      // Check 3D Stunt Ramp Surface Elevation & Launch Lip!
      let surfaceFloorY = 0;
      let onRampNow = false;
      let activeRampSlope = 0.25;
      for (const ramp of rampsRef.current) {
        const rel = latLngToLocalMeters(ramp.lat, ramp.lng, p.lat, p.lng);
        const hRad = (ramp.heading * Math.PI) / 180;
        const fwd = Math.sin(hRad) * rel.x - Math.cos(hRad) * rel.z;
        const side = Math.cos(hRad) * rel.x + Math.sin(hRad) * rel.z;
        if (Math.abs(side) <= ramp.width * 0.5 && Math.abs(fwd) <= ramp.length * 0.5) {
          const t = (fwd + ramp.length * 0.5) / ramp.length; // 0 at back entry, 1 at high launch lip
          const deckY = t * ramp.height;
          if (p.altitude <= deckY + 0.65) {
            surfaceFloorY = Math.max(surfaceFloorY, deckY);
            onRampNow = true;
            activeRampSlope = ramp.height / ramp.length;
          }
        }
      }

      if (onRampNow) {
        p.wasOnRamp = true;
        p.rampMaxY = Math.max(p.rampMaxY, surfaceFloorY);
        p.rampSlopeRatio = activeRampSlope;
      } else if (p.wasOnRamp) {
        if (p.rampMaxY > 0.7 && speed > 5.5) {
          const launchVy = Math.max(p.vy, speed * p.rampSlopeRatio * 1.42 + 3.4);
          p.vy = launchVy;
          p.altitude = Math.max(p.altitude, p.rampMaxY + 0.12);
          sfx.playRampLaunch();
          setScore((s) => s + 150);
          pushToast('+150 Mega Ramp Stunt!', 'score');
        }
        p.wasOnRamp = false;
        p.rampMaxY = 0;
      }

      const onSurface = p.altitude <= surfaceFloorY + 0.08;

      // Coyote time & buffered jump physics
      if (onSurface) {
        p.coyoteTimer = 0.12;
      } else {
        p.coyoteTimer = Math.max(0, p.coyoteTimer - dt);
      }
      if (p.jumpBufferTimer > 0) {
        p.jumpBufferTimer = Math.max(0, p.jumpBufferTimer - dt);
        if (onSurface) {
          const baseJ = p.vehicleType ? 7.2 : 8.6;
          p.vy = p.superJump ? baseJ * 1.95 : baseJ;
          p.altitude = surfaceFloorY + 0.1;
          p.jumpBufferTimer = 0;
          sfx.playJump();
        }
      }

      // Vertical Gravity & Surface Touchdown (ground or stunt ramp deck)
      const gravity = p.superJump ? 13.5 : 22.5;
      if (p.altitude > surfaceFloorY || p.vy !== 0) {
        p.altitude += p.vy * dt;
        p.vy -= gravity * dt;
        if (p.altitude <= surfaceFloorY) {
          const impactVy = Math.abs(p.vy);
          p.altitude = surfaceFloorY;
          p.vy = 0;
          if (!onRampNow && impactVy > 2.4) {
            const intensity = Math.min(1.2, impactVy / 10);
            p.impactIntensity = intensity;
            p.cameraShake = Math.max(p.cameraShake, intensity * 0.45);
            sfx.playLand(intensity);
          }
        } else if (!p.vehicleType && !onRampNow) {
          p.action = 'jump';
        }
      }

      // Physical Collisions with Human Bots / Online Players (including vehicle ramming!)
      const collisionRadius = p.vehicleType ? 1.85 : 1.3;
      for (const peer of peersRef.current) {
        if (Math.abs(p.altitude - peer.altitude) > 1.75) continue;
        const rel = latLngToLocalMeters(peer.lat, peer.lng, p.lat, p.lng);
        const dxEast = rel.x;
        const dzNorth = -rel.z;
        const dist = Math.hypot(dxEast, dzNorth);
        if (dist > 0.001 && dist < collisionRadius) {
          const nx = dxEast / dist;
          const nz = dzNorth / dist;
          const overlap = collisionRadius - dist;
          const sep = moveLatLngByMeters(p.lat, p.lng, nz * overlap, nx * overlap);
          p.lat = sep.lat;
          p.lng = sep.lng;

          const vn = p.vx * nx + p.vz * nz;
          if (vn < 0) {
            const impulse = -vn * (p.vehicleType ? 0.55 : 1.55);
            p.vx += nx * impulse;
            p.vz += nz * impulse;
          }

          if (now - p.lastBumpAt > 360) {
            p.lastBumpAt = now;
            p.cameraShake = Math.max(p.cameraShake, 0.38);
            sfx.playBump();

            const ramImpact = p.dashTimer > 0 || (p.vehicleType !== null && speed > 9.5);
            if (ramImpact) {
              if (gameModeRef.current === 'online' && wsRef.current?.readyState === WebSocket.OPEN) {
                wsRef.current.send(JSON.stringify({ type: 'player:tag', targetId: peer.id }));
              } else if (gameModeRef.current === 'offline') {
                sfx.playTag();
                setScore((s) => s + 125);
                setTags((t) => t + 1);
                const knock = moveLatLngByMeters(peer.lat, peer.lng, -nz * 10, -nx * 10);
                setPeers((prev) =>
                  prev.map((b) =>
                    b.id === peer.id ? { ...b, lat: knock.lat, lng: knock.lng, altitude: 1.2 } : b
                  )
                );
                pushToast(
                  p.vehicleType
                    ? `Vehicle rammed ${peer.name} (+125)`
                    : `Body-check tagged ${peer.name} (+125)`,
                  'score'
                );
              }
            }
          }
        }
      }

      // Offline beacon auto-pickup + Human AI Bots
      if (gameModeRef.current === 'offline') {
        const hitBeacon = beaconsRef.current.find(
          (b) => haversineMeters(p.lat, p.lng, b.lat, b.lng) <= 10
        );
        if (hitBeacon) {
          setBeacons((prev) => [
            ...prev.filter((b) => b.id !== hitBeacon.id),
            ...createOfflineBeacons(dropCenterRef.current.lat, dropCenterRef.current.lng, 1),
          ]);
          setScore((s) => s + hitBeacon.points);
          sfx.playCollect();
          pushToast(`+${hitBeacon.points} ${hitBeacon.label}`, 'score');
        }

        botAccum += dt;
        if (botAccum >= 0.05) {
          const botDt = botAccum;
          botAccum = 0;
          setPeers((prevBots) =>
            prevBots.map((bot, idx) => {
              const target = beaconsRef.current[idx % Math.max(1, beaconsRef.current.length)];
              if (!target) return bot;
              const targetBearing = bearingDegrees(bot.lat, bot.lng, target.lat, target.lng);
              const dist = haversineMeters(bot.lat, bot.lng, target.lat, target.lng);
              const diff = shortestAngleDiff(bot.heading, targetBearing);
              const nextHeading = normalizeAngle(bot.heading + diff * 0.2);
              const speedBot = bot.vehicleType ? 12.5 : dist > 35 ? 6.4 : 4.4;
              const rad = (nextHeading * Math.PI) / 180;
              let nextPos = moveLatLngByMeters(
                bot.lat,
                bot.lng,
                Math.cos(rad) * speedBot * botDt,
                Math.sin(rad) * speedBot * botDt
              );

              for (let j = 0; j < prevBots.length; j++) {
                if (j === idx) continue;
                const other = prevBots[j];
                const rel = latLngToLocalMeters(other.lat, other.lng, nextPos.lat, nextPos.lng);
                const d = Math.hypot(rel.x, -rel.z);
                if (d > 0.001 && d < 1.35) {
                  const push = (1.35 - d) * 0.5;
                  nextPos = moveLatLngByMeters(
                    nextPos.lat,
                    nextPos.lng,
                    (-rel.z / d) * push,
                    (rel.x / d) * push
                  );
                }
              }

              const jumpPhase = (now * 0.0016 + idx * 1.9) % 7;
              const botAlt =
                !bot.vehicleType && jumpPhase < 0.55
                  ? Math.sin((jumpPhase / 0.55) * Math.PI) * 1.15
                  : 0;
              return {
                ...bot,
                lat: nextPos.lat,
                lng: nextPos.lng,
                heading: nextHeading,
                altitude: botAlt,
                action: bot.vehicleType
                  ? 'drive'
                  : botAlt > 0.1
                    ? 'jump'
                    : speedBot > 5.5
                      ? 'run'
                      : 'walk',
              };
            })
          );
        }
      }

      // Update 60fps shared pose ref directly
      const pose = livePoseRef.current;
      pose.lat = p.lat;
      pose.lng = p.lng;
      pose.heading = p.heading;
      pose.altitude = p.altitude;
      pose.vx = p.vx;
      pose.vz = p.vz;
      pose.vy = p.vy;
      pose.speed = speed;
      pose.signedSpeed = p.vehicleType ? signedForwardSpeed : speed;
      pose.isBraking = isBrakingNow;
      pose.turnRate = p.turnRate;
      pose.steerInput = p.steerInput;
      pose.wheelieAngle = p.wheelieAngle;
      pose.nitroActive = p.vehicleType !== null && (p.dashTimer > 0 || (p.isRunning && speed > 14));
      pose.impactIntensity = p.impactIntensity;
      pose.cameraShake = p.cameraShake;
      pose.action = p.action;
      pose.vehicleType = p.vehicleType;
      pose.camHeading = p.camHeading;
      pose.camPitch = p.camPitch;
      pose.camZoom = p.camZoom;
      pose.isMoving = speed > 0.35 || p.dashTimer > 0;

      // Sync React HUD state at ~12fps
      uiSyncAccum += dt;
      if (uiSyncAccum >= 0.085) {
        uiSyncAccum = 0;
        setPlayerLat(p.lat);
        setPlayerLng(p.lng);
        setCameraHeading(p.camHeading);
        setStamina(p.stamina);
        setSpeedKmh(Math.round(speed * 3.6));
        setDashCooldownRatio(p.dashCooldown / 2.0);
      }

      // Sync Online Multiplayer over WebSocket at ~15fps
      if (gameModeRef.current === 'online' && wsRef.current?.readyState === WebSocket.OPEN) {
        wsSyncAccum += dt;
        if (wsSyncAccum >= 0.066) {
          wsSyncAccum = 0;
          wsRef.current.send(
            JSON.stringify({
              type: 'player:move',
              lat: p.lat,
              lng: p.lng,
              heading: p.heading,
              altitude: p.altitude,
              action: p.action,
              vehicleType: p.vehicleType,
            })
          );
        }
      }

      rafId = requestAnimationFrame(step);
    };

    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [pushToast]);

  const nearbyInteractLabel = useMemo(() => {
    const nearBeacon = beacons.find(
      (b) => haversineMeters(playerLat, playerLng, b.lat, b.lng) <= 24
    );
    if (nearBeacon) return 'LOOT (E)';
    const nearPeer = peers.find(
      (p) => haversineMeters(playerLat, playerLng, p.lat, p.lng) <= 22
    );
    if (nearPeer) return 'TAG (E)';
    return null;
  }, [beacons, peers, playerLat, playerLng]);

  const nearbyVehicleLabel = useMemo(() => {
    if (isRiding) return null;
    const nearVeh = vehicles.find(
      (v) => haversineMeters(playerLat, playerLng, v.lat, v.lng) <= 10.5
    );
    return nearVeh ? nearVeh.label : null;
  }, [isRiding, vehicles, playerLat, playerLng]);

  const handleCameraRotate = useCallback((dHeading: number, dPitch: number) => {
    physRef.current.camHeading = normalizeAngle(physRef.current.camHeading + dHeading);
    physRef.current.camPitch = Math.max(-26, Math.min(10, physRef.current.camPitch + dPitch));
    livePoseRef.current.camHeading = physRef.current.camHeading;
    livePoseRef.current.camPitch = physRef.current.camPitch;
  }, []);

  const handleJoystickMove = useCallback((vx: number, vy: number) => {
    joystickRef.current.vx = vx;
    joystickRef.current.vy = vy;
  }, []);

  const handleDriveControlChange = useCallback((control: DriveControlKey, active: boolean) => {
    driveControlsRef.current[control] = active;
  }, []);

  const handleStreetSnap = useCallback(
    (lat: number, lng: number, description?: string) => {
      physRef.current.lat = lat;
      physRef.current.lng = lng;
      livePoseRef.current.lat = lat;
      livePoseRef.current.lng = lng;
      setPlayerLat(lat);
      setPlayerLng(lng);
      setVehicles(createOfflineVehicles(lat, lng));
      setStuntRamps(createStuntRamps(lat, lng));
      if (description) {
        setDropCenter((prev) => ({ ...prev, label: description.split(',')[0] || prev.label }));
      }
    },
    []
  );

  const generateAiWorld = useCallback(
    async (lat: number, lng: number, label: string) => {
      const seq = ++aiGenSeqRef.current;
      setIsGeneratingAi(true);
      setAiWorldError(null);
      try {
        let bp: AiWorldBlueprint | null = null;
        try {
          const res = await fetch('/api/ai-world', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ lat, lng, label }),
            signal: AbortSignal.timeout(16000),
          });
          const ctype = res.headers.get('content-type') || '';
          if (res.ok && ctype.includes('application/json')) {
            const data = (await res.json()) as { blueprint?: AiWorldBlueprint };
            if (data.blueprint) {
              bp = data.blueprint;
            }
          }
        } catch {
          // Static host (e.g. GitHub Pages) or backend offline — use browser-side OpenStreetMap builder below
        }

        if (!bp) {
          bp = await buildClientMapWorld(lat, lng, label);
        }
        if (seq !== aiGenSeqRef.current) return;
        setAiBlueprint(bp);
        setAiWorldActive(true);
        const currentSpeed = Math.hypot(physRef.current.vx, physRef.current.vz);
        if (
          currentSpeed < 0.8 &&
          typeof bp.suggestedHeading === 'number' &&
          Number.isFinite(bp.suggestedHeading) &&
          bp.mapRoads.length > 0
        ) {
          const roadHeading = normalizeAngle(bp.suggestedHeading);
          physRef.current.heading = roadHeading;
          physRef.current.camHeading = roadHeading;
          livePoseRef.current.heading = roadHeading;
          livePoseRef.current.camHeading = roadHeading;
          setCameraHeading(roadHeading);
        }
        pushToast(
          `Maps Street View: ${bp.primaryRoadName || bp.locationSummary}`,
          'score'
        );
      } catch (err: unknown) {
        if (seq !== aiGenSeqRef.current) return;
        const msg = err instanceof Error ? err.message : 'Unable to generate AI Street View.';
        setAiWorldError(msg);
        pushToast(msg, 'alert');
      } finally {
        if (seq === aiGenSeqRef.current) {
          setIsGeneratingAi(false);
        }
      }
    },
    [pushToast]
  );

  // When running statically (e.g. GitHub Pages) without a Google Maps key, auto-build OpenStreetMap 3D Street View
  const staticInitRef = useRef(false);
  useEffect(() => {
    if (!mapsConfigReady || mapsApiKey || staticInitRef.current) return;
    staticInitRef.current = true;
    void generateAiWorld(physRef.current.lat, physRef.current.lng, dropCenterRef.current.label);
  }, [mapsConfigReady, mapsApiKey, generateAiWorld]);

  // Continuously load the next Maps-analyzed street block when driving past 130m in Maps 3D Street View
  useEffect(() => {
    if (!aiWorldActive || !aiBlueprint || isGeneratingAi) return;
    const distFromOrigin = haversineMeters(
      playerLat,
      playerLng,
      aiBlueprint.originLat,
      aiBlueprint.originLng
    );
    if (distFromOrigin <= 130) return;
    const now = Date.now();
    if (now - lastAutoAnalyzeAtRef.current < 10000) return;
    lastAutoAnalyzeAtRef.current = now;
    void generateAiWorld(
      playerLat,
      playerLng,
      aiBlueprint.primaryRoadName || dropCenter.label
    );
  }, [
    aiWorldActive,
    aiBlueprint,
    isGeneratingAi,
    playerLat,
    playerLng,
    dropCenter.label,
    generateAiWorld,
  ]);

  // Listen for Tier 1/2 Google Maps Platform quota events and seamlessly switch to AI 3D World
  useEffect(() => {
    const handler = () => {
      setQuotaExceeded(true);
      setAiWorldActive((already) => {
        if (!already) {
          void generateAiWorld(
            physRef.current.lat,
            physRef.current.lng,
            dropCenterRef.current.label
          );
        }
        return already;
      });
    };
    window.addEventListener('gmp-quota-exceeded', handler);
    return () => window.removeEventListener('gmp-quota-exceeded', handler);
  }, [generateAiWorld]);

  const handleStreetUnavailable = useCallback(() => {
    pushToast('Street View unavailable here — generating AI Street View & 3D...', 'info');
    void generateAiWorld(
      physRef.current.lat,
      physRef.current.lng,
      dropCenterRef.current.label
    );
  }, [generateAiWorld, pushToast]);

  const handle3DUnavailable = useCallback(() => {
    pushToast('3D City tiles unavailable here — generating AI 3D World...', 'info');
    void generateAiWorld(
      physRef.current.lat,
      physRef.current.lng,
      dropCenterRef.current.label
    );
  }, [generateAiWorld, pushToast]);

  const handleToggleAiWorld = useCallback(() => {
    if (aiWorldActive) {
      if (!mapsApiKey) {
        void generateAiWorld(
          physRef.current.lat,
          physRef.current.lng,
          dropCenterRef.current.label
        );
        return;
      }
      setAiWorldActive(false);
      pushToast('Returned to real Google Maps view', 'info');
      return;
    }
    if (
      aiBlueprint &&
      haversineMeters(
        physRef.current.lat,
        physRef.current.lng,
        aiBlueprint.originLat,
        aiBlueprint.originLng
      ) < 120
    ) {
      setAiWorldActive(true);
      pushToast(`AI 3D World active: ${aiBlueprint.locationSummary}`, 'info');
      return;
    }
    void generateAiWorld(
      physRef.current.lat,
      physRef.current.lng,
      dropCenterRef.current.label
    );
  }, [aiBlueprint, aiWorldActive, generateAiWorld, mapsApiKey, pushToast]);

  return (
    <div className="relative w-screen h-screen overflow-hidden bg-slate-950 text-slate-100 select-none">
      {/* Mandatory GMP Quota Banner (Case A Demo Key) */}
      {quotaExceeded && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}

      {mapsApiKey ? (
        <APIProvider
          apiKey={mapsApiKey}
          version="alpha"
          libraries={['streetView']}
        >
          {/* FULL-SCREEN 3D WORLD VIEW (360 Street View, Photorealistic 3D City, OR Gemini AI 3D World) */}
          {!aiWorldActive && (
            <div className="absolute inset-0 z-0">
              {worldMode === 'streetview' ? (
                <StreetViewArena
                  livePoseRef={livePoseRef}
                  dropToken={dropToken}
                  dropLat={dropCenter.lat}
                  dropLng={dropCenter.lng}
                  onStreetSnap={handleStreetSnap}
                  onUnavailable={handleStreetUnavailable}
                />
              ) : (
                <Aerial3DArena
                  playerLat={playerLat}
                  playerLng={playerLng}
                  cameraHeading={cameraHeading}
                  peers={peers}
                  beacons={beacons}
                  onUnavailable={handle3DUnavailable}
                />
              )}
            </div>
          )}

          {/* 3D HUMAN CHARACTER + INDIAN BIKES / VEHICLES + STUNT RAMPS OVERLAY */}
          <WorldOverlay3D
            livePoseRef={livePoseRef}
            selfColor={selectedSkin.color}
            selfAccent={selectedSkin.accent}
            selfSkinTone={selectedSkin.skinTone}
            selfHairColor={selectedSkin.hairColor}
            selfHairStyle={selectedSkin.hairStyle}
            selfPantsColor={selectedSkin.pantsColor}
            activeVehicleColor={activeVehicleColor}
            worldMode={worldMode}
            peers={peers}
            beacons={beacons}
            vehicles={vehicles}
            stuntRamps={stuntRamps}
            aiWorldBlueprint={aiBlueprint}
            renderAiWorld={aiWorldActive && aiBlueprint !== null}
          />

          {/* TOP-LEFT CORNER FREE FIRE MINIMAP + EXPANDABLE SEARCH MAP */}
          <FreeFireMinimap
            playerLat={playerLat}
            playerLng={playerLng}
            playerHeading={livePoseRef.current.heading}
            cameraHeading={cameraHeading}
            dropCenter={dropCenter}
            peers={peers}
            beacons={beacons}
            vehicles={vehicles}
            worldMode={worldMode}
            gameMode={gameMode}
            isExpanded={isMapExpanded}
            onToggleExpand={() => setIsMapExpanded((v) => !v)}
            onToggleWorldMode={() =>
              setWorldMode((v) => (v === 'streetview' ? '3d' : 'streetview'))
            }
            onDropAtLocation={(lat, lng, label) => {
              handleDropAtLocation(lat, lng, label);
              if (!mapsApiKey) {
                void generateAiWorld(lat, lng, label);
              }
            }}
          />
        </APIProvider>
      ) : mapsConfigReady ? (
        <>
          <WorldOverlay3D
            livePoseRef={livePoseRef}
            selfColor={selectedSkin.color}
            selfAccent={selectedSkin.accent}
            selfSkinTone={selectedSkin.skinTone}
            selfHairColor={selectedSkin.hairColor}
            selfHairStyle={selectedSkin.hairStyle}
            selfPantsColor={selectedSkin.pantsColor}
            activeVehicleColor={activeVehicleColor}
            worldMode={worldMode}
            peers={peers}
            beacons={beacons}
            vehicles={vehicles}
            stuntRamps={stuntRamps}
            aiWorldBlueprint={aiBlueprint}
            renderAiWorld={true}
          />

          <FreeFireMinimap
            playerLat={playerLat}
            playerLng={playerLng}
            playerHeading={livePoseRef.current.heading}
            cameraHeading={cameraHeading}
            dropCenter={dropCenter}
            peers={peers}
            beacons={beacons}
            vehicles={vehicles}
            worldMode={worldMode}
            gameMode={gameMode}
            hasGoogleMaps={false}
            isExpanded={isMapExpanded}
            onToggleExpand={() => setIsMapExpanded((v) => !v)}
            onToggleWorldMode={() =>
              setWorldMode((v) => (v === 'streetview' ? '3d' : 'streetview'))
            }
            onDropAtLocation={(lat, lng, label) => {
              handleDropAtLocation(lat, lng, label);
              void generateAiWorld(lat, lng, label);
            }}
          />
        </>
      ) : (
        <div className="absolute inset-0 flex items-center justify-center bg-slate-950 text-slate-300 text-sm">
          Loading world map...
        </div>
      )}

      {/* TOP-RIGHT COMPACT MATCH SCOREBOARD & MENU HUD */}
      <div className="fixed top-3 right-3 z-30 flex items-center gap-2 pointer-events-auto">
        <div className="hidden sm:flex items-center gap-3 px-3.5 py-2 rounded-xl bg-slate-950/85 border border-white/15 text-xs">
          <div className="flex items-center gap-1.5">
            {gameMode === 'online' ? (
              <Wifi className={`w-3.5 h-3.5 ${wsConnected ? 'text-emerald-400' : 'text-amber-400'}`} />
            ) : (
              <WifiOff className="w-3.5 h-3.5 text-amber-400" />
            )}
            <span className="font-semibold text-white">
              {gameMode === 'online' ? `Online · ${roomCode}` : 'Offline Solo'}
            </span>
          </div>

          <span className="text-slate-600" aria-hidden="true">|</span>

          <div className="flex items-center gap-1.5">
            <Shield className="w-3.5 h-3.5 text-emerald-400" />
            <span className="font-mono-tabular font-semibold text-white">HP {hp}/100</span>
          </div>

          {isRiding && (
            <>
              <span className="text-slate-600" aria-hidden="true">|</span>
              <div className="flex items-center gap-1.5 text-sky-300">
                <Gauge className="w-3.5 h-3.5" />
                <span className="font-mono-tabular font-bold">{speedKmh} km/h</span>
              </div>
            </>
          )}

          <span className="text-slate-600" aria-hidden="true">|</span>

          <div className="flex items-center gap-1.5">
            <Trophy className="w-3.5 h-3.5 text-amber-400" />
            <span className="font-mono-tabular font-bold text-amber-300">{score}</span>
            <span className="text-slate-400 font-mono-tabular">({tags} tags)</span>
          </div>
        </div>

        {/* Zoom Street View quick controls */}
        {worldMode === 'streetview' && (
          <div className="hidden md:flex items-center rounded-xl bg-slate-950/85 border border-white/15 overflow-hidden">
            <button
              type="button"
              onClick={() => {
                physRef.current.camZoom = Math.max(0.5, physRef.current.camZoom - 0.35);
                livePoseRef.current.camZoom = physRef.current.camZoom;
              }}
              className="min-h-[40px] px-2.5 text-xs font-bold text-slate-200 hover:bg-slate-800"
              aria-label="Zoom out"
            >
              -
            </button>
            <button
              type="button"
              onClick={() => {
                physRef.current.camZoom = Math.min(2.4, physRef.current.camZoom + 0.35);
                livePoseRef.current.camZoom = physRef.current.camZoom;
              }}
              className="min-h-[40px] px-2.5 text-xs font-bold text-slate-200 hover:bg-slate-800 border-l border-white/10"
              aria-label="Zoom in"
            >
              +
            </button>
          </div>
        )}

        <button
          type="button"
          onClick={() => {
            sfx.muted = !isMuted;
            setIsMuted(!isMuted);
          }}
          aria-label={isMuted ? 'Unmute audio' : 'Mute audio'}
          className="min-h-[40px] min-w-[40px] rounded-xl bg-slate-950/85 hover:bg-slate-900 border border-white/15 text-slate-200 flex items-center justify-center"
        >
          {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
        </button>

        <button
          type="button"
          onClick={handleToggleAiWorld}
          disabled={isGeneratingAi}
          className={`min-h-[40px] px-3 py-1.5 rounded-xl border text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition-colors ${
            aiWorldActive
              ? 'bg-indigo-500 border-indigo-300 text-white'
              : 'bg-slate-950/85 hover:bg-slate-900 border-white/15 text-indigo-300'
          }`}
        >
          <Sparkles className="w-4 h-4" />
          <span>{isGeneratingAi ? 'Generating...' : aiWorldActive ? 'AI World' : 'AI Street/3D'}</span>
        </button>

        <button
          type="button"
          onClick={() => setShowLobby(true)}
          className="min-h-[40px] px-3 py-1.5 rounded-xl bg-slate-950/85 hover:bg-slate-900 border border-white/15 text-xs font-semibold text-white flex items-center gap-1.5 whitespace-nowrap"
        >
          <Menu className="w-4 h-4 text-amber-400" />
          <span>Mode</span>
        </button>
      </div>

      {/* TOP-CENTER COMPACT ACTIVITY FEED & AI WORLD STATUS */}
      <div className="fixed top-14 sm:top-3 left-1/2 -translate-x-1/2 z-30 flex flex-col items-center gap-1.5 pointer-events-none">
        {isGeneratingAi && (
          <div className="px-3.5 py-1.5 rounded-xl text-xs font-semibold border border-indigo-400/50 bg-indigo-950/95 text-indigo-100 shadow-lg flex items-center gap-2">
            <Sparkles className="w-3.5 h-3.5 text-indigo-300" />
            <span>Analyzing Maps roads & buildings for Street View...</span>
          </div>
        )}
        {aiWorldError && (
          <div className="pointer-events-auto px-3.5 py-2 rounded-xl text-xs font-medium border border-rose-400/50 bg-rose-950/95 text-rose-100 shadow-lg flex items-center gap-3">
            <span>{aiWorldError}</span>
            <button
              type="button"
              onClick={() =>
                void generateAiWorld(
                  physRef.current.lat,
                  physRef.current.lng,
                  dropCenterRef.current.label
                )
              }
              className="px-2 py-0.5 rounded-lg bg-rose-800 hover:bg-rose-700 text-white font-semibold shrink-0"
            >
              Retry
            </button>
          </div>
        )}
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold border shadow-lg ${
              t.tone === 'score'
                ? 'bg-emerald-950/90 border-emerald-400/50 text-emerald-200'
                : t.tone === 'alert'
                  ? 'bg-rose-950/90 border-rose-400/50 text-rose-200'
                  : 'bg-slate-950/85 border-white/15 text-slate-100'
            }`}
          >
            {t.text}
          </div>
        ))}
      </div>

      {/* MAPS-ANALYZED STREET VIEW INFO & GOOGLE MAPS PLACE LINKS */}
      {aiWorldActive && aiBlueprint && !showLobby && !isMapExpanded && (
        <div className="fixed top-16 right-3 z-20 w-[250px] sm:w-[295px] rounded-xl bg-slate-950/90 border border-white/15 p-2.5 text-xs text-slate-200 shadow-xl pointer-events-auto">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-sky-300">
                <MapPin className="w-3 h-3 shrink-0" />
                <span className="truncate">
                  {aiBlueprint.primaryRoadName || aiBlueprint.locationSummary}
                </span>
              </div>
              {aiBlueprint.streetAddress && (
                <p className="mt-0.5 text-[11px] text-slate-400 line-clamp-2 leading-snug">
                  {aiBlueprint.streetAddress}
                </p>
              )}
            </div>
          </div>

          <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] text-slate-300 font-mono-tabular border-t border-white/10 pt-1.5">
            <span>
              {aiBlueprint.mapRoads.length} roads · {aiBlueprint.mapBuildings.length} buildings
            </span>
            <span className="capitalize text-slate-400">{aiBlueprint.biome}</span>
          </div>

          {aiBlueprint.mapsPlaces && aiBlueprint.mapsPlaces.length > 0 && (
            <div className="mt-1.5 border-t border-white/10 pt-1.5">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 mb-1">
                Google Maps Places
              </div>
              <div className="flex flex-wrap gap-x-3 gap-y-1">
                {aiBlueprint.mapsPlaces.slice(0, 4).map((place) => (
                  <a
                    key={place.uri}
                    href={place.uri}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] text-sky-300 hover:text-sky-200 underline underline-offset-2"
                  >
                    <span className="truncate max-w-[115px]">{place.title}</span>
                    <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                  </a>
                ))}
              </div>
            </div>
          )}

          <div className="mt-2 flex items-center gap-1.5 border-t border-white/10 pt-2">
            <button
              type="button"
              disabled={isGeneratingAi}
              onClick={() =>
                void generateAiWorld(
                  physRef.current.lat,
                  physRef.current.lng,
                  aiBlueprint.primaryRoadName || dropCenterRef.current.label
                )
              }
              className="flex-1 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-[11px] font-semibold text-white flex items-center justify-center gap-1"
            >
              <RefreshCw className="w-3 h-3" />
              <span>Re-analyze</span>
            </button>
            {mapsApiKey && (
              <button
                type="button"
                onClick={() => setAiWorldActive(false)}
                className="flex-1 px-2.5 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-[11px] font-semibold text-white text-center"
              >
                Real Street View
              </button>
            )}
          </div>
        </div>
      )}

      {/* LANDSCAPE GAMEPLAY CONTROLS (JOYSTICK + PHONE / WHEELIE / RIDE / JUMP / NITRO) */}
      {!showLobby && !isMapExpanded && !showPhone && (
        <TouchControls
          onJoystickMove={handleJoystickMove}
          onDriveControlChange={handleDriveControlChange}
          onCameraRotate={handleCameraRotate}
          onJump={handleJump}
          onToggleRun={handleToggleRun}
          onDash={handleDash}
          onAction={handleInteractAction}
          onToggleVehicle={handleToggleVehicle}
          onOpenPhone={() => setShowPhone(true)}
          onWheelieChange={handleWheelieChange}
          onHorn={handleHorn}
          isRunning={isRunning}
          isRiding={isRiding}
          isRidingBike={isRidingBike}
          isWheelie={isWheelie}
          dashCooldownRatio={dashCooldownRatio}
          stamina={stamina}
          nearbyInteractLabel={nearbyInteractLabel}
          nearbyVehicleLabel={nearbyVehicleLabel}
        />
      )}

      {/* CHEAT PHONE DIALER MODAL */}
      <CheatPhoneModal
        isOpen={showPhone}
        onClose={() => setShowPhone(false)}
        onActivateCheat={handleActivateCheat}
      />

      {/* LANDSCAPE ORIENTATION RECOMMENDATION FOR PORTRAIT PHONES */}
      {!dismissPortraitHint && (
        <div className="fixed inset-x-4 bottom-24 z-40 sm:hidden portrait:flex hidden items-center justify-between gap-3 px-4 py-3 rounded-xl bg-slate-900/95 border border-amber-400/50 text-xs text-slate-100 shadow-xl">
          <div className="flex items-center gap-2.5">
            <RotateCw className="w-4 h-4 text-amber-400 shrink-0" />
            <span>Rotate device to landscape for full-width bike wheelie & Street View controls.</span>
          </div>
          <button
            type="button"
            onClick={() => setDismissPortraitHint(true)}
            className="px-2.5 py-1 rounded-lg bg-slate-800 text-slate-200 font-semibold shrink-0"
          >
            OK
          </button>
        </div>
      )}

      {/* LOBBY / MODE SWITCHER OVERLAY */}
      <LobbyModal
        isOpen={showLobby}
        gameMode={gameMode}
        playerName={playerName}
        roomCode={roomCode}
        selectedSkin={selectedSkin}
        wsConnected={wsConnected}
        authReady={authReady}
        firebaseUser={firebaseUser}
        cloudBestScore={Math.max(cloudBestScore, score)}
        isSyncingCloud={isSyncingCloud}
        leaderboard={leaderboard}
        onChangeGameMode={setGameMode}
        onChangeName={setPlayerName}
        onChangeRoomCode={setRoomCode}
        onSelectSkin={setSelectedSkin}
        onStartPlay={() => setShowLobby(false)}
        onOpenMapSearch={() => setIsMapExpanded(true)}
        onQuickDrop={handleDropAtLocation}
        onGoogleSignIn={() => void handleGoogleSignIn()}
        onSignOut={() => void handleFirebaseSignOut()}
        onSyncCloudNow={() => void syncCloudProfile(false)}
      />
    </div>
  );
}
