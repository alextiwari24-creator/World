import * as THREE from 'three';
import type { HairStyle, PlayerAction, VehicleKind } from '../types/game';

export interface CharacterAppearance {
  primaryColorHex: string;
  accentColorHex: string;
  skinTone?: string;
  hairColor?: string;
  hairStyle?: HairStyle;
  pantsColor?: string;
  labelName?: string;
}

export interface CharacterParts {
  root: THREE.Group;
  hips: THREE.Group;
  torsoGroup: THREE.Group;
  head: THREE.Group;
  leftArm: THREE.Group;
  leftForearm: THREE.Group;
  rightArm: THREE.Group;
  rightForearm: THREE.Group;
  leftLeg: THREE.Group;
  leftShin: THREE.Group;
  rightLeg: THREE.Group;
  rightShin: THREE.Group;
  shadow: THREE.Mesh;
  phase: number;
  prevAltitude: number;
  landSquash: number;
  labelSprite?: THREE.Sprite;
}

// ---------------------------------------------------------------------------
// Procedural Realistic Micro-Textures (generated once, shared globally)
// ---------------------------------------------------------------------------

interface SharedTextures {
  shadowTex: THREE.CanvasTexture;
  fabricBumpTex: THREE.CanvasTexture;
  denimBumpTex: THREE.CanvasTexture;
}

let cachedTextures: SharedTextures | null = null;

function createRadialShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.86)');
  grad.addColorStop(0.32, 'rgba(0, 0, 0, 0.52)');
  grad.addColorStop(0.68, 'rgba(0, 0, 0, 0.16)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createClothWeaveTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, 64, 64);
  for (let y = 0; y < 64; y += 2) {
    for (let x = 0; x < 64; x += 2) {
      const weave = ((x + y) & 2) === 0 ? 142 : 116;
      const noise = ((x * 29 + y * 73) % 15) - 7;
      const v = Math.max(85, Math.min(185, weave + noise));
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.fillRect(x, y, 2, 2);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(5, 5);
  return tex;
}

function createDenimTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#787878';
  ctx.fillRect(0, 0, 64, 64);
  for (let y = 0; y < 64; y += 2) {
    for (let x = 0; x < 64; x += 2) {
      const twill = ((x + y * 2) % 6) === 0 ? 156 : 112;
      ctx.fillStyle = `rgb(${twill},${twill},${twill})`;
      ctx.fillRect(x, y, 2, 2);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 6);
  return tex;
}

export function getSharedShadowTexture(): THREE.CanvasTexture {
  return getSharedTextures().shadowTex;
}

function getSharedTextures(): SharedTextures {
  if (!cachedTextures) {
    cachedTextures = {
      shadowTex: createRadialShadowTexture(),
      fabricBumpTex: createClothWeaveTexture(),
      denimBumpTex: createDenimTexture(),
    };
  }
  return cachedTextures;
}

// ---------------------------------------------------------------------------
// Shared Pooled Geometries (human anatomy + casual street clothing)
// ---------------------------------------------------------------------------

function markShared<T extends THREE.BufferGeometry>(geo: T): T {
  geo.userData.shared = true;
  return geo;
}

interface SharedGeoPool {
  pelvis: THREE.BoxGeometry;
  waistBelt: THREE.CylinderGeometry;
  torsoTee: THREE.CapsuleGeometry;
  jacketBody: THREE.BoxGeometry;
  jacketCollar: THREE.CylinderGeometry;
  zipperStripe: THREE.BoxGeometry;
  backpack: THREE.BoxGeometry;
  backpackPocket: THREE.BoxGeometry;
  neck: THREE.CylinderGeometry;
  cranium: THREE.SphereGeometry;
  jaw: THREE.BoxGeometry;
  nose: THREE.BoxGeometry;
  ear: THREE.SphereGeometry;
  eyeSclera: THREE.SphereGeometry;
  eyePupil: THREE.SphereGeometry;
  brow: THREE.BoxGeometry;
  lips: THREE.BoxGeometry;
  hairCap: THREE.SphereGeometry;
  hairFrontSweep: THREE.BoxGeometry;
  hairSpike: THREE.ConeGeometry;
  hairBun: THREE.SphereGeometry;
  shoulderSleeve: THREE.SphereGeometry;
  upperArm: THREE.CapsuleGeometry;
  forearm: THREE.CapsuleGeometry;
  wrist: THREE.CylinderGeometry;
  handPalm: THREE.BoxGeometry;
  thigh: THREE.CapsuleGeometry;
  shin: THREE.CapsuleGeometry;
  sneakerUpper: THREE.BoxGeometry;
  sneakerToe: THREE.SphereGeometry;
  sneakerSole: THREE.BoxGeometry;
  shadow: THREE.PlaneGeometry;
  crystal: THREE.OctahedronGeometry;
  ring: THREE.TorusGeometry;
  baseRing: THREE.RingGeometry;
  beam: THREE.CylinderGeometry;
}

let sharedGeoPool: SharedGeoPool | null = null;

function getSharedGeo(): SharedGeoPool {
  if (!sharedGeoPool) {
    sharedGeoPool = {
      pelvis: markShared(new THREE.BoxGeometry(0.35, 0.14, 0.22)),
      waistBelt: markShared(new THREE.CylinderGeometry(0.19, 0.195, 0.055, 14)),
      torsoTee: markShared(new THREE.CapsuleGeometry(0.175, 0.27, 6, 14)),
      jacketBody: markShared(new THREE.BoxGeometry(0.39, 0.38, 0.25)),
      jacketCollar: markShared(new THREE.CylinderGeometry(0.12, 0.14, 0.065, 14, 1, true)),
      zipperStripe: markShared(new THREE.BoxGeometry(0.032, 0.36, 0.015)),
      backpack: markShared(new THREE.BoxGeometry(0.27, 0.35, 0.12)),
      backpackPocket: markShared(new THREE.BoxGeometry(0.22, 0.16, 0.04)),
      neck: markShared(new THREE.CylinderGeometry(0.058, 0.068, 0.11, 12)),
      cranium: markShared(new THREE.SphereGeometry(0.122, 18, 16)),
      jaw: markShared(new THREE.BoxGeometry(0.145, 0.105, 0.14)),
      nose: markShared(new THREE.BoxGeometry(0.026, 0.044, 0.036)),
      ear: markShared(new THREE.SphereGeometry(0.028, 8, 8)),
      eyeSclera: markShared(new THREE.SphereGeometry(0.018, 8, 8)),
      eyePupil: markShared(new THREE.SphereGeometry(0.01, 8, 8)),
      brow: markShared(new THREE.BoxGeometry(0.036, 0.011, 0.014)),
      lips: markShared(new THREE.BoxGeometry(0.052, 0.013, 0.015)),
      hairCap: markShared(new THREE.SphereGeometry(0.129, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.62)),
      hairFrontSweep: markShared(new THREE.BoxGeometry(0.19, 0.058, 0.11)),
      hairSpike: markShared(new THREE.ConeGeometry(0.035, 0.085, 6)),
      hairBun: markShared(new THREE.SphereGeometry(0.062, 12, 10)),
      shoulderSleeve: markShared(new THREE.SphereGeometry(0.082, 10, 8)),
      upperArm: markShared(new THREE.CapsuleGeometry(0.058, 0.2, 6, 10)),
      forearm: markShared(new THREE.CapsuleGeometry(0.048, 0.2, 6, 10)),
      wrist: markShared(new THREE.CylinderGeometry(0.036, 0.04, 0.05, 8)),
      handPalm: markShared(new THREE.BoxGeometry(0.072, 0.095, 0.05)),
      thigh: markShared(new THREE.CapsuleGeometry(0.08, 0.25, 6, 12)),
      shin: markShared(new THREE.CapsuleGeometry(0.063, 0.27, 6, 12)),
      sneakerUpper: markShared(new THREE.BoxGeometry(0.122, 0.095, 0.22)),
      sneakerToe: markShared(new THREE.SphereGeometry(0.061, 10, 8)),
      sneakerSole: markShared(new THREE.BoxGeometry(0.132, 0.03, 0.255)),
      shadow: markShared(new THREE.PlaneGeometry(1.35, 1.35)),
      crystal: markShared(new THREE.OctahedronGeometry(0.5, 0)),
      ring: markShared(new THREE.TorusGeometry(0.75, 0.045, 10, 28)),
      baseRing: markShared(new THREE.RingGeometry(0.85, 1.08, 28)),
      beam: markShared(new THREE.CylinderGeometry(0.16, 0.4, 7.5, 14, 1, true)),
    };
  }
  return sharedGeoPool;
}

function createNameLabelSprite(name: string, accentHex: string): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 320;
  canvas.height = 72;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 320, 72);

  ctx.fillStyle = 'rgba(9, 14, 26, 0.84)';
  ctx.beginPath();
  ctx.roundRect(18, 12, 284, 48, 12);
  ctx.fill();

  ctx.strokeStyle = accentHex;
  ctx.lineWidth = 2.5;
  ctx.stroke();

  ctx.fillStyle = '#f8fafc';
  ctx.font = '700 24px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(name.slice(0, 16), 160, 37);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(1.75, 0.4, 1);
  sprite.position.set(0, 2.08, 0);
  return sprite;
}

