import { GoogleGenAI } from '@google/genai';
import type {
  MapBuildingFootprint,
  MapParkArea,
  MapPoiNode,
  MapRoadSegment,
  MapsGroundingPlace,
  MapWaterFeature,
} from '../src/types/game.ts';

export interface ReverseGeocodeInfo {
  formattedAddress: string;
  roadName: string;
  areaName: string;
  countryName: string;
}

export interface MapVectorAnalysis {
  roads: MapRoadSegment[];
  buildings: MapBuildingFootprint[];
  waters: MapWaterFeature[];
  parks: MapParkArea[];
  pois: MapPoiNode[];
  primaryRoadName: string;
  suggestedHeading: number;
  inferredSurface: string;
}

export interface GoogleMapsGroundingResult {
  summaryText: string;
  places: MapsGroundingPlace[];
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function simplifyPolyline(pts: Array<[number, number]>, maxPoints: number): Array<[number, number]> {
  if (pts.length <= maxPoints) return pts;
  const step = (pts.length - 1) / (maxPoints - 1);
  const out: Array<[number, number]> = [];
  for (let i = 0; i < maxPoints; i++) {
    out.push(pts[Math.min(pts.length - 1, Math.round(i * step))]);
  }
  return out;
}

function pointToSegmentDistSq(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number
): { distSq: number; headingDeg: number } {
  const dx = bx - ax;
  const dz = bz - az;
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 1e-6) {
    return { distSq: (px - ax) * (px - ax) + (pz - az) * (pz - az), headingDeg: 0 };
  }
  const t = clamp(((px - ax) * dx + (pz - az) * dz) / lenSq, 0, 1);
  const cx = ax + t * dx;
  const cz = az + t * dz;
  const headingDeg = ((Math.atan2(dx, dz) * 180) / Math.PI + 360) % 360;
  return {
    distSq: (px - cx) * (px - cx) + (pz - cz) * (pz - cz),
    headingDeg,
  };
}

