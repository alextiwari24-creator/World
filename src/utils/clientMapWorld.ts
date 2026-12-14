import type {
  AiWorldBlueprint,
  MapBuildingFootprint,
  MapParkArea,
  MapPoiNode,
  MapRoadSegment,
  MapsGroundingPlace,
  MapWaterFeature,
} from '../types/game';

interface OsmElement {
  type: 'node' | 'way' | 'relation';
  id: number;
  lat?: number;
  lon?: number;
  nodes?: number[];
  tags?: Record<string, string>;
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

export interface NominatimSearchResult {
  lat: number;
  lng: number;
  label: string;
}

export async function searchNominatimPlaces(query: string): Promise<NominatimSearchResult[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];
  try {
    const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&q=${encodeURIComponent(
      trimmed
    )}`;
    const res = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as Array<{
      lat?: string;
      lon?: string;
      display_name?: string;
      name?: string;
    }>;
    const out: NominatimSearchResult[] = [];
    for (const item of data) {
      const lat = Number.parseFloat(item.lat || '');
      const lng = Number.parseFloat(item.lon || '');
      if (Number.isFinite(lat) && Number.isFinite(lng)) {
        out.push({
          lat,
          lng,
          label: (item.display_name || item.name || trimmed).slice(0, 90),
        });
      }
    }
    return out;
  } catch {
    return [];
  }
}

export async function buildClientMapWorld(
  lat: number,
  lng: number,
  label: string
): Promise<AiWorldBlueprint> {
  const cosLat = Math.max(0.2, Math.cos((lat * Math.PI) / 180));
  const radiusMeters = 150;
  const dLat = radiusMeters / 111320;
  const dLng = radiusMeters / (111320 * cosLat);
  const minLat = (lat - dLat).toFixed(6);
  const maxLat = (lat + dLat).toFixed(6);
  const minLon = (lng - dLng).toFixed(6);
  const maxLon = (lng + dLng).toFixed(6);

  const [osmElements, revGeo] = await Promise.all([
    (async (): Promise<OsmElement[]> => {
      try {
        const res = await fetch(
          `https://api.openstreetmap.org/api/0.6/map.json?bbox=${minLon},${minLat},${maxLon},${maxLat}`,
          { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(5000) }
        );
        if (!res.ok) return [];
        const json = (await res.json()) as { elements?: OsmElement[] };
        return Array.isArray(json.elements) ? json.elements : [];
      } catch {
        return [];
      }
    })(),
    (async (): Promise<{ formattedAddress: string; roadName: string; areaName: string }> => {
      try {
        const res = await fetch(
          `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}&zoom=18&addressdetails=1`,
          { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(3800) }
        );
        if (!res.ok) return { formattedAddress: '', roadName: '', areaName: '' };
        const data = (await res.json()) as {
          display_name?: string;
          address?: Record<string, string | undefined>;
        };
        const addr = data.address || {};
        return {
          formattedAddress: data.display_name || '',
          roadName: addr.road || addr.pedestrian || addr.path || addr.cycleway || '',
          areaName:
            addr.suburb || addr.neighbourhood || addr.city || addr.town || addr.village || addr.state || '',
        };
      } catch {
        return { formattedAddress: '', roadName: '', areaName: '' };
      }
    })(),
  ]);

  const toLocal = (nLat: number, nLon: number): [number, number] => [
    round2((nLon - lng) * 111320 * cosLat),
    round2((nLat - lat) * 111320),
  ];

  const nodeMap = new Map<number, { lat: number; lon: number; tags?: Record<string, string> }>();
  const rawPois: Array<MapPoiNode & { distSq: number }> = [];

  for (const el of osmElements) {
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

  for (const el of osmElements) {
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
        widthMeters: round2(estimateRoadWidth(highway, tags)),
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

  const mapRoads = rawRoads.slice(0, 36).map(({ distSq: _d, ...rest }) => rest);
  const mapBuildings = rawBuildings.slice(0, 60).map(({ distSq: _d, ...rest }) => rest);
  const mapWaters = rawWaters.slice(0, 14).map(({ distSq: _d, ...rest }) => rest);
  const mapParks = rawParks.slice(0, 14).map(({ distSq: _d, ...rest }) => rest);
  const mapPois = rawPois.slice(0, 18).map(({ distSq: _d, ...rest }) => rest);

  const hasBeach = mapParks.some((pk) => pk.kind === 'beach');
  const hasForest = mapParks.some((pk) => pk.kind === 'wood');
  const osmSurface = inferredSurface.toLowerCase();
  const roadStyle: AiWorldBlueprint['roadStyle'] =
    osmSurface.includes('cobble') || osmSurface.includes('sett') || osmSurface.includes('paving_stone')
      ? 'cobble'
      : osmSurface.includes('sand')
        ? 'sand'
        : osmSurface.includes('dirt') || osmSurface.includes('gravel') || osmSurface.includes('unpaved')
          ? 'dirt'
          : mapRoads.length > 0
            ? 'asphalt'
            : 'none';

  const resolvedRoad = primaryRoadName || revGeo.roadName || '';
  const resolvedSummary =
    revGeo.areaName && resolvedRoad
      ? `${resolvedRoad}, ${revGeo.areaName}`
      : revGeo.formattedAddress || label;

  const mapsPlaces: MapsGroundingPlace[] = [
    {
      title: resolvedRoad || label || 'Open Location in Google Maps',
      uri: `https://www.google.com/maps/search/?api=1&query=${lat.toFixed(6)},${lng.toFixed(6)}`,
    },
  ];

  return {
    originLat: lat,
    originLng: lng,
    locationSummary: resolvedSummary.slice(0, 140),
    streetAddress: (revGeo.formattedAddress || resolvedSummary || label).slice(0, 160),
    primaryRoadName: resolvedRoad.slice(0, 64),
    suggestedHeading,
    biome: hasBeach
      ? 'coastal'
      : mapBuildings.length >= 6
        ? 'urban'
        : hasForest
          ? 'forest'
          : mapRoads.length > 0
            ? 'suburban'
            : 'rural',
    skyTopHex: '#1d4ed8',
    skyHorizonHex: '#93c5fd',
    fogHex: '#cbd5e1',
    sunColorHex: '#fff7ed',
    ambientColorHex: '#cbd5e1',
    groundPrimaryHex: hasBeach ? '#d6b888' : mapBuildings.length >= 6 ? '#475569' : '#3f6212',
    groundSecondaryHex: hasBeach ? '#c2a370' : '#334155',
    roadStyle,
    roadWidth: mapRoads[0]?.widthMeters ?? 8,
    buildingDensity: Math.min(1, mapBuildings.length / 25),
    treeDensity: hasForest ? 0.8 : 0.4,
    waterPresence: mapWaters.length > 0,
    buildingPalette: ['#cbd5e1', '#94a3b8', '#64748b'],
    roofPalette: ['#334155', '#1e293b'],
    foliagePalette: ['#15803d', '#166534'],
    landmarks: [],
    atmosphericNotes: 'Real map street & building layout loaded directly from OpenStreetMap.',
    mapsPlaces,
    mapRoads,
    mapBuildings,
    mapWaters,
    mapParks,
    mapPois,
  };
}