export function buildCharacterRig(opts: CharacterAppearance): CharacterParts {
  const root = new THREE.Group();
  const textures = getSharedTextures();
  const geo = getSharedGeo();

  const skinColor = new THREE.Color(opts.skinTone || '#d9a077');
  const hairColor = new THREE.Color(opts.hairColor || '#1e1916');
  const hairStyle: HairStyle = opts.hairStyle || 'fade';

  const skinMat = new THREE.MeshStandardMaterial({
    color: skinColor,
    roughness: 0.68,
    metalness: 0.02,
  });

  const lipColor = skinColor.clone().multiplyScalar(0.78);
  lipColor.r = Math.min(1, lipColor.r + 0.08);
  const lipMat = new THREE.MeshStandardMaterial({
    color: lipColor,
    roughness: 0.65,
    metalness: 0.02,
  });

  const hairMat = new THREE.MeshStandardMaterial({
    color: hairColor,
    roughness: 0.84,
    metalness: 0.05,
  });

  const scleraMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    roughness: 0.3,
    metalness: 0.0,
  });

  const pupilMat = new THREE.MeshStandardMaterial({
    color: 0x111827,
    roughness: 0.2,
    metalness: 0.1,
  });

  const jacketMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(opts.primaryColorHex),
    roughness: 0.78,
    metalness: 0.06,
    bumpMap: textures.fabricBumpTex,
    bumpScale: 0.015,
  });

  const teeMat = new THREE.MeshStandardMaterial({
    color: 0xf1f5f9,
    roughness: 0.85,
    metalness: 0.02,
    bumpMap: textures.fabricBumpTex,
    bumpScale: 0.01,
  });

  const accentMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(opts.accentColorHex),
    roughness: 0.52,
    metalness: 0.18,
  });

  const pantsMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(opts.pantsColor || '#1e293b'),
    roughness: 0.88,
    metalness: 0.03,
    bumpMap: textures.denimBumpTex,
    bumpScale: 0.018,
  });

  const beltMat = new THREE.MeshStandardMaterial({
    color: 0x18181b,
    roughness: 0.55,
    metalness: 0.18,
  });

  const packMat = new THREE.MeshStandardMaterial({
    color: 0x27272a,
    roughness: 0.84,
    metalness: 0.06,
    bumpMap: textures.fabricBumpTex,
    bumpScale: 0.014,
  });

  const sneakerMat = new THREE.MeshStandardMaterial({
    color: 0x18181b,
    roughness: 0.72,
    metalness: 0.08,
  });

  const soleMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    roughness: 0.82,
    metalness: 0.04,
  });

  // Hips root (y = 0.90m -> sole bottom cleanly at y = 0.00m)
  const hips = new THREE.Group();
  hips.position.set(0, 0.9, 0);
  root.add(hips);

  const pelvis = new THREE.Mesh(geo.pelvis, pantsMat);
  pelvis.castShadow = true;
  hips.add(pelvis);

  const belt = new THREE.Mesh(geo.waistBelt, beltMat);
  belt.position.set(0, 0.065, 0);
  hips.add(belt);

  // Upper Torso (Casual Street Jacket over White Tee)
  const torsoGroup = new THREE.Group();
  torsoGroup.position.set(0, 0.09, 0);
  hips.add(torsoGroup);

  const tee = new THREE.Mesh(geo.torsoTee, teeMat);
  tee.position.set(0, 0.25, 0);
  tee.scale.set(1.02, 1, 0.72);
  tee.castShadow = true;
  torsoGroup.add(tee);

  const jacket = new THREE.Mesh(geo.jacketBody, jacketMat);
  jacket.position.set(0, 0.26, 0.008);
  jacket.castShadow = true;
  torsoGroup.add(jacket);

  const collar = new THREE.Mesh(geo.jacketCollar, jacketMat);
  collar.position.set(0, 0.46, 0);
  torsoGroup.add(collar);

  // Front zipper / shirt stripe facing -Z
  const zipper = new THREE.Mesh(geo.zipperStripe, accentMat);
  zipper.position.set(0, 0.26, -0.121);
  torsoGroup.add(zipper);

  // Sleek casual street backpack (zero thrusters)
  const pack = new THREE.Mesh(geo.backpack, packMat);
  pack.position.set(0, 0.27, 0.185);
  pack.castShadow = true;
  torsoGroup.add(pack);

  const packPocket = new THREE.Mesh(geo.backpackPocket, accentMat);
  packPocket.position.set(0, 0.2, 0.25);
  torsoGroup.add(packPocket);

  // Human Head (Neck + Cranium + Jaw + Nose + Ears + Eyes + Hair)
  const head = new THREE.Group();
  head.position.set(0, 0.49, 0);
  torsoGroup.add(head);

  const neck = new THREE.Mesh(geo.neck, skinMat);
  neck.position.set(0, 0.045, 0);
  neck.castShadow = true;
  head.add(neck);

  const cranium = new THREE.Mesh(geo.cranium, skinMat);
  cranium.position.set(0, 0.205, 0.005);
  cranium.scale.set(0.92, 1.06, 1.02);
  cranium.castShadow = true;
  head.add(cranium);

  const jaw = new THREE.Mesh(geo.jaw, skinMat);
  jaw.position.set(0, 0.135, -0.015);
  jaw.scale.set(0.86, 0.92, 0.92);
  jaw.castShadow = true;
  head.add(jaw);

  // Ears
  const earL = new THREE.Mesh(geo.ear, skinMat);
  earL.scale.set(0.65, 1.25, 0.85);
  earL.position.set(-0.112, 0.195, 0.01);
  const earR = new THREE.Mesh(geo.ear, skinMat);
  earR.scale.set(0.65, 1.25, 0.85);
  earR.position.set(0.112, 0.195, 0.01);
  head.add(earL, earR);

  // Facial features facing -Z
  const nose = new THREE.Mesh(geo.nose, skinMat);
  nose.position.set(0, 0.18, -0.118);
  nose.rotation.x = 0.15;
  head.add(nose);

  const lips = new THREE.Mesh(geo.lips, lipMat);
  lips.position.set(0, 0.128, -0.102);
  head.add(lips);

  for (const side of [-1, 1] as const) {
    const sclera = new THREE.Mesh(geo.eyeSclera, scleraMat);
    sclera.scale.set(1.2, 0.9, 0.7);
    sclera.position.set(side * 0.042, 0.205, -0.106);
    head.add(sclera);

    const pupil = new THREE.Mesh(geo.eyePupil, pupilMat);
    pupil.position.set(side * 0.042, 0.205, -0.115);
    head.add(pupil);

    const brow = new THREE.Mesh(geo.brow, hairMat);
    brow.position.set(side * 0.042, 0.23, -0.108);
    brow.rotation.z = side * -0.06;
    head.add(brow);
  }

  // Natural Hair Styles
  const hairCap = new THREE.Mesh(geo.hairCap, hairMat);
  hairCap.position.set(0, 0.218, 0.014);
  hairCap.scale.set(0.95, 1.02, 1.05);
  hairCap.rotation.x = 0.18;
  hairCap.castShadow = true;
  head.add(hairCap);

  if (hairStyle === 'fade') {
    const front = new THREE.Mesh(geo.hairFrontSweep, hairMat);
    front.position.set(0, 0.305, -0.025);
    front.rotation.x = -0.18;
    head.add(front);
  } else if (hairStyle === 'spiky') {
    for (let i = -2; i <= 2; i++) {
      const spike = new THREE.Mesh(geo.hairSpike, hairMat);
      spike.position.set(i * 0.036, 0.34, -0.02 + Math.abs(i) * 0.018);
      spike.rotation.x = -0.22;
      spike.rotation.z = -i * 0.14;
      head.add(spike);
    }
  } else if (hairStyle === 'bun') {
    const bun = new THREE.Mesh(geo.hairBun, hairMat);
    bun.position.set(0, 0.29, 0.135);
    bun.castShadow = true;
    head.add(bun);
  } else {
    // 'crop'
    const cropTop = new THREE.Mesh(geo.hairFrontSweep, hairMat);
    cropTop.scale.set(0.95, 0.72, 1.15);
    cropTop.position.set(0, 0.312, -0.01);
    head.add(cropTop);
  }

  // 2-Segment Articulated Arms (Jacket Sleeve + Bare Forearm/Wrist + Human Hand)
  const makeArm = (side: -1 | 1): { arm: THREE.Group; forearm: THREE.Group } => {
    const arm = new THREE.Group();
    arm.position.set(side * 0.24, 0.42, 0);

    const shoulder = new THREE.Mesh(geo.shoulderSleeve, jacketMat);
    shoulder.position.set(side * 0.015, -0.01, 0);
    shoulder.castShadow = true;
    arm.add(shoulder);

    const upper = new THREE.Mesh(geo.upperArm, jacketMat);
    upper.position.set(side * 0.015, -0.145, 0);
    upper.castShadow = true;
    arm.add(upper);

    const forearm = new THREE.Group();
    forearm.position.set(side * 0.015, -0.28, 0);
    arm.add(forearm);

    const lower = new THREE.Mesh(geo.forearm, jacketMat);
    lower.position.set(0, -0.13, 0);
    lower.castShadow = true;
    forearm.add(lower);

    const wrist = new THREE.Mesh(geo.wrist, skinMat);
    wrist.position.set(0, -0.245, 0);
    forearm.add(wrist);

    const hand = new THREE.Mesh(geo.handPalm, skinMat);
    hand.position.set(0, -0.295, -0.008);
    hand.castShadow = true;
    forearm.add(hand);

    return { arm, forearm };
  };

  const leftArmRig = makeArm(-1);
  const rightArmRig = makeArm(1);
  torsoGroup.add(leftArmRig.arm, rightArmRig.arm);

  // 2-Segment Articulated Legs (Denim/Cargo Pants + Two-Tone Street Sneakers touching y = 0)
  const makeLeg = (side: -1 | 1): { leg: THREE.Group; shin: THREE.Group } => {
    const leg = new THREE.Group();
    leg.position.set(side * 0.115, -0.03, 0);

    const thigh = new THREE.Mesh(geo.thigh, pantsMat);
    thigh.position.set(0, -0.205, 0);
    thigh.castShadow = true;
    leg.add(thigh);

    const shin = new THREE.Group();
    shin.position.set(0, -0.41, 0);
    leg.add(shin);

    const calf = new THREE.Mesh(geo.shin, pantsMat);
    calf.position.set(0, -0.195, 0);
    calf.castShadow = true;
    shin.add(calf);

    const sneaker = new THREE.Mesh(geo.sneakerUpper, sneakerMat);
    sneaker.position.set(0, -0.395, -0.045);
    sneaker.castShadow = true;
    shin.add(sneaker);

    const toe = new THREE.Mesh(geo.sneakerToe, accentMat);
    toe.scale.set(1, 0.72, 1.05);
    toe.position.set(0, -0.405, -0.135);
    shin.add(toe);

    const sole = new THREE.Mesh(geo.sneakerSole, soleMat);
    sole.position.set(0, -0.445, -0.052);
    shin.add(sole);

    return { leg, shin };
  };

  const leftLegRig = makeLeg(-1);
  const rightLegRig = makeLeg(1);
  hips.add(leftLegRig.leg, rightLegRig.leg);

  // Soft radial contact shadow directly beneath human feet
  const shadowMat = new THREE.MeshBasicMaterial({
    map: textures.shadowTex,
    transparent: true,
    depthWrite: false,
    opacity: 0.78,
  });
  const shadow = new THREE.Mesh(geo.shadow, shadowMat);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.set(0, 0.015, 0);
  root.add(shadow);

  let labelSprite: THREE.Sprite | undefined;
  if (opts.labelName) {
    labelSprite = createNameLabelSprite(opts.labelName, opts.accentColorHex);
    root.add(labelSprite);
  }

  return {
    root,
    hips,
    torsoGroup,
    head,
    leftArm: leftArmRig.arm,
    leftForearm: leftArmRig.forearm,
    rightArm: rightArmRig.arm,
    rightForearm: rightArmRig.forearm,
    leftLeg: leftLegRig.leg,
    leftShin: leftLegRig.shin,
    rightLeg: rightLegRig.leg,
    rightShin: rightLegRig.shin,
    shadow,
    phase: Math.random() * Math.PI * 2,
    prevAltitude: 0,
    landSquash: 0,
    labelSprite,
  };
}

