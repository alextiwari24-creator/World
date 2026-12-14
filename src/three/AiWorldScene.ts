import * as THREE from 'three';
import type {
  AiLandmarkKind,
  AiRoadStyle,
  AiWorldBiome,
  AiWorldBlueprint,
  MapRoadSegment,
} from '../types/game';
import { latLngToLocalMeters } from '../utils/geo';

interface ScrollingProp {
  obj: THREE.Object3D;
  baseX: number;
  baseZ: number;
}

export interface AiWorldParts {
  root: THREE.Group;
  skyDome: THREE.Mesh;
  groundMesh: THREE.Mesh;
  groundTex: THREE.CanvasTexture;
  mapWorldGroup: THREE.Group;
  scrollingProps: ScrollingProp[];
  roadTex: THREE.CanvasTexture | null;
  blueprint: AiWorldBlueprint;
}

const WRAP_SPAN = 192;

function wrapOffset(val: number, span: number): number {
  const half = span * 0.5;
  return ((((val + half) % span) + span) % span) - half;
}

function seededRand(seed: number): () => number {
  let s = seed | 0 || 1337;
  return () => {
    s = (s * 1664525 + 1013904223) | 0;
    return ((s >>> 0) % 100000) / 100000;
  };
}

function createSkyTexture(topHex: string, horizonHex: string, sunHex: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0, topHex);
  grad.addColorStop(0.5, horizonHex);
  grad.addColorStop(0.72, '#e2e8f0');
  grad.addColorStop(1, horizonHex);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1024, 512);

  // Realistic solar bloom near upper-mid horizon
  const sunGrad = ctx.createRadialGradient(720, 210, 8, 720, 210, 220);
  sunGrad.addColorStop(0, '#ffffff');
  sunGrad.addColorStop(0.12, sunHex);
  sunGrad.addColorStop(0.4, `${sunHex}44`);
  sunGrad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = sunGrad;
  ctx.fillRect(0, 0, 1024, 512);

  // Layered realistic altocumulus haze bands
  ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
  for (let i = 0; i < 24; i++) {
    const cx = (i * 97 + 40) % 1024;
    const cy = 96 + ((i * 29) % 115);
    const rx = 50 + (i % 5) * 26;
    const ry = 8 + (i % 3) * 6;
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createGroundTexture(primaryHex: string, secondaryHex: string, maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = primaryHex;
  ctx.fillRect(0, 0, 256, 256);

  const rand = seededRand(42);
  ctx.fillStyle = secondaryHex;
  for (let i = 0; i < 650; i++) {
    const x = rand() * 256;
    const y = rand() * 256;
    const r = 1 + rand() * 5;
    ctx.globalAlpha = 0.08 + rand() * 0.16;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(36, 36);
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function createRoadTexture(style: AiRoadStyle, maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  if (style === 'cobble') {
    ctx.fillStyle = '#475569';
    ctx.fillRect(0, 0, 256, 256);
    for (let y = 0; y < 256; y += 16) {
      const offset = (y / 16) % 2 === 0 ? 0 : 12;
      for (let x = -12; x < 256; x += 24) {
        ctx.fillStyle = (x + y) % 48 === 0 ? '#64748b' : '#525e70';
        ctx.fillRect(x + offset + 1, y + 1, 21, 13);
      }
    }
  } else if (style === 'dirt' || style === 'sand') {
    ctx.fillStyle = style === 'sand' ? '#d4b483' : '#785a3c';
    ctx.fillRect(0, 0, 256, 256);
    const rand = seededRand(99);
    for (let i = 0; i < 420; i++) {
      ctx.fillStyle = rand() > 0.5 ? 'rgba(0,0,0,0.09)' : 'rgba(255,255,255,0.08)';
      ctx.fillRect(rand() * 256, rand() * 256, 3 + rand() * 8, 2 + rand() * 5);
    }
  } else if (style === 'boardwalk') {
    ctx.fillStyle = '#85583a';
    ctx.fillRect(0, 0, 256, 256);
    for (let y = 0; y < 256; y += 16) {
      ctx.fillStyle = y % 32 === 0 ? '#966544' : '#784e33';
      ctx.fillRect(0, y + 1, 256, 13);
    }
  } else if (style === 'snow') {
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(0, 0, 256, 256);
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(46, 0, 24, 256);
    ctx.fillRect(186, 0, 24, 256);
  } else {
    // Realistic weathered street asphalt with edge lines and dashed centerline
    ctx.fillStyle = '#202630';
    ctx.fillRect(0, 0, 256, 256);
    const rand = seededRand(77);
    for (let i = 0; i < 900; i++) {
      const v = 26 + Math.floor(rand() * 26);
      ctx.fillStyle = `rgb(${v},${v + 2},${v + 6})`;
      ctx.fillRect(rand() * 256, rand() * 256, 2, 2);
    }
    // Subtle tire wear tracks
    ctx.fillStyle = 'rgba(0,0,0,0.14)';
    ctx.fillRect(58, 0, 24, 256);
    ctx.fillRect(174, 0, 24, 256);

    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(10, 0, 5, 256);
    ctx.fillRect(241, 0, 5, 256);
    ctx.fillStyle = '#fbbf24';
    for (let y = 14; y < 256; y += 64) {
      ctx.fillRect(125, y, 6, 32);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function createArchitecturalWallTexture(
  baseHex: string,
  trimHex: string,
  isCommercial: boolean,
  seed: number
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 256, 512);

  const rand = seededRand(seed);
  // Subtle stucco/concrete plaster grain
  for (let i = 0; i < 700; i++) {
    ctx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.05)';
    ctx.fillRect(rand() * 256, rand() * 512, 4 + rand() * 10, 3 + rand() * 8);
  }

  // Ground floor commercial storefront band
  const groundH = 92;
  ctx.fillStyle = isCommercial ? '#1e293b' : trimHex;
  ctx.fillRect(0, 512 - groundH, 256, groundH);
  if (isCommercial) {
    for (let x = 14; x < 242; x += 58) {
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(x, 512 - groundH + 14, 46, 68);
      ctx.fillStyle = 'rgba(186, 230, 253, 0.25)';
      ctx.fillRect(x + 4, 512 - groundH + 18, 18, 60);
    }
  } else {
    for (let x = 18; x < 238; x += 56) {
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(x, 512 - groundH + 22, 34, 48);
    }
  }

  // Horizontal concrete slab ledges + realistic glass window bays
  for (let y = 16; y < 512 - groundH - 12; y += 64) {
    ctx.fillStyle = trimHex;
    ctx.fillRect(0, y + 54, 256, 5);
    for (let x = 14; x < 242; x += 48) {
      const lit = rand() > 0.74;
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(x - 2, y - 2, 34, 42);
      ctx.fillStyle = lit ? '#fef08a' : '#334155';
      ctx.fillRect(x, y, 30, 38);
      ctx.fillStyle = 'rgba(255,255,255,0.22)';
      ctx.fillRect(x + 2, y + 2, 10, 34);
      ctx.fillStyle = trimHex;
      ctx.fillRect(x - 3, y + 38, 36, 4);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(0.08, 0.08);
  return tex;
}

function createSignCanvasTexture(label: string, bgHex: string, textHex: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = bgHex;
  ctx.fillRect(0, 0, 512, 128);
  ctx.strokeStyle = 'rgba(255,255,255,0.55)';
  ctx.lineWidth = 6;
  ctx.strokeRect(6, 6, 500, 116);

  ctx.fillStyle = textHex;
  ctx.font = 'bold 38px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const trimmed = label.length > 26 ? `${label.slice(0, 24)}..` : label;
  ctx.fillText(trimmed, 256, 66);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildStreetSign(label: string, bgHex = '#065f46'): THREE.Group {
  const group = new THREE.Group();
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.4, metalness: 0.7 });
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 3.2, 8), poleMat);
  pole.position.y = 1.6;
  pole.castShadow = true;

  const signTex = createSignCanvasTexture(label, bgHex, '#f8fafc');
  const board = new THREE.Mesh(
    new THREE.BoxGeometry(2.6, 0.65, 0.08),
    new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.45 })
  );
  board.position.y = 3.05;
  board.castShadow = true;
  group.add(pole, board);
  return group;
}

function buildRibbonMesh(
  points: Array<[number, number]>,
  width: number,
  yHeight: number,
  material: THREE.Material,
  uvRepeatMeters = 10
): THREE.Mesh | null {
  if (points.length < 2) return null;

  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const halfW = width * 0.5;
  let distAccum = 0;

  for (let i = 0; i < points.length; i++) {
    const [e, n] = points[i];
    const x = e;
    const z = -n;

    let tx = 0;
    let tz = 0;
    if (i < points.length - 1) {
      const [ne, nn] = points[i + 1];
      tx += ne - e;
      tz += -nn - z;
    }
    if (i > 0) {
      const [pe, pn] = points[i - 1];
      tx += e - pe;
      tz += z - -pn;
      distAccum += Math.hypot(e - pe, n - pn);
    }

    const len = Math.hypot(tx, tz) || 1;
    tx /= len;
    tz /= len;
    // Perpendicular vector in XZ plane
    const px = -tz;
    const pz = tx;

    positions.push(x - px * halfW, yHeight, z - pz * halfW);
    positions.push(x + px * halfW, yHeight, z + pz * halfW);
    normals.push(0, 1, 0, 0, 1, 0);
    uvs.push(0, distAccum / uvRepeatMeters, 1, distAccum / uvRepeatMeters);

    if (i < points.length - 1) {
      const base = i * 2;
      indices.push(base, base + 1, base + 2);
      indices.push(base + 1, base + 3, base + 2);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);

  const mesh = new THREE.Mesh(geo, material);
  mesh.receiveShadow = true;
  return mesh;
}

function buildCompositeTree(
  biome: AiWorldBiome,
  foliagePalette: string[],
  scale: number,
  seed: number
): THREE.Group {
  const group = new THREE.Group();
  const trunkMat = new THREE.MeshStandardMaterial({
    color: biome === 'arctic' ? 0x3f2e21 : 0x5c4033,
    roughness: 0.92,
    metalness: 0.02,
  });
  const leafColor = foliagePalette[seed % foliagePalette.length] || '#15803d';
  const leafMat = new THREE.MeshStandardMaterial({
    color: leafColor,
    roughness: 0.85,
    metalness: 0.03,
  });

  if (biome === 'desert') {
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 3.1 * scale, 10), leafMat);
    stem.position.y = 1.55 * scale;
    stem.castShadow = true;
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.14, 1.3 * scale, 8), leafMat);
    arm.position.set(0.38 * scale, 2.0 * scale, 0);
    arm.rotation.z = -0.35;
    group.add(stem, arm);
    return group;
  }

  if (biome === 'mountain' || biome === 'arctic') {
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.22, 1.6 * scale, 8), trunkMat);
    trunk.position.y = 0.8 * scale;
    trunk.castShadow = true;
    group.add(trunk);

    for (let i = 0; i < 3; i++) {
      const cone = new THREE.Mesh(
        new THREE.ConeGeometry((1.35 - i * 0.32) * scale, (1.85 - i * 0.2) * scale, 9),
        leafMat
      );
      cone.position.y = (1.9 + i * 1.05) * scale;
      cone.castShadow = true;
      group.add(cone);
    }
    return group;
  }

  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.24, 2.3 * scale, 8), trunkMat);
  trunk.position.y = 1.15 * scale;
  trunk.castShadow = true;
  group.add(trunk);

  const crownOffsets = [
    { x: 0, y: 2.9 * scale, z: 0, r: 1.15 * scale },
    { x: 0.55 * scale, y: 2.55 * scale, z: 0.3 * scale, r: 0.82 * scale },
    { x: -0.5 * scale, y: 2.6 * scale, z: -0.35 * scale, r: 0.78 * scale },
  ];
  for (const c of crownOffsets) {
    const puff = new THREE.Mesh(new THREE.DodecahedronGeometry(c.r, 1), leafMat);
    puff.position.set(c.x, c.y, c.z);
    puff.castShadow = true;
    group.add(puff);
  }
  return group;
}

