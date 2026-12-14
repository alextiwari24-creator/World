import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocketServer, WebSocket } from 'ws';
import crypto from 'crypto';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import {
  fetchGoogleMapsGrounding,
  fetchMapVectors,
  fetchReverseGeocode,
} from './server/mapsAnalyzer.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

type PlayerAction = 'idle' | 'walk' | 'run' | 'jump' | 'dash' | 'drive';
type VehicleKind = 'duke' | 'bullet' | 'hayabusa' | 'auto' | 'thar' | 'f1' | 'moto' | 'car' | 'buggy';

interface ServerPlayer {
  id: string;
  name: string;
  color: string;
  lat: number;
  lng: number;
  heading: number;
  altitude: number;
  action: PlayerAction;
  vehicleType: VehicleKind | null;
  score: number;
  hp: number;
  tags: number;
  lastHitAt: number;
}

interface ServerBeacon {
  id: string;
  lat: number;
  lng: number;
  kind: 'supply' | 'boost' | 'crown';
  points: number;
  label: string;
}

interface ServerVehicle {
  id: string;
  kind: VehicleKind;
  lat: number;
  lng: number;
  heading: number;
  color: string;
  label: string;
}

interface ServerRoom {
  id: string;
  hostId: string;
  dropCenter: { lat: number; lng: number; label: string };
  players: Record<string, ServerPlayer>;
  beacons: ServerBeacon[];
  vehicles: ServerVehicle[];
  sockets: Record<string, WebSocket>;
}

const rooms: Record<string, ServerRoom> = {};
const socketMeta = new WeakMap<WebSocket, { roomId: string; playerId: string }>();