export async function fetchReverseGeocode(
  lat: number,
  lng: number,
  mapsApiKey: string
): Promise<ReverseGeocodeInfo> {
  // 1. Try Google Geocoding REST API when Maps API key is configured
  if (mapsApiKey) {
    try {
      const url = `https://maps.googleapis.com/maps/api/geocode/json?latlng=${encodeURIComponent(
        `${lat},${lng}`
      )}&key=${encodeURIComponent(mapsApiKey)}`;
      const res = await fetch(url, { signal: AbortSignal.timeout(3200) });
      if (res.ok) {
        const data = (await res.json()) as {
          status?: string;
          results?: Array<{
            formatted_address?: string;
            address_components?: Array<{ long_name?: string; types?: string[] }>;
          }>;
        };
        const first = data.results?.[0];
        if (data.status === 'OK' && first?.formatted_address) {
          const comps = first.address_components || [];
          const findComp = (types: string[]) =>
            comps.find((c) => c.types?.some((t) => types.includes(t)))?.long_name || '';
          return {
            formattedAddress: first.formatted_address,
            roadName: findComp(['route']),
            areaName: findComp(['sublocality_level_1', 'sublocality', 'locality', 'administrative_area_level_2']),
            countryName: findComp(['country']),
          };
        }
      }
    } catch {
      // Fall through cleanly to Nominatim
    }
  }

  // 2. Fallback: OpenStreetMap Nominatim reverse geocoding
  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}&zoom=18&addressdetails=1`;
    const res = await fetch(url, {
      headers: { 'User-Agent': 'TerraDrop-StreetViewBuilder/1.0' },
      signal: AbortSignal.timeout(3500),
    });
    if (res.ok) {
      const data = (await res.json()) as {
        display_name?: string;
        address?: Record<string, string | undefined>;
      };
      const addr = data.address || {};
      const roadName = addr.road || addr.pedestrian || addr.path || addr.cycleway || '';
      const areaName =
        addr.suburb || addr.neighbourhood || addr.city || addr.town || addr.village || addr.state || '';
      return {
        formattedAddress: data.display_name || '',
        roadName,
        areaName,
        countryName: addr.country || '',
      };
    }
  } catch {
    // Ignore timeout
  }

  return { formattedAddress: '', roadName: '', areaName: '', countryName: '' };
}

function estimateRoadWidth(highway: string, tags: Record<string, string>): number {
  const rawW = Number.parseFloat(tags.width || '');
  if (Number.isFinite(rawW) && rawW >= 2 && rawW <= 28) return rawW;
  const lanes = Number.parseInt(tags.lanes || '', 10);
  if (Number.isFinite(lanes) && lanes >= 1 && lanes <= 8) return clamp(lanes * 3.4, 3.2, 22);

  switch (highway) {
    case 'motorway':
    case 'trunk':
      return 12.5;
    case 'primary':
      return 10.5;
    case 'secondary':
      return 9.0;
    case 'tertiary':
      return 8.0;
    case 'residential':
    case 'unclassified':
    case 'living_street':
      return 6.8;
    case 'service':
      return 4.8;
    case 'pedestrian':
      return 5.4;
    case 'track':
      return 3.8;
    case 'footway':
    case 'path':
    case 'cycleway':
    case 'steps':
      return 2.8;
    default:
      return 6.5;
  }
}

function estimateBuildingHeight(tags: Record<string, string>): number {
  const rawH = Number.parseFloat(tags.height || '');
  if (Number.isFinite(rawH) && rawH >= 2.5 && rawH <= 140) return rawH;
  const levels = Number.parseFloat(tags['building:levels'] || '');
  if (Number.isFinite(levels) && levels >= 1 && levels <= 45) return clamp(levels * 3.4, 3.5, 135);

  const bType = tags.building || '';
  if (bType === 'apartments' || bType === 'commercial' || bType === 'office' || bType === 'hotel') return 18;
  if (bType === 'temple' || bType === 'church' || bType === 'mosque' || bType === 'cathedral') return 14.5;
  if (bType === 'industrial' || bType === 'warehouse') return 9.5;
  if (bType === 'retail' || bType === 'shop') return 6.2;
  if (bType === 'hut' || bType === 'shed' || bType === 'garage') return 3.8;
  if (bType === 'house' || bType === 'detached' || bType === 'bungalow') return 7.2;
  return 10.5;
}

export async function fetchMapVectors(lat: number, lng: number): Promise<MapVectorAnalysis> {
  const empty: MapVectorAnalysis = {
    roads: [],
    buildings: [],
    waters: [],
    parks: [],
    pois: [],
    primaryRoadName: '',
    suggestedHeading: 0,
    inferredSurface: '',
  };

  interface OsmElement {
    type: 'node' | 'way' | 'relation';
    id: number;
    lat?: number;
    lon?: number;
    nodes?: number[];
    tags?: Record<string, string>;
  }

  const cosLat = Math.max(0.2, Math.cos((lat * Math.PI) / 180));
  const radiusMeters = 155;
  const dLat = radiusMeters / 111320;
  const dLng = radiusMeters / (111320 * cosLat);
  const minLat = (lat - dLat).toFixed(6);
  const maxLat = (lat + dLat).toFixed(6);
  const minLon = (lng - dLng).toFixed(6);
  const maxLon = (lng + dLng).toFixed(6);

  let elements: OsmElement[] | null = null;

  // 1. Primary: Official OpenStreetMap CGIMAP bbox JSON endpoint (fast ~0.8-1.5s, complete node+way geometry)
  try {
    const osmUrl = `https://api.openstreetmap.org/api/0.6/map.json?bbox=${minLon},${minLat},${maxLon},${maxLat}`;
    const res = await fetch(osmUrl, {
      headers: {
        Accept: 'application/json',
        'User-Agent': 'TerraDrop-StreetViewBuilder/1.0',
      },
      signal: AbortSignal.timeout(4800),
    });
    if (res.ok) {
      const json = (await res.json()) as { elements?: OsmElement[] };
      if (Array.isArray(json.elements) && json.elements.length > 0) {
        elements = json.elements;
      }
    }
  } catch {
    // Fall through to Overpass backup
  }

  // 2. Fallback: Overpass API if OSM map.json failed
  if (!elements) {
    const query = `[out:json][timeout:4];(way["highway"](around:155,${lat},${lng});way["building"](around:145,${lat},${lng});way["natural"~"water|coastline|beach|wood"](around:165,${lat},${lng});way["waterway"](around:165,${lat},${lng});way["leisure"~"park|garden"](around:165,${lat},${lng});node["name"](around:110,${lat},${lng}););out body;>;out skel qt;`;
    try {
      const res = await fetch('https://overpass-api.de/api/interpreter', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
          'User-Agent': 'TerraDrop-StreetViewBuilder/1.0',
        },
        body: `data=${encodeURIComponent(query)}`,
        signal: AbortSignal.timeout(3800),
      });
      if (res.ok) {
        const json = (await res.json()) as { elements?: OsmElement[] };
        if (Array.isArray(json.elements)) {
          elements = json.elements;
        }
      }
    } catch {
      // Ignore fallback timeout
    }
  }

  if (!elements || elements.length === 0) return empty;

  const toLocal = (nLat: number, nLon: number): [number, number] => [
    round2((nLon - lng) * 111320 * cosLat),
    round2((nLat - lat) * 111320),
  ];

  const nodeMap = new Map<number, { lat: number; lon: number; tags?: Record<string, string> }>();
  const rawPois: Array<MapPoiNode & { distSq: number }> = [];

  for (const el of elements) {
    if (el.type === 'node' && typeof el.lat === 'number' && typeof el.lon === 'number') {
      nodeMap.set(el.id, { lat: el.lat, lon: el.lon, tags: el.tags });
      if (el.tags?.name) {
        const [e, n] = toLocal(el.lat, el.lon);
        const distSq = e * e + n * n;
        if (distSq <= 150 * 150) {
          const cat =
            el.tags.amenity ||
            el.tags.shop ||
            el.tags.tourism ||
            el.tags.historic ||
            el.tags.public_transport ||
            'place';
          rawPois.push({
            name: el.tags.name.slice(0, 44),
            category: String(cat).slice(0, 24),
            offsetEast: e,
            offsetNorth: n,
            distSq,
          });
        }
      }
    }
  }

  const rawRoads: Array<MapRoadSegment & { distSq: number }> = [];
  const rawBuildings: Array<MapBuildingFootprint & { distSq: number }> = [];
  const rawWaters: Array<MapWaterFeature & { distSq: number }> = [];
  const rawParks: Array<MapParkArea & { distSq: number }> = [];

  let closestRoadDistSq = Infinity;
  let suggestedHeading = 0;
  let primaryRoadName = '';
  let inferredSurface = '';

  const minDistSqToOrigin = (pts: Array<[number, number]>): number => {
    let best = Infinity;
    for (let i = 0; i < pts.length; i++) {
      const d = pts[i][0] * pts[i][0] + pts[i][1] * pts[i][1];
      if (d < best) best = d;
    }
    return best;
  };

  for (const el of elements) {
    if (el.type !== 'way' || !Array.isArray(el.nodes) || !el.tags) continue;
    const pts: Array<[number, number]> = [];
    for (const nid of el.nodes) {
      const node = nodeMap.get(nid);
      if (node) pts.push(toLocal(node.lat, node.lon));
    }
    if (pts.length < 2) continue;

    const tags = el.tags;

    if (tags.highway) {
      const highway = tags.highway;
      const widthMeters = estimateRoadWidth(highway, tags);
      const surface = tags.surface || '';
      const name = tags.name || tags.ref || '';
      const simplified = simplifyPolyline(pts, 22);

      let segBestDistSq = Infinity;
      for (let i = 0; i < simplified.length - 1; i++) {
        const seg = pointToSegmentDistSq(
          0,
          0,
          simplified[i][0],
          simplified[i][1],
          simplified[i + 1][0],
          simplified[i + 1][1]
        );
        if (seg.distSq < segBestDistSq) segBestDistSq = seg.distSq;
        if (seg.distSq < closestRoadDistSq) {
          closestRoadDistSq = seg.distSq;
          suggestedHeading = Math.round(seg.headingDeg);
          if (name) primaryRoadName = name.slice(0, 48);
          if (surface) inferredSurface = surface;
        }
      }

      rawRoads.push({
        id: `rd_${el.id}`,
        name: name.slice(0, 48),
        highway: highway.slice(0, 24),
        surface: surface.slice(0, 24),
        widthMeters: round2(widthMeters),
        points: simplified,
        distSq: segBestDistSq,
      });
      continue;
    }

    if (tags.building && pts.length >= 3) {
      const simplified = simplifyPolyline(pts, 14);
      const bKind =
        tags.amenity || tags.shop || (tags.building !== 'yes' ? tags.building : '') || 'building';
      let cx = 0;
      let cz = 0;
      for (const [px, pz] of simplified) {
        cx += px;
        cz += pz;
      }
      cx /= simplified.length;
      cz /= simplified.length;
      const distSq = cx * cx + cz * cz;
      if (distSq <= 185 * 185) {
        rawBuildings.push({
          id: `bld_${el.id}`,
          name: (tags.name || '').slice(0, 40),
          kind: String(bKind).slice(0, 24),
          heightMeters: round2(estimateBuildingHeight(tags)),
          polygon: simplified,
          distSq,
        });
      }
      continue;
    }

    if (tags.natural === 'water' || tags.natural === 'coastline' || tags.waterway) {
      const first = pts[0];
      const last = pts[pts.length - 1];
      const isClosed = Math.hypot(first[0] - last[0], first[1] - last[1]) < 3 && pts.length >= 4;
      rawWaters.push({
        id: `wat_${el.id}`,
        name: (tags.name || tags.waterway || 'Water').slice(0, 40),
        isArea: isClosed || tags.natural === 'water',
        widthMeters: tags.waterway === 'river' ? 16 : tags.waterway ? 7 : 18,
        points: simplifyPolyline(pts, 22),
        distSq: minDistSqToOrigin(pts),
      });
      continue;
    }

    if (
      (tags.leisure === 'park' ||
        tags.leisure === 'garden' ||
        tags.natural === 'wood' ||
        tags.natural === 'beach') &&
      pts.length >= 3
    ) {
      rawParks.push({
        id: `prk_${el.id}`,
        name: (tags.name || '').slice(0, 40),
        kind: (tags.natural || tags.leisure || 'park').slice(0, 20),
        polygon: simplifyPolyline(pts, 18),
        distSq: minDistSqToOrigin(pts),
      });
    }
  }

  rawRoads.sort((a, b) => a.distSq - b.distSq);
  rawBuildings.sort((a, b) => a.distSq - b.distSq);
  rawWaters.sort((a, b) => a.distSq - b.distSq);
  rawParks.sort((a, b) => a.distSq - b.distSq);
  rawPois.sort((a, b) => a.distSq - b.distSq);

  return {
    roads: rawRoads.slice(0, 36).map(({ distSq: _d, ...rest }) => rest),
    buildings: rawBuildings.slice(0, 60).map(({ distSq: _d, ...rest }) => rest),
    waters: rawWaters.slice(0, 14).map(({ distSq: _d, ...rest }) => rest),
    parks: rawParks.slice(0, 14).map(({ distSq: _d, ...rest }) => rest),
    pois: rawPois.slice(0, 18).map(({ distSq: _d, ...rest }) => rest),
    primaryRoadName,
    suggestedHeading,
    inferredSurface,
  };
}