function buildStreetLamp(): THREE.Group {
  const group = new THREE.Group();
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.45, metalness: 0.75 });
  const bulbMat = new THREE.MeshStandardMaterial({
    color: 0xfef3c7,
    emissive: 0xfde68a,
    emissiveIntensity: 1.2,
    roughness: 0.2,
  });

  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 0.55, 8), poleMat);
  base.position.y = 0.275;
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.09, 4.4, 8), poleMat);
  mast.position.y = 2.4;
  mast.castShadow = true;
  const arm = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.08, 0.08), poleMat);
  arm.position.set(0.4, 4.55, 0);
  const lantern = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.12, 0.2), bulbMat);
  lantern.position.set(0.75, 4.46, 0);

  group.add(base, mast, arm, lantern);
  return group;
}

function buildCompositeLandmark(
  kind: AiLandmarkKind,
  colorHex: string,
  heightMeters: number
): THREE.Group {
  const group = new THREE.Group();
  const mainMat = new THREE.MeshStandardMaterial({
    color: colorHex,
    roughness: 0.58,
    metalness: 0.22,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    roughness: 0.35,
    metalness: 0.65,
  });

  const h = Math.max(4, heightMeters);

  if (kind === 'rock') {
    for (let i = 0; i < 4; i++) {
      const rock = new THREE.Mesh(
        new THREE.DodecahedronGeometry(h * (0.28 - i * 0.04), 0),
        mainMat
      );
      rock.position.set((i - 1.5) * 1.4, h * (0.18 - i * 0.02), (i % 2 === 0 ? 1 : -1) * 0.9);
      rock.scale.set(1.2, 1.35, 1.0);
      rock.castShadow = true;
      group.add(rock);
    }
    return group;
  }

  if (kind === 'arch' || kind === 'temple') {
    const pillarGeo = new THREE.CylinderGeometry(0.65, 0.8, h * 0.72, 10);
    const leftP = new THREE.Mesh(pillarGeo, mainMat);
    leftP.position.set(-2.6, (h * 0.72) / 2, 0);
    leftP.castShadow = true;
    const rightP = new THREE.Mesh(pillarGeo, mainMat);
    rightP.position.set(2.6, (h * 0.72) / 2, 0);
    rightP.castShadow = true;
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(7.2, 1.2, 1.9), accentMat);
    lintel.position.y = h * 0.76;
    lintel.castShadow = true;
    const crown = new THREE.Mesh(new THREE.ConeGeometry(3.8, h * 0.26, 4), mainMat);
    crown.rotation.y = Math.PI / 4;
    crown.position.y = h * 0.9;
    group.add(leftP, rightP, lintel, crown);
    return group;
  }

  if (kind === 'dome') {
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(3.8, 4.1, h * 0.48, 16), mainMat);
    drum.position.y = (h * 0.48) / 2;
    drum.castShadow = true;
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(3.75, 16, 12, 0, Math.PI * 2, 0, Math.PI / 2),
      accentMat
    );
    dome.position.y = h * 0.48;
    dome.castShadow = true;
    const spire = new THREE.Mesh(new THREE.ConeGeometry(0.35, h * 0.25, 8), accentMat);
    spire.position.y = h * 0.48 + 3.7 + (h * 0.25) / 2;
    group.add(drum, dome, spire);
    return group;
  }

  if (kind === 'dock' || kind === 'bridge') {
    const deck = new THREE.Mesh(new THREE.BoxGeometry(10, 0.65, 4.4), mainMat);
    deck.position.y = 1.6;
    deck.castShadow = true;
    group.add(deck);
    for (const sx of [-4, 0, 4]) {
      for (const sz of [-1.7, 1.7]) {
        const piling = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 3.2, 8), accentMat);
        piling.position.set(sx, 1.6, sz);
        group.add(piling);
      }
    }
    return group;
  }

  const base = new THREE.Mesh(new THREE.CylinderGeometry(2.1, 2.7, h * 0.28, 8), accentMat);
  base.position.y = (h * 0.28) / 2;
  base.castShadow = true;
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.8, h * 0.58, 8), mainMat);
  shaft.position.y = h * 0.28 + (h * 0.58) / 2;
  shaft.castShadow = true;
  const beacon = new THREE.Mesh(
    new THREE.SphereGeometry(0.85, 12, 10),
    new THREE.MeshStandardMaterial({
      color: 0xfef08a,
      emissive: 0xf59e0b,
      emissiveIntensity: 1.1,
    })
  );
  beacon.position.y = h * 0.92;
  group.add(base, shaft, beacon);
  return group;
}