interface AiWorldCacheEntry {
  blueprint: Record<string, unknown>;
  createdAt: number;
}
const aiWorldCache = new Map<string, AiWorldCacheEntry>();
const MAX_AI_WORLD_CACHE = 64;
let primaryModelCooldownUntil = 0;

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function sanitizeHex(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed;
  if (/^[0-9a-fA-F]{6}$/.test(trimmed)) return `#${trimmed}`;
  return fallback;
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function sanitizeText(raw: unknown, maxLen: number, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw.trim().replace(/[^\w\s\-.,]/g, '').slice(0, maxLen);
  return cleaned || fallback;
}

function isValidVehicleKind(val: unknown): val is VehicleKind {
  return (
    val === 'duke' ||
    val === 'bullet' ||
    val === 'hayabusa' ||
    val === 'auto' ||
    val === 'thar' ||
    val === 'f1' ||
    val === 'moto' ||
    val === 'car' ||
    val === 'buggy'
  );
}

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

function haversineMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function generateBeaconAround(lat: number, lng: number, index: number): ServerBeacon {
  const angle = (index * 67 + Math.random() * 55) * (Math.PI / 180);
  const distMeters = 28 + Math.random() * 95;
  const dLat = (Math.cos(angle) * distMeters) / 111320;
  const dLng = (Math.sin(angle) * distMeters) / (111320 * Math.max(0.2, Math.cos((lat * Math.PI) / 180)));
  const roll = Math.random();
  const kind: ServerBeacon['kind'] = roll > 0.8 ? 'crown' : roll > 0.45 ? 'boost' : 'supply';
  const points = kind === 'crown' ? 250 : kind === 'boost' ? 150 : 100;
  const label = kind === 'crown' ? 'Apex Relay' : kind === 'boost' ? 'Turbo Cell' : 'Supply Drop';
  return {
    id: `bcn_${crypto.randomUUID().slice(0, 8)}`,
    lat: lat + dLat,
    lng: lng + dLng,
    kind,
    points,
    label,
  };
}

function generateVehiclesAround(lat: number, lng: number): ServerVehicle[] {
  const specs: Array<{ kind: VehicleKind; dist: number; angleDeg: number; color: string; label: string }> = [
    { kind: 'duke', dist: 8, angleDeg: 14, color: '#f97316', label: 'Duke 390 Stunt' },
    { kind: 'bullet', dist: 16, angleDeg: 342, color: '#18181b', label: 'Bullet 350 Classic' },
    { kind: 'auto', dist: 25, angleDeg: 65, color: '#eab308', label: 'Desi Auto-Rickshaw' },
    { kind: 'thar', dist: 34, angleDeg: 145, color: '#111827', label: 'Thar 4x4 Black' },
    { kind: 'hayabusa', dist: 45, angleDeg: 250, color: '#2563eb', label: 'Hayabusa 1300R' },
    { kind: 'f1', dist: 52, angleDeg: 310, color: '#e11d48', label: 'Formula 1 Racer' },
  ];
  const cosLat = Math.max(0.2, Math.cos((lat * Math.PI) / 180));
  return specs.map((s) => {
    const rad = (s.angleDeg * Math.PI) / 180;
    const dLat = (Math.cos(rad) * s.dist) / 111320;
    const dLng = (Math.sin(rad) * s.dist) / (111320 * cosLat);
    return {
      id: `veh_${crypto.randomUUID().slice(0, 8)}`,
      kind: s.kind,
      lat: lat + dLat,
      lng: lng + dLng,
      heading: (s.angleDeg + 90) % 360,
      color: s.color,
      label: s.label,
    };
  });
}

function broadcast(room: ServerRoom, payload: unknown, excludePlayerId?: string): void {
  const raw = JSON.stringify(payload);
  for (const [pid, sock] of Object.entries(room.sockets)) {
    if (excludePlayerId && pid === excludePlayerId) continue;
    if (sock.readyState === WebSocket.OPEN) {
      sock.send(raw);
    }
  }
}

async function startServer() {
  const app = express();
  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  app.use(express.json());

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, activeRooms: Object.keys(rooms).length });
  });

  app.get('/api/maps-config', (_req, res) => {
    const apiKey =
      process.env.VITE_GOOGLE_MAPS_API_KEY ||
      process.env.GOOGLE_MAPS_API_KEY ||
      '';
    res.json({ apiKey });
  });

  app.post('/api/ai-world', async (req, res) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const lat = typeof body.lat === 'number' && Number.isFinite(body.lat) ? clamp(body.lat, -85, 85) : null;
    const lng = typeof body.lng === 'number' && Number.isFinite(body.lng) ? clamp(body.lng, -180, 180) : null;
    if (lat === null || lng === null) {
      res.status(400).json({ error: 'Valid lat and lng coordinates are required.' });
      return;
    }

    const label = sanitizeText(body.label, 80, 'Uncharted Coordinates');
    const cacheKey = `${lat.toFixed(3)},${lng.toFixed(3)}`;
    const cached = aiWorldCache.get(cacheKey);
    if (cached && Date.now() - cached.createdAt < 1000 * 60 * 30) {
      res.json({ blueprint: cached.blueprint, cached: true });
      return;
    }

    const ai = getGeminiClient();
    const mapsApiKey =
      process.env.VITE_GOOGLE_MAPS_API_KEY ||
      process.env.GOOGLE_MAPS_API_KEY ||
      '';

    // Run Google Geocoding/Nominatim, OpenStreetMap vector extraction, and Google Maps Grounding in parallel
    const [geoInfo, mapVectors, mapsGrounding] = await Promise.all([
      fetchReverseGeocode(lat, lng, mapsApiKey),
      fetchMapVectors(lat, lng),
      ai
        ? fetchGoogleMapsGrounding(ai, lat, lng, label, label, mapsApiKey)
        : Promise.resolve({ summaryText: '', places: [] }),
    ]);

    const realRoadNames = Array.from(
      new Set(mapVectors.roads.map((r) => r.name).filter(Boolean))
    ).slice(0, 6);
    const realPoiNames = Array.from(
      new Set([
        ...mapsGrounding.places.map((p) => p.title),
        ...mapVectors.pois.map((p) => p.name),
      ].filter(Boolean))
    ).slice(0, 8);

    const prompt = [
      `Design an authentic street-level 3D world blueprint for Earth coordinates (${lat.toFixed(5)}, ${lng.toFixed(5)}) labeled "${label}".`,
      geoInfo.formattedAddress ? `Verified map address: "${geoInfo.formattedAddress}".` : '',
      realRoadNames.length > 0 ? `Real streets at this spot: ${realRoadNames.join(', ')}.` : '',
      realPoiNames.length > 0 ? `Real nearby places on the map: ${realPoiNames.join(', ')}.` : '',
      mapVectors.buildings.length > 0
        ? `Mapped buildings nearby: ${mapVectors.buildings.length}, mapped water bodies: ${mapVectors.waters.length}, parks/woods: ${mapVectors.parks.length}.`
        : '',
      mapsGrounding.summaryText ? `Google Maps analysis: ${mapsGrounding.summaryText.slice(0, 520)}` : '',
      `Match the exact real-world geography, local architectural colors, road/trail surface, vegetation, and realistic sky palette.`,
      `Keep extra landmarks within -75m to +75m of center (skipping the inner 10m circle so the player spawns cleanly on the street).`,
      `All color fields must be 6-digit hex strings like #3b82f6.`,
    ]
      .filter(Boolean)
      .join(' ');

    try {
      const generationConfig = {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        systemInstruction:
          'You are a geospatial 3D environment architect. Output a concise, realistic structured JSON scene blueprint grounded in the real-world geography of the provided coordinates.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            locationSummary: { type: Type.STRING },
            biome: {
              type: Type.STRING,
              enum: [
                'urban',
                'suburban',
                'desert',
                'forest',
                'mountain',
                'coastal',
                'arctic',
                'historic',
                'rural',
              ],
            },
            skyTopHex: { type: Type.STRING },
            skyHorizonHex: { type: Type.STRING },
            fogHex: { type: Type.STRING },
            sunColorHex: { type: Type.STRING },
            ambientColorHex: { type: Type.STRING },
            groundPrimaryHex: { type: Type.STRING },
            groundSecondaryHex: { type: Type.STRING },
            roadStyle: {
              type: Type.STRING,
              enum: ['asphalt', 'cobble', 'dirt', 'sand', 'boardwalk', 'snow', 'none'],
            },
            roadWidth: { type: Type.NUMBER },
            buildingDensity: { type: Type.NUMBER },
            treeDensity: { type: Type.NUMBER },
            waterPresence: { type: Type.BOOLEAN },
            buildingPalette: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            roofPalette: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            foliagePalette: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            landmarks: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  name: { type: Type.STRING },
                  kind: {
                    type: Type.STRING,
                    enum: ['tower', 'arch', 'dome', 'bridge', 'rock', 'dock', 'temple', 'billboard'],
                  },
                  colorHex: { type: Type.STRING },
                  heightMeters: { type: Type.NUMBER },
                  offsetEast: { type: Type.NUMBER },
                  offsetNorth: { type: Type.NUMBER },
                },
                required: ['name', 'kind', 'colorHex', 'heightMeters', 'offsetEast', 'offsetNorth'],
              },
            },
            atmosphericNotes: { type: Type.STRING },
          },
          required: [
            'locationSummary',
            'biome',
            'skyTopHex',
            'skyHorizonHex',
            'fogHex',
            'sunColorHex',
            'ambientColorHex',
            'groundPrimaryHex',
            'groundSecondaryHex',
            'roadStyle',
            'roadWidth',
            'buildingDensity',
            'treeDensity',
            'waterPresence',
            'buildingPalette',
            'roofPalette',
            'foliagePalette',
            'landmarks',
            'atmosphericNotes',
          ],
        },
      };

      let parsed: Record<string, unknown> | null = null;
      if (ai) {
        const usePrimaryFirst = Date.now() >= primaryModelCooldownUntil;
        const candidateModels = usePrimaryFirst
          ? (['gemini-4-hydrogen', 'gemini-3.5-flash-lite'] as const)
          : (['gemini-3.5-flash-lite'] as const);
        let response: Awaited<ReturnType<typeof ai.models.generateContent>> | null = null;

        for (const model of candidateModels) {
          try {
            const callPromise = ai.models.generateContent({
              model,
              contents: prompt,
              config: generationConfig,
            });
            if (model === 'gemini-4-hydrogen') {
              response = await Promise.race([
                callPromise,
                new Promise<never>((_, reject) =>
                  setTimeout(() => reject(new Error('503 UNAVAILABLE timeout')), 6500)
                ),
              ]);
            } else {
              response = await callPromise;
            }
            break;
          } catch (err: unknown) {
            const errStr = err instanceof Error ? err.message : String(err);
            const isTransient =
              errStr.includes('429') ||
              errStr.includes('503') ||
              errStr.includes('404') ||
              errStr.includes('UNAVAILABLE') ||
              errStr.includes('RESOURCE_EXHAUSTED') ||
              errStr.includes('NOT_FOUND') ||
              errStr.includes('high demand') ||
              errStr.includes('timeout');
            if (model === 'gemini-4-hydrogen' && isTransient) {
              primaryModelCooldownUntil = Date.now() + 3 * 60 * 1000;
              continue;
            }
            if (isTransient) {
              continue;
            }
          }
        }

        const rawText = (response?.text ?? '').trim();
        if (rawText) {
          try {
            parsed = JSON.parse(rawText) as Record<string, unknown>;
          } catch {
            parsed = null;
          }
        }
      }

      if (!parsed) {
        if (
          mapVectors.roads.length === 0 &&
          mapVectors.buildings.length === 0 &&
          mapVectors.waters.length === 0 &&
          !geoInfo.formattedAddress
        ) {
          res.status(503).json({ error: 'Map and AI scene generators are temporarily busy. Please try again.' });
          return;
        }
        const hasBeach = mapVectors.parks.some((pk) => pk.kind === 'beach');
        const hasForest = mapVectors.parks.some((pk) => pk.kind === 'wood');
        parsed = {
          locationSummary: geoInfo.roadName || geoInfo.areaName || label,
          biome: hasBeach
            ? 'coastal'
            : mapVectors.buildings.length >= 6
              ? 'urban'
              : hasForest
                ? 'forest'
                : mapVectors.roads.length > 0
                  ? 'suburban'
                  : 'rural',
          skyTopHex: '#1d4ed8',
          skyHorizonHex: '#93c5fd',
          fogHex: '#cbd5e1',
          sunColorHex: '#fff7ed',
          ambientColorHex: '#cbd5e1',
          groundPrimaryHex: hasBeach ? '#d6b888' : mapVectors.buildings.length >= 6 ? '#475569' : '#3f6212',
          groundSecondaryHex: hasBeach ? '#c2a370' : '#334155',
          roadStyle: mapVectors.roads.length > 0 ? 'asphalt' : 'none',
          roadWidth: mapVectors.roads[0]?.widthMeters ?? 8,
          buildingDensity: Math.min(1, mapVectors.buildings.length / 25),
          treeDensity: hasForest ? 0.8 : 0.4,
          waterPresence: mapVectors.waters.length > 0,
          buildingPalette: ['#cbd5e1', '#94a3b8', '#64748b'],
          roofPalette: ['#334155', '#1e293b'],
          foliagePalette: ['#15803d', '#166534'],
          landmarks: [],
          atmosphericNotes: mapsGrounding.summaryText || 'Real map road and building layout.',
        };
      }
      const buildingPaletteRaw = Array.isArray(parsed.buildingPalette) ? parsed.buildingPalette : [];
      const roofPaletteRaw = Array.isArray(parsed.roofPalette) ? parsed.roofPalette : [];
      const foliagePaletteRaw = Array.isArray(parsed.foliagePalette) ? parsed.foliagePalette : [];
      const landmarksRaw = Array.isArray(parsed.landmarks) ? parsed.landmarks : [];

      const VALID_BIOMES = new Set([
        'urban',
        'suburban',
        'desert',
        'forest',
        'mountain',
        'coastal',
        'arctic',
        'historic',
        'rural',
      ]);
      const VALID_ROADS = new Set(['asphalt', 'cobble', 'dirt', 'sand', 'boardwalk', 'snow', 'none']);
      const VALID_LANDMARKS = new Set([
        'tower',
        'arch',
        'dome',
        'bridge',
        'rock',
        'dock',
        'temple',
        'billboard',
      ]);
      const finiteNum = (val: unknown, fallback: number): number => {
        const n = Number(val);
        return Number.isFinite(n) ? n : fallback;
      };

      const osmSurface = mapVectors.inferredSurface.toLowerCase();
      const mapDrivenRoadStyle =
        osmSurface.includes('cobble') || osmSurface.includes('sett') || osmSurface.includes('paving_stone')
          ? 'cobble'
          : osmSurface.includes('sand')
            ? 'sand'
            : osmSurface.includes('dirt') || osmSurface.includes('gravel') || osmSurface.includes('earth') || osmSurface.includes('unpaved')
              ? 'dirt'
              : osmSurface.includes('wood')
                ? 'boardwalk'
                : osmSurface.includes('asphalt') || osmSurface.includes('paved') || osmSurface.includes('concrete')
                  ? 'asphalt'
                  : null;

      const resolvedLocationSummary =
        geoInfo.areaName && geoInfo.roadName
          ? `${geoInfo.roadName}, ${geoInfo.areaName}`
          : sanitizeText(parsed.locationSummary, 140, geoInfo.formattedAddress || label);

      const blueprint = {
        originLat: lat,
        originLng: lng,
        locationSummary: resolvedLocationSummary.slice(0, 140),
        streetAddress: (geoInfo.formattedAddress || resolvedLocationSummary || label).slice(0, 160),
        primaryRoadName: (mapVectors.primaryRoadName || geoInfo.roadName || '').slice(0, 64),
        suggestedHeading: mapVectors.suggestedHeading,
        biome: typeof parsed.biome === 'string' && VALID_BIOMES.has(parsed.biome) ? parsed.biome : 'suburban',
        skyTopHex: sanitizeHex(parsed.skyTopHex, '#1e3a8a'),
        skyHorizonHex: sanitizeHex(parsed.skyHorizonHex, '#93c5fd'),
        fogHex: sanitizeHex(parsed.fogHex, '#cbd5e1'),
        sunColorHex: sanitizeHex(parsed.sunColorHex, '#fff7ed'),
        ambientColorHex: sanitizeHex(parsed.ambientColorHex, '#cbd5e1'),
        groundPrimaryHex: sanitizeHex(parsed.groundPrimaryHex, '#475569'),
        groundSecondaryHex: sanitizeHex(parsed.groundSecondaryHex, '#334155'),
        roadStyle:
          mapDrivenRoadStyle ??
          (typeof parsed.roadStyle === 'string' && VALID_ROADS.has(parsed.roadStyle)
            ? parsed.roadStyle
            : 'asphalt'),
        roadWidth: clamp(finiteNum(parsed.roadWidth, 8), 4.5, 14),
        buildingDensity: clamp(finiteNum(parsed.buildingDensity, 0.45), 0, 1),
        treeDensity: clamp(finiteNum(parsed.treeDensity, 0.4), 0, 1),
        waterPresence: mapVectors.waters.length > 0 || Boolean(parsed.waterPresence),
        buildingPalette: [
          sanitizeHex(buildingPaletteRaw[0], '#64748b'),
          sanitizeHex(buildingPaletteRaw[1], '#94a3b8'),
          sanitizeHex(buildingPaletteRaw[2], '#475569'),
        ],
        roofPalette: [
          sanitizeHex(roofPaletteRaw[0], '#334155'),
          sanitizeHex(roofPaletteRaw[1], '#1e293b'),
        ],
        foliagePalette: [
          sanitizeHex(foliagePaletteRaw[0], '#15803d'),
          sanitizeHex(foliagePaletteRaw[1], '#166534'),
        ],
        landmarks: landmarksRaw.slice(0, 5).map((lm: unknown) => {
          const item = (lm || {}) as Record<string, unknown>;
          const e = clamp(finiteNum(item.offsetEast, 24), -85, 85);
          const n = clamp(finiteNum(item.offsetNorth, 24), -85, 85);
          // Push landmarks out of the central street corridor so they never spawn on top of the road
          const safeE = Math.abs(e) < 11 ? (e >= 0 ? 14 : -14) : e;
          return {
            name: sanitizeText(item.name, 40, 'Landmark'),
            kind: typeof item.kind === 'string' && VALID_LANDMARKS.has(item.kind) ? item.kind : 'tower',
            colorHex: sanitizeHex(item.colorHex, '#64748b'),
            heightMeters: clamp(finiteNum(item.heightMeters, 14), 4, 48),
            offsetEast: safeE,
            offsetNorth: n,
          };
        }),
        atmosphericNotes: sanitizeText(
          parsed.atmosphericNotes || mapsGrounding.summaryText.slice(0, 140),
          140,
          'Maps-grounded outdoor street view'
        ),
        mapsPlaces: mapsGrounding.places,
        mapRoads: mapVectors.roads,
        mapBuildings: mapVectors.buildings,
        mapWaters: mapVectors.waters,
        mapParks: mapVectors.parks,
        mapPois: mapVectors.pois,
      };

      if (aiWorldCache.size >= MAX_AI_WORLD_CACHE) {
        const oldest = aiWorldCache.keys().next().value;
        if (oldest) aiWorldCache.delete(oldest);
      }
      aiWorldCache.set(cacheKey, { blueprint, createdAt: Date.now() });

      res.json({ blueprint, cached: false });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      const status = msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')
        ? 429
        : msg.includes('503') || msg.includes('UNAVAILABLE')
          ? 503
          : msg.includes('403') || msg.includes('PERMISSION_DENIED')
            ? 403
            : 500;
      res.status(status).json({ error: 'AI world generation is temporarily busy. Please try again.' });
    }
  });

  wss.on('connection', (ws: WebSocket) => {
    ws.on('message', (rawData: Buffer) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(rawData.toString('utf8'));
      } catch {
        return;
      }

      const type = msg.type;
      if (typeof type !== 'string') return;

      if (type === 'join') {
        const roomId = sanitizeText(msg.roomId, 20, 'GLOBAL-1').toUpperCase();
        const name = sanitizeText(msg.name, 18, 'Runner');
        const color = typeof msg.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(msg.color)
          ? msg.color
          : '#38bdf8';
        const lat = typeof msg.lat === 'number' && Number.isFinite(msg.lat) ? clamp(msg.lat, -85, 85) : 18.9432;
        const lng = typeof msg.lng === 'number' && Number.isFinite(msg.lng) ? clamp(msg.lng, -180, 180) : 72.8235;
        const label = sanitizeText(msg.label, 48, 'Mumbai Marine Drive');

        const prev = socketMeta.get(ws);
        if (prev && rooms[prev.roomId]) {
          const oldRoom = rooms[prev.roomId];
          delete oldRoom.players[prev.playerId];
          delete oldRoom.sockets[prev.playerId];
          broadcast(oldRoom, { type: 'player:left', playerId: prev.playerId });
          if (Object.keys(oldRoom.players).length === 0) {
            delete rooms[prev.roomId];
          }
        }

        if (!rooms[roomId]) {
          const beacons: ServerBeacon[] = [];
          for (let i = 0; i < 7; i++) {
            beacons.push(generateBeaconAround(lat, lng, i));
          }
          rooms[roomId] = {
            id: roomId,
            hostId: '',
            dropCenter: { lat, lng, label },
            players: {},
            beacons,
            vehicles: generateVehiclesAround(lat, lng),
            sockets: {},
          };
        }

        const room = rooms[roomId];
        const playerId = `op_${crypto.randomUUID().slice(0, 8)}`;
        if (!room.hostId || !room.players[room.hostId]) {
          room.hostId = playerId;
        }

        const spawnOffsetLat = ((Math.random() - 0.5) * 14) / 111320;
        const spawnOffsetLng = ((Math.random() - 0.5) * 14) / (111320 * Math.max(0.2, Math.cos((room.dropCenter.lat * Math.PI) / 180)));

        const player: ServerPlayer = {
          id: playerId,
          name,
          color,
          lat: room.dropCenter.lat + spawnOffsetLat,
          lng: room.dropCenter.lng + spawnOffsetLng,
          heading: 0,
          altitude: 0,
          action: 'idle',
          vehicleType: null,
          score: 0,
          hp: 100,
          tags: 0,
          lastHitAt: 0,
        };

        room.players[playerId] = player;
        room.sockets[playerId] = ws;
        socketMeta.set(ws, { roomId, playerId });

        ws.send(
          JSON.stringify({
            type: 'room:init',
            selfId: playerId,
            roomId: room.id,
            hostId: room.hostId,
            dropCenter: room.dropCenter,
            players: Object.values(room.players),
            beacons: room.beacons,
            vehicles: room.vehicles,
          })
        );

        broadcast(room, { type: 'player:joined', player }, playerId);
        return;
      }

      const meta = socketMeta.get(ws);
      if (!meta) return;
      const room = rooms[meta.roomId];
      if (!room) return;
      const player = room.players[meta.playerId];
      if (!player) return;

      if (type === 'player:move') {
        if (typeof msg.lat === 'number' && Number.isFinite(msg.lat)) {
          player.lat = clamp(msg.lat, -85, 85);
        }
        if (typeof msg.lng === 'number' && Number.isFinite(msg.lng)) {
          player.lng = clamp(msg.lng, -180, 180);
        }
        if (typeof msg.heading === 'number' && Number.isFinite(msg.heading)) {
          player.heading = msg.heading;
        }
        if (typeof msg.altitude === 'number' && Number.isFinite(msg.altitude)) {
          player.altitude = clamp(msg.altitude, 0, 20);
        }
        const validActions: PlayerAction[] = ['idle', 'walk', 'run', 'jump', 'dash', 'drive'];
        if (typeof msg.action === 'string' && validActions.includes(msg.action as PlayerAction)) {
          player.action = msg.action as PlayerAction;
        }
        if (msg.vehicleType === null || isValidVehicleKind(msg.vehicleType)) {
          player.vehicleType = msg.vehicleType;
        }

        // Authoritative beacon capture check
        for (let i = room.beacons.length - 1; i >= 0; i--) {
          const b = room.beacons[i];
          const dist = haversineMeters(player.lat, player.lng, b.lat, b.lng);
          if (dist <= 24) {
            room.beacons.splice(i, 1);
            player.score += b.points;
            const replacement = generateBeaconAround(room.dropCenter.lat, room.dropCenter.lng, Math.floor(Math.random() * 12));
            room.beacons.push(replacement);
            broadcast(room, {
              type: 'beacon:captured',
              beaconId: b.id,
              playerId: player.id,
              playerName: player.name,
              points: b.points,
              newScore: player.score,
              replacement,
            });
          }
        }

        broadcast(
          room,
          {
            type: 'player:updated',
            player: {
              id: player.id,
              lat: player.lat,
              lng: player.lng,
              heading: player.heading,
              altitude: player.altitude,
              action: player.action,
              vehicleType: player.vehicleType,
              score: player.score,
              hp: player.hp,
              tags: player.tags,
            },
          },
          player.id
        );
        return;
      }

      if (type === 'vehicle:enter') {
        const vehicleId = typeof msg.vehicleId === 'string' ? msg.vehicleId : '';
        const idx = room.vehicles.findIndex((v) => v.id === vehicleId);
        if (idx !== -1) {
          const v = room.vehicles[idx];
          if (haversineMeters(player.lat, player.lng, v.lat, v.lng) <= 22) {
            room.vehicles.splice(idx, 1);
            player.vehicleType = v.kind;
            player.action = 'drive';
            broadcast(room, {
              type: 'vehicle:entered',
              playerId: player.id,
              vehicleId: v.id,
              vehicleType: v.kind,
              vehicleColor: v.color,
              vehicleLabel: v.label,
            });
            return;
          }
        }
        // Summon personal / cheat-code ride anywhere on street
        const requestedKind: VehicleKind = isValidVehicleKind(msg.kind) ? msg.kind : 'duke';
        const requestedColor = sanitizeHex(msg.color, '#f97316');
        player.vehicleType = requestedKind;
        player.action = 'drive';
        broadcast(room, {
          type: 'vehicle:entered',
          playerId: player.id,
          vehicleId: '',
          vehicleType: requestedKind,
          vehicleColor: requestedColor,
          vehicleLabel: getVehicleLabel(requestedKind),
        });
        return;
      }

      if (type === 'vehicle:exit') {
        if (!player.vehicleType) return;
        const kind = player.vehicleType;
        const color =
          typeof msg.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(msg.color)
            ? msg.color
            : '#f97316';
        const label = getVehicleLabel(kind);
        const parked: ServerVehicle = {
          id: `veh_${crypto.randomUUID().slice(0, 8)}`,
          kind,
          lat: player.lat,
          lng: player.lng,
          heading: player.heading,
          color,
          label,
        };
        if (room.vehicles.length < 10) {
          room.vehicles.push(parked);
        }
        player.vehicleType = null;
        player.action = 'idle';
        broadcast(room, {
          type: 'vehicle:exited',
          playerId: player.id,
          vehicle: parked,
        });
        return;
      }

      if (type === 'player:tag') {
        const targetId = typeof msg.targetId === 'string' ? msg.targetId : '';
        const target = room.players[targetId];
        if (!target || target.id === player.id) return;
        const now = Date.now();
        if (now - target.lastHitAt < 1400) return;

        const dist = haversineMeters(player.lat, player.lng, target.lat, target.lng);
        if (dist <= 22) {
          target.lastHitAt = now;
          target.hp = Math.max(0, target.hp - 35);
          player.score += 75;
          let eliminated = false;
          if (target.hp <= 0) {
            eliminated = true;
            target.hp = 100;
            target.vehicleType = null;
            player.tags += 1;
            player.score += 150;
            const angle = Math.random() * Math.PI * 2;
            target.lat = room.dropCenter.lat + (Math.cos(angle) * 35) / 111320;
            target.lng =
              room.dropCenter.lng +
              (Math.sin(angle) * 35) / (111320 * Math.max(0.2, Math.cos((room.dropCenter.lat * Math.PI) / 180)));
          }
          broadcast(room, {
            type: 'player:tagged',
            attackerId: player.id,
            attackerName: player.name,
            attackerScore: player.score,
            attackerTags: player.tags,
            targetId: target.id,
            targetName: target.name,
            targetHp: target.hp,
            targetLat: target.lat,
            targetLng: target.lng,
            eliminated,
          });
        }
        return;
      }

      if (type === 'room:drop') {
        const lat = typeof msg.lat === 'number' && Number.isFinite(msg.lat) ? clamp(msg.lat, -85, 85) : null;
        const lng = typeof msg.lng === 'number' && Number.isFinite(msg.lng) ? clamp(msg.lng, -180, 180) : null;
        if (lat === null || lng === null) return;
        const label = sanitizeText(msg.label, 48, 'New Drop Zone');

        room.dropCenter = { lat, lng, label };
        room.beacons = [];
        for (let i = 0; i < 7; i++) {
          room.beacons.push(generateBeaconAround(lat, lng, i));
        }
        room.vehicles = generateVehiclesAround(lat, lng);
        for (const p of Object.values(room.players)) {
          const offsetAngle = Math.random() * Math.PI * 2;
          p.lat = lat + (Math.cos(offsetAngle) * 10) / 111320;
          p.lng = lng + (Math.sin(offsetAngle) * 10) / (111320 * Math.max(0.2, Math.cos((lat * Math.PI) / 180)));
          p.hp = 100;
          p.vehicleType = null;
        }
        broadcast(room, {
          type: 'room:dropped',
          dropCenter: room.dropCenter,
          beacons: room.beacons,
          vehicles: room.vehicles,
          players: Object.values(room.players),
          droppedBy: player.name,
        });
      }
    });

    ws.on('close', () => {
      const meta = socketMeta.get(ws);
      if (!meta) return;
      const room = rooms[meta.roomId];
      if (!room) return;
      delete room.players[meta.playerId];
      delete room.sockets[meta.playerId];
      if (room.hostId === meta.playerId) {
        room.hostId = Object.keys(room.players)[0] || '';
      }
      broadcast(room, { type: 'player:left', playerId: meta.playerId, hostId: room.hostId });
      if (Object.keys(room.players).length === 0) {
        delete rooms[meta.roomId];
      }
    });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const PORT = Number(process.env.PORT || 3000);
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`TerraDrop server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