export async function fetchGoogleMapsGrounding(
  ai: GoogleGenAI,
  lat: number,
  lng: number,
  addressHint: string,
  label: string,
  mapsApiKey = ''
): Promise<GoogleMapsGroundingResult> {
  let summaryText = '';
  const seenUris = new Set<string>();
  const places: MapsGroundingPlace[] = [];

  try {
    const prompt = [
      `Analyze the real-world street-level location on Google Maps at coordinates (${lat.toFixed(5)}, ${lng.toFixed(5)})`,
      addressHint ? `near "${addressHint}"` : `labeled "${label}"`,
      `. Describe in 3 concise sentences: (1) the exact street, neighborhood, or terrain type;`,
      `(2) the real buildings, shops, landmarks, roads, water bodies, or vegetation immediately surrounding this spot;`,
      `and (3) the authentic architectural materials, road surface, and daylight colors seen at street level.`,
    ].join(' ');

    const callPromise = ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: prompt,
      config: {
        tools: [{ googleMaps: {} }],
        toolConfig: {
          retrievalConfig: {
            latLng: {
              latitude: lat,
              longitude: lng,
            },
          },
        },
      },
    });

    const response = await Promise.race([
      callPromise,
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('Maps grounding timeout')), 5500)
      ),
    ]);

    summaryText = (response.text ?? '').trim();
    const chunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];

    for (const chunk of chunks) {
      const mapsChunk = (chunk as { maps?: { uri?: string; title?: string } }).maps;
      if (mapsChunk?.uri && !seenUris.has(mapsChunk.uri)) {
        seenUris.add(mapsChunk.uri);
        places.push({
          title: (mapsChunk.title || 'View on Google Maps').slice(0, 64),
          uri: mapsChunk.uri,
        });
        if (places.length >= 6) break;
      }
    }
  } catch {
    // Quota/timeout fallback handled below
  }

  // Fallback to Google Places Nearby API (new v1) when mapsApiKey is configured and grounding chunks were empty
  if (places.length === 0 && mapsApiKey) {
    try {
      const placesRes = await fetch('https://places.googleapis.com/v1/places:searchNearby', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-Api-Key': mapsApiKey,
          'X-Goog-FieldMask': 'places.displayName,places.googleMapsUri',
        },
        body: JSON.stringify({
          maxResultCount: 5,
          locationRestriction: {
            circle: {
              center: { latitude: lat, longitude: lng },
              radius: 180,
            },
          },
        }),
        signal: AbortSignal.timeout(3000),
      });
      if (placesRes.ok) {
        const data = (await placesRes.json()) as {
          places?: Array<{
            displayName?: { text?: string };
            googleMapsUri?: string;
          }>;
        };
        for (const p of data.places || []) {
          if (p.googleMapsUri && !seenUris.has(p.googleMapsUri)) {
            seenUris.add(p.googleMapsUri);
            places.push({
              title: (p.displayName?.text || 'Nearby Place').slice(0, 64),
              uri: p.googleMapsUri,
            });
          }
        }
      }
    } catch {
      // Ignore Places API error
    }
  }

  return { summaryText, places };
}