export interface RigPhysicsHints {
  speed?: number;
  turnRate?: number;
  vy?: number;
  impactIntensity?: number;
  vehicleType?: VehicleKind | null;
  steerInput?: number;
  wheelieAngle?: number;
}

export function animateCharacterRig(
  parts: CharacterParts,
  action: PlayerAction,
  altitude: number,
  dt: number,
  phys?: RigPhysicsHints
): void {
  const vehicleType = phys?.vehicleType ?? null;
  const steer = THREE.MathUtils.clamp(phys?.steerInput ?? 0, -1, 1);
  const wheelieAngle = phys?.wheelieAngle ?? 0;

  if (
    vehicleType === 'moto' ||
    vehicleType === 'duke' ||
    vehicleType === 'bullet' ||
    vehicleType === 'hayabusa'
  ) {
    parts.shadow.visible = false;
    const lean = -steer * Math.min(1, (phys?.speed ?? 0) / 14) * 0.28;
    // Rotate hip offset around rear axle Z = 0.76 during wheelies so rider stays planted on the seat!
    const dz = 0.16 - 0.76; // -0.60 from rear axle
    const dy = (vehicleType === 'bullet' ? 0.76 : 0.79) - 0.3;
    const cosW = Math.cos(wheelieAngle);
    const sinW = Math.sin(wheelieAngle);
    const rotY = dy * cosW - dz * sinW + 0.3;
    const rotZ = dy * sinW + dz * cosW + 0.76;

    parts.hips.position.set(0, rotY + altitude, rotZ);
    parts.hips.rotation.set(wheelieAngle, 0, lean);

    const torsoLean = vehicleType === 'hayabusa' ? -0.52 : vehicleType === 'bullet' ? -0.14 : -0.34;
    parts.torsoGroup.rotation.set(torsoLean, 0, 0);
    parts.head.rotation.set(-torsoLean * 0.75, -steer * 0.25, 0);

    // Hands reach forward to handlebars
    parts.leftArm.rotation.set(vehicleType === 'bullet' ? -0.88 : -1.08, 0, 0.14);
    parts.rightArm.rotation.set(vehicleType === 'bullet' ? -0.88 : -1.08, 0, -0.14);
    parts.leftForearm.rotation.set(-0.32, 0, 0);
    parts.rightForearm.rotation.set(-0.32, 0, 0);

    // Knees straddling tank & feet on pegs
    parts.leftLeg.rotation.set(-0.82, 0, 0.22);
    parts.rightLeg.rotation.set(-0.82, 0, -0.22);
    parts.leftShin.rotation.set(1.22, 0, 0);
    parts.rightShin.rotation.set(1.22, 0, 0);

    if (parts.labelSprite) {
      parts.labelSprite.position.y = 1.98 + altitude + Math.max(0, wheelieAngle) * 0.6;
    }
    return;
  }

  if (vehicleType === 'f1') {
    parts.shadow.visible = false;
    parts.hips.position.set(0, 0.34 + altitude, 0.14);
    parts.hips.rotation.set(wheelieAngle * 0.25, 0, -steer * 0.04);
    parts.torsoGroup.rotation.set(0.22, 0, 0);
    parts.head.rotation.set(-0.18, -steer * 0.24, 0);

    // Hands gripping F1 steering yoke inside halo cockpit
    parts.leftArm.rotation.set(-1.18, 0, 0.08 - steer * 0.18);
    parts.rightArm.rotation.set(-1.18, 0, -0.08 - steer * 0.18);
    parts.leftForearm.rotation.set(-0.34, 0, 0);
    parts.rightForearm.rotation.set(-0.34, 0, 0);

    // Legs stretched forward inside F1 nose monocoque
    parts.leftLeg.rotation.set(-1.52, 0, 0.04);
    parts.rightLeg.rotation.set(-1.52, 0, -0.04);
    parts.leftShin.rotation.set(0.26, 0, 0);
    parts.rightShin.rotation.set(0.26, 0, 0);

    if (parts.labelSprite) {
      parts.labelSprite.position.y = 1.68 + altitude;
    }
    return;
  }

  if (
    vehicleType === 'car' ||
    vehicleType === 'buggy' ||
    vehicleType === 'auto' ||
    vehicleType === 'thar'
  ) {
    parts.shadow.visible = false;
    const seatX = vehicleType === 'car' ? -0.24 : vehicleType === 'thar' ? 0.32 : 0;
    const seatY =
      vehicleType === 'thar'
        ? 0.84
        : vehicleType === 'auto'
          ? 0.56
          : vehicleType === 'car'
            ? 0.52
            : 0.62;
    const seatZ = vehicleType === 'auto' ? -0.02 : 0.16;
    parts.hips.position.set(seatX, seatY + altitude, seatZ);
    parts.hips.rotation.set(wheelieAngle * 0.35, 0, -steer * 0.05);
    parts.torsoGroup.rotation.set(-0.08, 0, 0);
    parts.head.rotation.set(0.04, -steer * 0.24, 0);

    // Hands gripping steering wheel / rickshaw handlebars
    parts.leftArm.rotation.set(-0.96, 0, 0.08 - steer * 0.14);
    parts.rightArm.rotation.set(-0.96, 0, -0.08 - steer * 0.14);
    parts.leftForearm.rotation.set(-0.46, 0, 0);
    parts.rightForearm.rotation.set(-0.46, 0, 0);

    // Seated legs forward onto pedals
    parts.leftLeg.rotation.set(-1.32, 0, 0.08);
    parts.rightLeg.rotation.set(-1.32, 0, -0.08);
    parts.leftShin.rotation.set(1.25, 0, 0);
    parts.rightShin.rotation.set(1.25, 0, 0);

    if (parts.labelSprite) {
      parts.labelSprite.position.y = (vehicleType === 'thar' ? 2.15 : 1.85) + altitude;
    }
    return;
  }

  // On-foot human motion
  parts.hips.rotation.x = 0;
  parts.shadow.visible = true;
  parts.hips.position.x = 0;
  parts.hips.position.z = 0;
  parts.leftArm.rotation.z = 0;
  parts.rightArm.rotation.z = 0;
  parts.leftLeg.rotation.z = 0;
  parts.rightLeg.rotation.z = 0;

  const actualSpeed =
    phys?.speed ?? (action === 'run' ? 11 : action === 'dash' ? 16 : action === 'walk' ? 5.5 : 0);
  const speedFreq =
    action === 'idle' && actualSpeed < 0.35
      ? 2.1
      : THREE.MathUtils.clamp(4.8 + actualSpeed * 0.92, 5.5, 19);
  parts.phase += dt * speedFreq;

  if (parts.prevAltitude > 0.14 && altitude <= 0.04) {
    parts.landSquash = Math.min(1.3, 0.75 + (phys?.impactIntensity ?? 0.5) * 0.55);
  }
  parts.prevAltitude = altitude;
  if (parts.landSquash > 0) {
    parts.landSquash = Math.max(0, parts.landSquash - dt * 5.6);
  }

  const isAirborne = altitude > 0.06 || action === 'jump';
  const squashOffset = parts.landSquash * 0.13;
  const baseHipY = 0.895 + altitude - squashOffset;

  const shadowScale = Math.max(0.38, 1.05 - altitude * 0.18);
  parts.shadow.scale.set(shadowScale, shadowScale, 1);
  (parts.shadow.material as THREE.MeshBasicMaterial).opacity = Math.max(0.16, 0.86 - altitude * 0.22);

  const bankTarget = THREE.MathUtils.clamp(
    -((phys?.turnRate ?? 0) * Math.min(1, actualSpeed / 10)) * 0.0022,
    -0.22,
    0.22
  );
  parts.hips.rotation.z = THREE.MathUtils.damp(parts.hips.rotation.z, bankTarget, 10, dt);

  if (isAirborne) {
    const vy = phys?.vy ?? 0;
    parts.hips.position.y = baseHipY;
    parts.torsoGroup.rotation.x = THREE.MathUtils.damp(
      parts.torsoGroup.rotation.x,
      THREE.MathUtils.clamp(-0.14 - vy * 0.015, -0.32, 0.08),
      12,
      dt
    );
    parts.torsoGroup.rotation.y = THREE.MathUtils.damp(parts.torsoGroup.rotation.y, 0, 10, dt);

    const tuck = vy > 0 ? -0.62 : -0.36;
    parts.leftLeg.rotation.x = THREE.MathUtils.damp(parts.leftLeg.rotation.x, tuck, 12, dt);
    parts.leftShin.rotation.x = THREE.MathUtils.damp(parts.leftShin.rotation.x, vy > 0 ? 1.0 : 0.45, 12, dt);
    parts.rightLeg.rotation.x = THREE.MathUtils.damp(parts.rightLeg.rotation.x, 0.34, 12, dt);
    parts.rightShin.rotation.x = THREE.MathUtils.damp(parts.rightShin.rotation.x, vy > 0 ? 0.55 : 0.25, 12, dt);

    parts.leftArm.rotation.x = THREE.MathUtils.damp(parts.leftArm.rotation.x, -0.88, 12, dt);
    parts.leftForearm.rotation.x = THREE.MathUtils.damp(parts.leftForearm.rotation.x, -0.72, 12, dt);
    parts.rightArm.rotation.x = THREE.MathUtils.damp(parts.rightArm.rotation.x, -0.68, 12, dt);
    parts.rightForearm.rotation.x = THREE.MathUtils.damp(parts.rightForearm.rotation.x, -0.86, 12, dt);
  } else if (action === 'walk' || action === 'run' || action === 'dash' || actualSpeed > 0.45) {
    const speedNorm = THREE.MathUtils.clamp(actualSpeed / 12, 0.15, 1.3);
    const legAmp = THREE.MathUtils.clamp(0.32 + speedNorm * 0.56, 0.28, 0.96);
    const strideDrop = (1 - Math.cos(Math.abs(Math.sin(parts.phase)) * legAmp * 0.65)) * 0.18;
    const bounce = Math.abs(Math.sin(parts.phase)) * (0.032 + speedNorm * 0.042);
    const lean = -THREE.MathUtils.clamp(0.05 + speedNorm * 0.22, 0.05, 0.36);

    parts.hips.position.y = baseHipY - strideDrop + bounce;
    parts.hips.rotation.y = Math.sin(parts.phase) * (0.04 + speedNorm * 0.05);

    parts.torsoGroup.rotation.x = THREE.MathUtils.damp(parts.torsoGroup.rotation.x, lean, 12, dt);
    parts.torsoGroup.rotation.y = -Math.sin(parts.phase) * (0.06 + speedNorm * 0.08);
    parts.head.rotation.x = -lean * 0.6;
    parts.head.rotation.y = -parts.torsoGroup.rotation.y * 0.6;

    const sinP = Math.sin(parts.phase);
    const cosP = Math.cos(parts.phase);

    parts.leftLeg.rotation.x = sinP * legAmp;
    parts.rightLeg.rotation.x = -sinP * legAmp;

    const kneeMax = 0.62 + speedNorm * 0.58;
    parts.leftShin.rotation.x = Math.max(0.06, (cosP * 0.5 + 0.5) * kneeMax);
    parts.rightShin.rotation.x = Math.max(0.06, (-cosP * 0.5 + 0.5) * kneeMax);

    const armAmp = 0.3 + speedNorm * 0.5;
    parts.leftArm.rotation.x = -sinP * armAmp;
    parts.rightArm.rotation.x = sinP * armAmp;
    const elbowBase = -0.35 - speedNorm * 0.68;
    parts.leftForearm.rotation.x = elbowBase - Math.max(0, -sinP) * 0.32;
    parts.rightForearm.rotation.x = elbowBase - Math.max(0, sinP) * 0.32;
  } else {
    const breath = Math.sin(parts.phase) * 0.012;
    const idleKnee = parts.landSquash * 0.68 + 0.1;
    const stanceDrop = (1 - Math.cos(idleKnee * 0.5)) * 0.24;
    parts.hips.position.y = baseHipY - stanceDrop + breath;
    parts.hips.rotation.y = THREE.MathUtils.damp(parts.hips.rotation.y, 0, 8, dt);
    parts.torsoGroup.rotation.x = THREE.MathUtils.damp(parts.torsoGroup.rotation.x, -0.02, 8, dt);
    parts.torsoGroup.rotation.y = THREE.MathUtils.damp(parts.torsoGroup.rotation.y, 0, 8, dt);
    parts.head.rotation.x = THREE.MathUtils.damp(parts.head.rotation.x, 0.02, 8, dt);
    parts.head.rotation.y = THREE.MathUtils.damp(parts.head.rotation.y, Math.sin(parts.phase * 0.45) * 0.06, 6, dt);

    parts.leftLeg.rotation.x = THREE.MathUtils.damp(parts.leftLeg.rotation.x, -idleKnee * 0.45, 10, dt);
    parts.rightLeg.rotation.x = THREE.MathUtils.damp(parts.rightLeg.rotation.x, -idleKnee * 0.45, 10, dt);
    parts.leftShin.rotation.x = THREE.MathUtils.damp(parts.leftShin.rotation.x, idleKnee, 10, dt);
    parts.rightShin.rotation.x = THREE.MathUtils.damp(parts.rightShin.rotation.x, idleKnee, 10, dt);

    parts.leftArm.rotation.x = THREE.MathUtils.damp(parts.leftArm.rotation.x, 0.06, 8, dt);
    parts.rightArm.rotation.x = THREE.MathUtils.damp(parts.rightArm.rotation.x, -0.05, 8, dt);
    parts.leftForearm.rotation.x = THREE.MathUtils.damp(parts.leftForearm.rotation.x, -0.22, 8, dt);
    parts.rightForearm.rotation.x = THREE.MathUtils.damp(parts.rightForearm.rotation.x, -0.25, 8, dt);
  }

  if (parts.labelSprite) {
    parts.labelSprite.position.y = 2.08 + altitude;
  }
}