function buildExtrudedBuildingFromFootprint(
  polygon: Array<[number, number]>,
  heightMeters: number,
  wallMat: THREE.Material,
  roofMat: THREE.Material
): THREE.Mesh | null {
  if (polygon.length < 3) return null;
  const shape = new THREE.Shape();
  shape.moveTo(polygon[0][0], polygon[0][1]);
  for (let i = 1; i < polygon.length; i++) {
    shape.lineTo(polygon[i][0], polygon[i][1]);
  }
  shape.closePath();

  try {
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: heightMeters,
      bevelEnabled: false,
      curveSegments: 1,
    });
    // Map (east, north, height) -> (east, height, -north)
    const mesh = new THREE.Mesh(geo, [roofMat, wallMat]);
    mesh.rotation.x = -Math.PI / 2;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  } catch {
    return null;
  }
}

function buildFlatPolygonMesh(
  polygon: Array<[number, number]>,
  yHeight: number,
  material: THREE.Material
): THREE.Mesh | null {
  if (polygon.length < 3) return null;
  const shape = new THREE.Shape();
  shape.moveTo(polygon[0][0], polygon[0][1]);
  for (let i = 1; i < polygon.length; i++) {
    shape.lineTo(polygon[i][0], polygon[i][1]);
  }
  shape.closePath();

  try {
    const geo = new THREE.ShapeGeometry(shape);
    const mesh = new THREE.Mesh(geo, material);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = yHeight;
    mesh.receiveShadow = true;
    return mesh;
  } catch {
    return null;
  }
}

