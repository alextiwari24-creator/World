import * as THREE from 'three';
import type { AiLandmarkKind, AiRoadStyle, AiWorldBiome, AiWorldBlueprint } from '../types/game';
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
  roadNS: THREE.Mesh;
  roadEW: THREE.Mesh;
  roadTex: THREE.CanvasTexture;
  scrollingProps: ScrollingProp[];
  landmarkGroup: THREE.Group;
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
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, topHex);
  grad.addColorStop(0.55, horizonHex);
  grad.addColorStop(1, horizonHex);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 256);

  // Soft sunlit glow near horizon
  const sunGrad = ctx.createRadialGradient(360, 118, 6, 360, 118, 120);
  sunGrad.addColorStop(0, sunHex);
  sunGrad.addColorStop(0.25, `${sunHex}66`);
  sunGrad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = sunGrad;
  ctx.fillRect(0, 0, 512, 256);

  // Wispy procedural cloud bands
  ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
  for (let i = 0; i < 18; i++) {
    const cx = (i * 53 + 20) % 512;
    const cy = 54 + ((i * 19) % 62);
    const rx = 28 + (i % 4) * 14;
    const ry = 7 + (i % 3) * 4;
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
  for (let i = 0; i < 420; i++) {
    const x = rand() * 256;
    const y = rand() * 256;
    const r = 2 + rand() * 10;
    ctx.globalAlpha = 0.14 + rand() * 0.22;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(34, 34);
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
    ctx.fillStyle = style === 'sand' ? '#d4b483' : '#7c5d41';
    ctx.fillRect(0, 0, 256, 256);
    const rand = seededRand(99);
    for (let i = 0; i < 360; i++) {
      ctx.fillStyle = rand() > 0.5 ? 'rgba(0,0,0,0.08)' : 'rgba(255,255,255,0.08)';
      ctx.fillRect(rand() * 256, rand() * 256, 4 + rand() * 8, 2 + rand() * 5);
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
    // Realistic asphalt with lane edges + dashed centerline
    ctx.fillStyle = '#1e242e';
    ctx.fillRect(0, 0, 256, 256);
    const rand = seededRand(77);
    for (let i = 0; i < 500; i++) {
      const v = 24 + Math.floor(rand() * 28);
      ctx.fillStyle = `rgb(${v},${v + 2},${v + 6})`;
      ctx.fillRect(rand() * 256, rand() * 256, 2, 2);
    }
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(10, 0, 5, 256);
    ctx.fillRect(241, 0, 5, 256);
    ctx.fillStyle = '#fbbf24';
    for (let y = 12; y < 256; y += 64) {
      ctx.fillRect(124, y, 8, 34);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 24);
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function createFacadeTexture(baseHex: string, roofHex: string, seed: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 128, 256);

  const rand = seededRand(seed);
  // Subtle horizontal floor ledges
  ctx.fillStyle = roofHex;
  for (let y = 0; y < 256; y += 32) {
    ctx.fillRect(0, y, 128, 3);
  }

  // Realistic window grid
  for (let y = 8; y < 248; y += 32) {
    for (let x = 10; x < 118; x += 22) {
      const lit = rand() > 0.72;
      ctx.fillStyle = lit ? '#fde68a' : '#1e293b';
      ctx.fillRect(x, y, 14, 18);
      ctx.fillStyle = 'rgba(255,255,255,0.18)';
      ctx.fillRect(x + 1, y + 1, 5, 16);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildCompositeBuilding(
  width: number,
  depth: number,
  height: number,
  wallHex: string,
  roofHex: string,
  seed: number
): THREE.Group {
  const group = new THREE.Group();
  const facadeTex = createFacadeTexture(wallHex, roofHex, seed);

  const plinthMat = new THREE.MeshStandardMaterial({
    color: roofHex,
    roughness: 0.78,
    metalness: 0.12,
  });
  const wallMat = new THREE.MeshStandardMaterial({
    map: facadeTex,
    roughness: 0.62,
    metalness: 0.18,
  });
  const glassTrimMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    roughness: 0.25,
    metalness: 0.7,
  });

  // 1. Ground plinth
  const plinthH = Math.min(3.2, height * 0.22);
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(width + 0.4, plinthH, depth + 0.4), plinthMat);
  plinth.position.y = plinthH / 2;
  plinth.castShadow = true;
  plinth.receiveShadow = true;
  group.add(plinth);

  // 2. Main architectural shaft
  const bodyH = Math.max(2, height - plinthH);
  const body = new THREE.Mesh(new THREE.BoxGeometry(width, bodyH, depth), wallMat);
  body.position.y = plinthH + bodyH / 2;
  body.castShadow = true;
  body.receiveShadow = true;
  group.add(body);

  // 3. Cornice + rooftop crown
  const cornice = new THREE.Mesh(
    new THREE.BoxGeometry(width + 0.55, 0.45, depth + 0.55),
    plinthMat
  );
  cornice.position.y = height + 0.2;
  group.add(cornice);

  const penthouse = new THREE.Mesh(
    new THREE.BoxGeometry(width * 0.52, Math.min(2.6, height * 0.16), depth * 0.52),
    glassTrimMat
  );
  penthouse.position.y = height + Math.min(2.6, height * 0.16) / 2 + 0.35;
  group.add(penthouse);

  return group;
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
    // Desert saguaro cactus / scrub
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
    // Tiered alpine pine tree (trunk + 3 cones)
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

  // Broadleaf / Palm city street tree (trunk + 3 layered foliage clusters)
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

  // Default: 'tower' or 'billboard'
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

export function buildAiWorldScene(
  blueprint: AiWorldBlueprint,
  maxAnisotropy: number
): AiWorldParts {
  const root = new THREE.Group();
  const rand = seededRand(
    Math.round(Math.abs(blueprint.originLat * 1000 + blueprint.originLng * 1000))
  );

  // 1. Procedural Sky Dome with sun & clouds
  const skyTex = createSkyTexture(blueprint.skyTopHex, blueprint.skyHorizonHex, blueprint.sunColorHex);
  const skyDome = new THREE.Mesh(
    new THREE.SphereGeometry(280, 32, 20),
    new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, fog: false })
  );
  root.add(skyDome);

  // 2. Ground Plane (scrolling UV texture)
  const groundTex = createGroundTexture(
    blueprint.groundPrimaryHex,
    blueprint.groundSecondaryHex,
    maxAnisotropy
  );
  const groundMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(420, 420),
    new THREE.MeshStandardMaterial({
      map: groundTex,
      roughness: 0.94,
      metalness: 0.02,
    })
  );
  groundMesh.rotation.x = -Math.PI / 2;
  groundMesh.position.y = -0.02;
  groundMesh.receiveShadow = true;
  root.add(groundMesh);

  // 3. Optional Coastal / Lake Water Strip along eastern horizon
  if (blueprint.waterPresence) {
    const waterMat = new THREE.MeshPhysicalMaterial({
      color: 0x0284c7,
      roughness: 0.14,
      metalness: 0.15,
      clearcoat: 0.9,
      transparent: true,
      opacity: 0.88,
    });
    const waterPlane = new THREE.Mesh(new THREE.PlaneGeometry(180, 420), waterMat);
    waterPlane.rotation.x = -Math.PI / 2;
    waterPlane.position.set(145, -0.005, 0);
    root.add(waterPlane);
  }

  // 4. Endless Cross-Street Road & Sidewalk Grid
  const roadTex = createRoadTexture(blueprint.roadStyle, maxAnisotropy);
  const roadMat = new THREE.MeshStandardMaterial({
    map: roadTex,
    roughness: blueprint.roadStyle === 'snow' || blueprint.roadStyle === 'sand' ? 0.9 : 0.78,
    metalness: 0.04,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });

  const rWidth = blueprint.roadStyle === 'none' ? 4.5 : blueprint.roadWidth;
  const roadNS = new THREE.Mesh(new THREE.PlaneGeometry(rWidth, 420), roadMat);
  roadNS.rotation.x = -Math.PI / 2;
  roadNS.position.y = 0.006;
  roadNS.receiveShadow = true;
  if (blueprint.roadStyle === 'none') roadNS.visible = false;

  const roadEW = new THREE.Mesh(new THREE.PlaneGeometry(rWidth, 420), roadMat);
  roadEW.rotation.x = -Math.PI / 2;
  roadEW.rotation.z = Math.PI / 2;
  roadEW.position.y = 0.009;
  roadEW.receiveShadow = true;
  if (blueprint.roadStyle === 'none') roadEW.visible = false;

  root.add(roadNS, roadEW);

  // 5. Scrolling Neighborhood Blocks (Buildings, Trees, Streetlamps) wrapping around player
  const scrollingProps: ScrollingProp[] = [];
  const blockCount = Math.round(6 + blueprint.buildingDensity * 22);
  const safeLaneHalf = rWidth * 0.5 + 7.5;

  for (let i = 0; i < blockCount; i++) {
    const bx = (rand() - 0.5) * WRAP_SPAN;
    const bz = (rand() - 0.5) * WRAP_SPAN;
    // Keep clear of main NS/EW roads so vehicles & player always drive freely
    if (Math.abs(bx) < safeLaneHalf || Math.abs(bz) < safeLaneHalf) continue;

    const w = 8 + rand() * 10;
    const d = 8 + rand() * 10;
    const h =
      blueprint.biome === 'urban'
        ? 14 + rand() * 34
        : blueprint.biome === 'suburban' || blueprint.biome === 'historic'
          ? 6 + rand() * 11
          : 4 + rand() * 6;
    const wallHex = blueprint.buildingPalette[i % blueprint.buildingPalette.length] || '#64748b';
    const roofHex = blueprint.roofPalette[i % blueprint.roofPalette.length] || '#334155';

    const bldg = buildCompositeBuilding(w, d, h, wallHex, roofHex, i + 11);
    bldg.position.set(bx, 0, bz);
    root.add(bldg);
    scrollingProps.push({ obj: bldg, baseX: bx, baseZ: bz });
  }

  // Trees & foliage
  const treeCount = Math.round(8 + blueprint.treeDensity * 36);
  for (let i = 0; i < treeCount; i++) {
    const tx = (rand() - 0.5) * WRAP_SPAN;
    const tz = (rand() - 0.5) * WRAP_SPAN;
    if (Math.abs(tx) < rWidth * 0.5 + 2.2 || Math.abs(tz) < rWidth * 0.5 + 2.2) continue;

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

  // Streetlamps along NS road curb
  if (blueprint.roadStyle === 'asphalt' || blueprint.roadStyle === 'cobble' || blueprint.roadStyle === 'boardwalk') {
    for (let z = -WRAP_SPAN / 2 + 12; z < WRAP_SPAN / 2; z += 24) {
      for (const side of [-1, 1] as const) {
        if (Math.abs(z) < rWidth * 0.5 + 3) continue;
        const lamp = buildStreetLamp();
        const lx = side * (rWidth * 0.5 + 1.15);
        lamp.rotation.y = side === -1 ? 0 : Math.PI;
        lamp.position.set(lx, 0, z);
        root.add(lamp);
        scrollingProps.push({ obj: lamp, baseX: lx, baseZ: z });
      }
    }
  }

  // 6. Real-Coordinate Landmarks suggested by Gemini for this specific location
  const landmarkGroup = new THREE.Group();
  for (const lm of blueprint.landmarks) {
    const mesh = buildCompositeLandmark(lm.kind, lm.colorHex, lm.heightMeters);
    mesh.position.set(lm.offsetEast, 0, -lm.offsetNorth);
    landmarkGroup.add(mesh);
  }
  root.add(landmarkGroup);

  return {
    root,
    skyDome,
    groundMesh,
    groundTex,
    roadNS,
    roadEW,
    roadTex,
    scrollingProps,
    landmarkGroup,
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

  // Landmarks live at their true geographic positions relative to originLat/originLng
  parts.landmarkGroup.position.set(originOffsetX, 0, originOffsetZ);

  // Ground & road UVs scroll seamlessly beneath player boots/tires
  parts.groundTex.offset.set(-originOffsetX / 12.35, originOffsetZ / 12.35);
  parts.roadTex.offset.set(0, originOffsetZ / 17.5);
  parts.roadNS.position.x = wrapOffset(originOffsetX, WRAP_SPAN);
  parts.roadEW.position.z = wrapOffset(originOffsetZ, WRAP_SPAN);

  // Wrap city blocks, trees, and lamps cleanly around player so avenues never run out
  for (const p of parts.scrollingProps) {
    p.obj.position.x = wrapOffset(p.baseX + originOffsetX, WRAP_SPAN);
    p.obj.position.z = wrapOffset(p.baseZ + originOffsetZ, WRAP_SPAN);
  }
}