export function buildBeaconMesh(kind: 'supply' | 'boost' | 'crown'): THREE.Group {
  const group = new THREE.Group();
  const geo = getSharedGeo();
  const color = kind === 'crown' ? 0xf59e0b : kind === 'boost' ? 0x06b6d4 : 0x10b981;

  const coreMat = new THREE.MeshPhysicalMaterial({
    color,
    emissive: color,
    emissiveIntensity: 0.6,
    roughness: 0.14,
    metalness: 0.78,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
  });
  const frameMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    roughness: 0.28,
    metalness: 0.88,
  });

  const crystal = new THREE.Mesh(geo.crystal, coreMat);
  crystal.position.set(0, 1.32, 0);
  crystal.castShadow = true;
  crystal.name = 'crystal';
  group.add(crystal);

  const ring = new THREE.Mesh(geo.ring, frameMat);
  ring.position.set(0, 1.32, 0);
  ring.rotation.x = Math.PI / 3;
  ring.name = 'ring';
  group.add(ring);

  const baseRing = new THREE.Mesh(
    geo.baseRing,
    new THREE.MeshBasicMaterial({
      color,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
    })
  );
  baseRing.rotation.x = -Math.PI / 2;
  baseRing.position.set(0, 0.03, 0);
  group.add(baseRing);

  const beam = new THREE.Mesh(
    geo.beam,
    new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.15,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  beam.position.set(0, 3.75, 0);
  group.add(beam);

  return group;
}

export function disposeObject3D(obj: THREE.Object3D): void {
  obj.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (mesh.geometry && !mesh.geometry.userData?.shared) {
      mesh.geometry.dispose();
    }
    if (mesh.material) {
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) {
        const mapped = m as THREE.MeshBasicMaterial | THREE.MeshStandardMaterial | THREE.SpriteMaterial;
        const textures = cachedTextures;
        if (
          'map' in mapped &&
          mapped.map &&
          mapped.map !== textures?.shadowTex
        ) {
          mapped.map.dispose();
        }
        m.dispose();
      }
    }
  });
}