function decorateMappedRoadsWithLampsAndSigns(
  mapRoads: MapRoadSegment[],
  targetGroup: THREE.Group,
  biome: AiWorldBiome,
  foliagePalette: string[]
) {
  const placedSigns = new Set<string>();
  let lampCount = 0;
  let treeCount = 0;

  for (const road of mapRoads) {
    if (road.points.length < 2) continue;
    const isMajor =
      road.highway === 'primary' ||
      road.highway === 'secondary' ||
      road.highway === 'tertiary' ||
      road.highway === 'residential';

    // Place a street sign near the midpoint of named roads
    if (road.name && !placedSigns.has(road.name) && placedSigns.size < 6) {
      placedSigns.add(road.name);
      const mid = road.points[Math.floor(road.points.length / 2)];
      const sign = buildStreetSign(road.name, '#065f46');
      sign.position.set(mid[0] + road.widthMeters * 0.52, 0, -mid[1]);
      targetGroup.add(sign);
    }

    if (!isMajor) continue;

    // Place lamps and avenue trees along the real street edges
    for (let i = 0; i < road.points.length - 1; i++) {
      const [ax, an] = road.points[i];
      const [bx, bn] = road.points[i + 1];
      const dx = bx - ax;
      const dz = -bn - -an;
      const len = Math.hypot(dx, dz);
      if (len < 12) continue;

      const px = -dz / len;
      const pz = dx / len;
      const sideOffset = road.widthMeters * 0.5 + 1.2;
      const mx = (ax + bx) * 0.5;
      const mz = (-an + -bn) * 0.5;

      if (lampCount < 24) {
        const lamp = buildStreetLamp();
        const side = lampCount % 2 === 0 ? 1 : -1;
        lamp.position.set(mx + px * sideOffset * side, 0, mz + pz * sideOffset * side);
        lamp.rotation.y = Math.atan2(dx, dz) + (side > 0 ? Math.PI * 0.5 : -Math.PI * 0.5);
        targetGroup.add(lamp);
        lampCount++;
      }

      if (treeCount < 22 && i % 2 === 0) {
        const tree = buildCompositeTree(biome, foliagePalette, 0.9, treeCount);
        const side = treeCount % 2 === 0 ? -1 : 1;
        tree.position.set(mx + px * (sideOffset + 1.8) * side, 0, mz + pz * (sideOffset + 1.8) * side);
        targetGroup.add(tree);
        treeCount++;
      }
    }
  }
}

export function buildAiWorldScene(
  blueprint: AiWorldBlueprint,
  maxAnisotropy: number
): AiWorldParts {
  const root = new THREE.Group();
  const rand = seededRand(
    Math.round(Math.abs(blueprint.originLat * 1000 + blueprint.originLng * 1000))
  );

  // 1. Atmospheric Sky Dome
  const skyTex = createSkyTexture(blueprint.skyTopHex, blueprint.skyHorizonHex, blueprint.sunColorHex);
  const skyDome = new THREE.Mesh(
    new THREE.SphereGeometry(290, 32, 20),
    new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, fog: false })
  );
  root.add(skyDome);

  // 2. Ground Terrain Plane (scrolling UV texture)
  const groundTex = createGroundTexture(
    blueprint.groundPrimaryHex,
    blueprint.groundSecondaryHex,
    maxAnisotropy
  );
  const groundMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(480, 480),
    new THREE.MeshStandardMaterial({
      map: groundTex,
      roughness: 0.94,
      metalness: 0.02,
    })
  );
  groundMesh.rotation.x = -Math.PI / 2;
  groundMesh.position.y = -0.04;
  groundMesh.receiveShadow = true;
  root.add(groundMesh);

  // 3. Real Geographic World Group anchored at (originLat, originLng)
  const mapWorldGroup = new THREE.Group();
  root.add(mapWorldGroup);

  const hasMapRoads = blueprint.mapRoads && blueprint.mapRoads.length > 0;
  const hasMapBuildings = blueprint.mapBuildings && blueprint.mapBuildings.length > 0;
  const hasRealMapGeometry = hasMapRoads || hasMapBuildings;

  const roadTex = createRoadTexture(blueprint.roadStyle, maxAnisotropy);
  const roadMat = new THREE.MeshStandardMaterial({
    map: roadTex,
    roughness: blueprint.roadStyle === 'snow' || blueprint.roadStyle === 'sand' ? 0.9 : 0.78,
    metalness: 0.04,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const sidewalkMat = new THREE.MeshStandardMaterial({
    color: 0x94a3b8,
    roughness: 0.88,
    metalness: 0.03,
  });

  // 3a. Real Parks, Woods, Beaches from Maps
  const parkMat = new THREE.MeshStandardMaterial({
    color: blueprint.foliagePalette[0] || '#15803d',
    roughness: 0.92,
    metalness: 0.02,
  });
  const beachMat = new THREE.MeshStandardMaterial({
    color: '#e5c997',
    roughness: 0.95,
    metalness: 0.01,
  });
  for (const park of blueprint.mapParks || []) {
    const mat = park.kind === 'beach' ? beachMat : parkMat;
    const mesh = buildFlatPolygonMesh(park.polygon, 0.01, mat);
    if (mesh) mapWorldGroup.add(mesh);
  }

  // 3b. Real Rivers, Lakes, Coastlines from Maps
  const waterMat = new THREE.MeshPhysicalMaterial({
    color: 0x0284c7,
    roughness: 0.14,
    metalness: 0.15,
    clearcoat: 0.9,
    transparent: true,
    opacity: 0.88,
  });
  if ((blueprint.mapWaters || []).length > 0) {
    for (const water of blueprint.mapWaters) {
      if (water.isArea) {
        const mesh = buildFlatPolygonMesh(water.points, 0.025, waterMat);
        if (mesh) mapWorldGroup.add(mesh);
      } else {
        const ribbon = buildRibbonMesh(water.points, water.widthMeters, 0.025, waterMat, 12);
        if (ribbon) mapWorldGroup.add(ribbon);
      }
    }
  } else if (blueprint.waterPresence && !hasRealMapGeometry) {
    const waterPlane = new THREE.Mesh(new THREE.PlaneGeometry(180, 420), waterMat);
    waterPlane.rotation.x = -Math.PI / 2;
    waterPlane.position.set(145, -0.005, 0);
    mapWorldGroup.add(waterPlane);
  }

  // 3c. Real Map Roads (exact polylines, widths, sidewalks & street names)
  if (hasMapRoads) {
    for (const road of blueprint.mapRoads) {
      const surfaceMat =
        road.surface.includes('dirt') || road.surface.includes('gravel') || road.highway === 'track'
          ? new THREE.MeshStandardMaterial({ color: 0x7c5d41, roughness: 0.94 })
          : roadMat;

      const isPavedStreet =
        road.highway !== 'footway' &&
        road.highway !== 'path' &&
        road.highway !== 'track' &&
        blueprint.roadStyle === 'asphalt';

      if (isPavedStreet && road.widthMeters >= 5) {
        const curbRibbon = buildRibbonMesh(road.points, road.widthMeters + 2.4, 0.032, sidewalkMat, 8);
        if (curbRibbon) mapWorldGroup.add(curbRibbon);
      }

      const roadRibbon = buildRibbonMesh(road.points, road.widthMeters, 0.055, surfaceMat, 9);
      if (roadRibbon) mapWorldGroup.add(roadRibbon);
    }

    decorateMappedRoadsWithLampsAndSigns(
      blueprint.mapRoads,
      mapWorldGroup,
      blueprint.biome,
      blueprint.foliagePalette
    );
  } else if (blueprint.roadStyle !== 'none') {
    // Unmapped wilderness: orient a single natural road/trail along suggestedHeading
    const fallbackRoadPts: Array<[number, number]> = [
      [Math.sin((blueprint.suggestedHeading * Math.PI) / 180) * -210, Math.cos((blueprint.suggestedHeading * Math.PI) / 180) * -210],
      [Math.sin((blueprint.suggestedHeading * Math.PI) / 180) * 210, Math.cos((blueprint.suggestedHeading * Math.PI) / 180) * 210],
    ];
    const trail = buildRibbonMesh(fallbackRoadPts, blueprint.roadWidth, 0.04, roadMat, 10);
    if (trail) mapWorldGroup.add(trail);
  }

  // 3d. Real Extruded Building Footprints from Maps
  const wallMaterials: THREE.MeshStandardMaterial[] = [];
  const roofMaterials: THREE.MeshStandardMaterial[] = [];
  for (let i = 0; i < 4; i++) {
    const wallHex = blueprint.buildingPalette[i % blueprint.buildingPalette.length] || '#64748b';
    const roofHex = blueprint.roofPalette[i % blueprint.roofPalette.length] || '#334155';
    const wallTex = createArchitecturalWallTexture(wallHex, roofHex, i % 2 === 0, i + 21);
    wallMaterials.push(
      new THREE.MeshStandardMaterial({
        map: wallTex,
        roughness: 0.65,
        metalness: 0.14,
      })
    );
    roofMaterials.push(
      new THREE.MeshStandardMaterial({
        color: roofHex,
        roughness: 0.82,
        metalness: 0.08,
      })
    );
  }

  if (hasMapBuildings) {
    blueprint.mapBuildings.forEach((bldg, idx) => {
      const mIdx = idx % wallMaterials.length;
      const mesh = buildExtrudedBuildingFromFootprint(
        bldg.polygon,
        bldg.heightMeters,
        wallMaterials[mIdx],
        roofMaterials[mIdx]
      );
      if (mesh) {
        mapWorldGroup.add(mesh);
      }
      if (bldg.name && bldg.polygon.length > 0) {
        const sign = buildStreetSign(bldg.name, '#1e3a8a');
        sign.position.set(bldg.polygon[0][0], 0.5, -bldg.polygon[0][1]);
        mapWorldGroup.add(sign);
      }
    });
  }

  // 3e. Real Map POIs & Google Maps Grounding Landmarks
  for (const poi of (blueprint.mapPois || []).slice(0, 10)) {
    const sign = buildStreetSign(poi.name, '#0f172a');
    sign.position.set(poi.offsetEast, 0, -poi.offsetNorth);
    mapWorldGroup.add(sign);
  }

  for (const lm of blueprint.landmarks) {
    const mesh = buildCompositeLandmark(lm.kind, lm.colorHex, lm.heightMeters);
    mesh.position.set(lm.offsetEast, 0, -lm.offsetNorth);
    mapWorldGroup.add(mesh);
  }

  // 4. Only populate procedural trees/wilderness scatter if no mapped urban buildings exist
  const scrollingProps: ScrollingProp[] = [];
  if (!hasRealMapGeometry) {
    const treeCount = Math.round(10 + blueprint.treeDensity * 34);
    for (let i = 0; i < treeCount; i++) {
      const tx = (rand() - 0.5) * WRAP_SPAN;
      const tz = (rand() - 0.5) * WRAP_SPAN;
      if (Math.hypot(tx, tz) < 12) continue;
      const tree = buildCompositeTree(
        blueprint.biome,
        blueprint.foliagePalette,
        0.85 + rand() * 0.45,
        i
      );
      tree.position.set(tx, 0, tz);
      root.add(tree);
      scrollingProps.push({ obj: tree, baseX: tx, baseZ: tz });
    }
  }

  return {
    root,
    skyDome,
    groundMesh,
    groundTex,
    mapWorldGroup,
    scrollingProps,
    roadTex,
    blueprint,
  };
}

export function updateAiWorldTransform(
  parts: AiWorldParts,
  playerLat: number,
  playerLng: number
): void {
  const { x: originOffsetX, z: originOffsetZ } = latLngToLocalMeters(
    playerLat,
    playerLng,
    parts.blueprint.originLat,
    parts.blueprint.originLng
  );

  // Move the entire real-map road, building, park, water, and landmark scene relative to player
  parts.mapWorldGroup.position.set(originOffsetX, 0, originOffsetZ);
  parts.groundTex.offset.set(-originOffsetX / 12.35, originOffsetZ / 12.35);

  for (const p of parts.scrollingProps) {
    p.obj.position.x = wrapOffset(p.baseX + originOffsetX, WRAP_SPAN);
    p.obj.position.z = wrapOffset(p.baseZ + originOffsetZ, WRAP_SPAN);
  }
}
