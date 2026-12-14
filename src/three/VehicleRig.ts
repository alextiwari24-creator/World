import * as THREE from 'three';
import type { VehicleKind } from '../types/game';
import { getSharedShadowTexture } from './CharacterRig';

export function isBikeKind(kind: VehicleKind | null | undefined): boolean {
  return kind === 'moto' || kind === 'duke' || kind === 'bullet' || kind === 'hayabusa';
}

export interface VehicleParts {
  root: THREE.Group;
  chassis: THREE.Group;
  wheeliePivot: THREE.Group;
  frontSteerPivots: THREE.Group[];
  wheels: THREE.Mesh[];
  nitroFlames: THREE.Mesh[];
  shadow: THREE.Mesh;
  parkedHalo?: THREE.Mesh;
  wheelRadius: number;
  kind: VehicleKind;
}

function createWheelMesh(
  radius: number,
  width: number,
  rimColorHex = 0xd1d5db,
  spokeColorHex = 0x334155
): THREE.Mesh {
  const tireMat = new THREE.MeshStandardMaterial({
    color: 0x111827,
    roughness: 0.88,
    metalness: 0.08,
  });
  const rimMat = new THREE.MeshStandardMaterial({
    color: rimColorHex,
    roughness: 0.25,
    metalness: 0.85,
  });
  const spokeMat = new THREE.MeshStandardMaterial({
    color: spokeColorHex,
    roughness: 0.35,
    metalness: 0.78,
  });

  const wheel = new THREE.Mesh(
    new THREE.CylinderGeometry(radius, radius, width, 20),
    tireMat
  );
  wheel.rotation.z = Math.PI / 2;
  wheel.castShadow = true;

  const rim = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 0.58, radius * 0.58, width + 0.012, 14),
    rimMat
  );
  wheel.add(rim);

  const spokeBar1 = new THREE.Mesh(
    new THREE.BoxGeometry(radius * 1.05, width + 0.018, radius * 0.14),
    spokeMat
  );
  const spokeBar2 = new THREE.Mesh(
    new THREE.BoxGeometry(radius * 0.14, width + 0.018, radius * 1.05),
    spokeMat
  );
  wheel.add(spokeBar1, spokeBar2);

  return wheel;
}

function createNitroFlameMesh(): THREE.Mesh {
  const flameMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.88,
  });
  const flame = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.55, 8), flameMat);
  flame.rotation.x = Math.PI / 2;
  flame.visible = false;
  return flame;
}

export function buildVehicleMesh(
  kind: VehicleKind,
  colorHex: string,
  showParkedHalo = false
): VehicleParts {
  const root = new THREE.Group();
  const chassis = new THREE.Group();
  root.add(chassis);

  // Wheelie pivot sits at rear axle (+0.76 Z, wheelRadius Y) for realistic rear-wheel balance!
  const wheeliePivot = new THREE.Group();
  chassis.add(wheeliePivot);

  const paintMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(colorHex),
    roughness: 0.22,
    metalness: 0.62,
    clearcoat: 0.92,
    clearcoatRoughness: 0.12,
  });

  const frameMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.48,
    metalness: 0.72,
  });

  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    roughness: 0.16,
    metalness: 0.94,
  });

  const seatMat = new THREE.MeshStandardMaterial({
    color: kind === 'bullet' ? 0x5c2d16 : 0x0f172a,
    roughness: 0.82,
    metalness: 0.05,
  });

  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x93c5fd,
    roughness: 0.08,
    metalness: 0.1,
    transparent: true,
    opacity: 0.42,
    clearcoat: 1,
  });

  const headlightMat = new THREE.MeshStandardMaterial({
    color: 0xfef9c3,
    emissive: 0xfef08a,
    emissiveIntensity: 1.5,
    roughness: 0.15,
  });

  const taillightMat = new THREE.MeshStandardMaterial({
    color: 0xef4444,
    emissive: 0xdc2626,
    emissiveIntensity: 1.35,
    roughness: 0.2,
  });

  const frontSteerPivots: THREE.Group[] = [];
  const wheels: THREE.Mesh[] = [];
  const nitroFlames: THREE.Mesh[] = [];
  let wheelRadius = 0.31;

  if (isBikeKind(kind)) {
    wheelRadius = kind === 'bullet' ? 0.32 : 0.3;
    const rearAxleZ = 0.76;
    wheeliePivot.position.set(0, wheelRadius, rearAxleZ);

    const bikeBody = new THREE.Group();
    bikeBody.position.set(0, -wheelRadius, -rearAxleZ);
    wheeliePivot.add(bikeBody);

    const rimTint = kind === 'duke' ? 0xf97316 : kind === 'bullet' ? 0xe2e8f0 : 0xd1d5db;
    const spokeTint = kind === 'duke' ? 0xea580c : 0x475569;

    // Rear Wheel & Swingarm
    const rearWheel = createWheelMesh(wheelRadius, kind === 'hayabusa' ? 0.19 : 0.16, rimTint, spokeTint);
    rearWheel.position.set(0, wheelRadius, rearAxleZ);
    bikeBody.add(rearWheel);
    wheels.push(rearWheel);

    const swingarm = new THREE.Mesh(
      new THREE.BoxGeometry(0.18, 0.08, 0.64),
      kind === 'bullet' ? chromeMat : frameMat
    );
    swingarm.position.set(0, 0.34, 0.48);
    swingarm.castShadow = true;
    bikeBody.add(swingarm);

    // Engine Block
    const engine = new THREE.Mesh(
      new THREE.BoxGeometry(0.32, 0.32, 0.56),
      kind === 'bullet' ? chromeMat : frameMat
    );
    engine.position.set(0, 0.44, 0.1);
    engine.castShadow = true;
    bikeBody.add(engine);

    if (kind === 'duke') {
      // Exposed KTM-style orange trellis frame tubes
      const trellisMat = new THREE.MeshStandardMaterial({
        color: 0xf97316,
        roughness: 0.3,
        metalness: 0.6,
      });
      for (const side of [-1, 1] as const) {
        const spar = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.62, 8), trellisMat);
        spar.rotation.x = Math.PI / 2 - 0.3;
        spar.position.set(side * 0.15, 0.64, -0.05);
        bikeBody.add(spar);
      }
      const underExhaust = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.12, 0.42), frameMat);
      underExhaust.position.set(0.12, 0.28, 0.28);
      bikeBody.add(underExhaust);
    } else if (kind === 'bullet') {
      // Classic long chrome thumper exhaust + twin rear shocks + gold tank badge
      const peashooter = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.064, 0.96, 12), chromeMat);
      peashooter.rotation.x = Math.PI / 2 - 0.05;
      peashooter.position.set(0.2, 0.28, 0.42);
      bikeBody.add(peashooter);

      const goldMat = new THREE.MeshStandardMaterial({ color: 0xfbbf24, metalness: 0.9, roughness: 0.2 });
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.04, 0.38), goldMat);
      stripe.position.set(0, 0.74, -0.14);
      bikeBody.add(stripe);

      for (const side of [-1, 1] as const) {
        const shock = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.38, 8), chromeMat);
        shock.rotation.x = -0.35;
        shock.position.set(side * 0.13, 0.54, 0.58);
        bikeBody.add(shock);
      }
    } else if (kind === 'hayabusa') {
      // Twin chrome mega exhaust cans + aerodynamic full side cowlings
      for (const side of [-1, 1] as const) {
        const twinPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.068, 0.7, 12), chromeMat);
        twinPipe.rotation.x = Math.PI / 2 - 0.16;
        twinPipe.position.set(side * 0.2, 0.36, 0.55);
        bikeBody.add(twinPipe);

        const aeroSide = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.38, 0.85), paintMat);
        aeroSide.position.set(side * 0.19, 0.54, -0.2);
        aeroSide.castShadow = true;
        bikeBody.add(aeroSide);

        const flame = createNitroFlameMesh();
        flame.position.set(side * 0.2, 0.42, 1.06);
        bikeBody.add(flame);
        nitroFlames.push(flame);
      }
    } else {
      const exhaust = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.62, 10), chromeMat);
      exhaust.rotation.x = Math.PI / 2 - 0.14;
      exhaust.position.set(0.18, 0.32, 0.52);
      bikeBody.add(exhaust);
    }

    if (kind !== 'hayabusa') {
      const singleFlame = createNitroFlameMesh();
      singleFlame.position.set(0.18, 0.34, 0.96);
      bikeBody.add(singleFlame);
      nitroFlames.push(singleFlame);
    }

    // Sculpted Fuel Tank, Seat & Tail
    const tank = new THREE.Mesh(
      new THREE.BoxGeometry(kind === 'hayabusa' ? 0.42 : 0.36, 0.24, 0.54),
      paintMat
    );
    tank.position.set(0, 0.74, -0.14);
    tank.rotation.x = kind === 'bullet' ? 0.04 : 0.15;
    tank.castShadow = true;
    bikeBody.add(tank);

    const tail = new THREE.Mesh(
      new THREE.BoxGeometry(kind === 'bullet' ? 0.26 : 0.3, 0.16, 0.58),
      paintMat
    );
    tail.position.set(0, 0.72, 0.54);
    tail.rotation.x = kind === 'bullet' ? 0.04 : -0.2;
    tail.castShadow = true;
    bikeBody.add(tail);

    const saddle = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.09, 0.48), seatMat);
    saddle.position.set(0, 0.66, 0.18);
    bikeBody.add(saddle);

    const taillight = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.06, 0.04), taillightMat);
    taillight.position.set(0, 0.76, 0.84);
    bikeBody.add(taillight);

    // Steering Front Fork + Front Wheel + Handlebars + Headlight
    const forkPivot = new THREE.Group();
    forkPivot.position.set(0, wheelRadius, -0.74);
    bikeBody.add(forkPivot);
    frontSteerPivots.push(forkPivot);

    const frontWheel = createWheelMesh(wheelRadius, 0.14, rimTint, spokeTint);
    forkPivot.add(frontWheel);
    wheels.push(frontWheel);

    for (const side of [-1, 1] as const) {
      const forkTube = new THREE.Mesh(
        new THREE.CylinderGeometry(0.026, 0.026, 0.68, 8),
        kind === 'duke' ? frameMat : chromeMat
      );
      forkTube.position.set(side * 0.1, 0.32, 0.12);
      forkTube.rotation.x = 0.34;
      forkPivot.add(forkTube);
    }

    if (kind === 'bullet') {
      // Iconic Chrome Round Headlamp + Flat Cruiser Bars
      const lampHousing = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.14, 14), chromeMat);
      lampHousing.rotation.x = Math.PI / 2;
      lampHousing.position.set(0, 0.58, 0.04);
      forkPivot.add(lampHousing);

      const roundLamp = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.095, 0.03, 14), headlightMat);
      roundLamp.rotation.x = Math.PI / 2;
      roundLamp.position.set(0, 0.58, -0.04);
      forkPivot.add(roundLamp);
    } else {
      const frontNose = new THREE.Mesh(
        new THREE.BoxGeometry(kind === 'hayabusa' ? 0.38 : 0.32, 0.24, 0.38),
        paintMat
      );
      frontNose.position.set(0, 0.54, 0.14);
      frontNose.rotation.x = 0.32;
      frontNose.castShadow = true;
      forkPivot.add(frontNose);

      const windscreen = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.2, 0.04), glassMat);
      windscreen.position.set(0, 0.71, 0.1);
      windscreen.rotation.x = -0.58;
      forkPivot.add(windscreen);

      const headlight = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.09, 0.05), headlightMat);
      headlight.position.set(0, 0.52, -0.03);
      forkPivot.add(headlight);
    }

    const handlebar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.018, 0.018, kind === 'bullet' ? 0.74 : 0.62, 8),
      kind === 'bullet' ? chromeMat : frameMat
    );
    handlebar.rotation.z = Math.PI / 2;
    handlebar.position.set(0, 0.66, 0.22);
    forkPivot.add(handlebar);
  } else if (kind === 'auto') {
    // Classic Indian Yellow & Green 3-Wheeler Auto-Rickshaw (Tuk-Tuk)
    wheelRadius = 0.25;
    wheeliePivot.position.set(0, wheelRadius, 0.85);
    const bodyRoot = new THREE.Group();
    bodyRoot.position.set(0, -wheelRadius, -0.85);
    wheeliePivot.add(bodyRoot);

    const yellowMat = new THREE.MeshPhysicalMaterial({
      color: 0xfacc15,
      roughness: 0.28,
      metalness: 0.35,
      clearcoat: 0.75,
    });
    const greenMat = new THREE.MeshPhysicalMaterial({
      color: 0x15803d,
      roughness: 0.32,
      metalness: 0.35,
      clearcoat: 0.7,
    });
    const canopyMat = new THREE.MeshStandardMaterial({
      color: 0x111827,
      roughness: 0.9,
      metalness: 0.05,
    });

    // Single steerable front wheel + mudguard
    const forkPivot = new THREE.Group();
    forkPivot.position.set(0, wheelRadius, -1.02);
    bodyRoot.add(forkPivot);
    frontSteerPivots.push(forkPivot);
    const fWheel = createWheelMesh(wheelRadius, 0.16);
    forkPivot.add(fWheel);
    wheels.push(fWheel);

    const frontMudguard = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.12, 0.38), yellowMat);
    frontMudguard.position.set(0, 0.28, 0);
    forkPivot.add(frontMudguard);

    // Rear dual wheels
    for (const side of [-1, 1] as const) {
      const rWheel = createWheelMesh(wheelRadius, 0.18);
      rWheel.position.set(side * 0.62, wheelRadius, 0.82);
      bodyRoot.add(rWheel);
      wheels.push(rWheel);
    }

    // Chassis Floor & Lower Green Skirt + Yellow Cabin Nose
    const floor = new THREE.Mesh(new THREE.BoxGeometry(1.28, 0.14, 2.35), frameMat);
    floor.position.set(0, 0.28, -0.05);
    floor.castShadow = true;
    bodyRoot.add(floor);

    const noseCone = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.72, 0.68), yellowMat);
    noseCone.position.set(0, 0.68, -0.86);
    noseCone.castShadow = true;
    bodyRoot.add(noseCone);

    const frontScreen = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.48, 0.05), glassMat);
    frontScreen.position.set(0, 1.24, -0.82);
    frontScreen.rotation.x = 0.26;
    bodyRoot.add(frontScreen);

    // Side lower green panels + rear passenger body
    for (const side of [-1, 1] as const) {
      const sideSkirt = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.56, 1.52), greenMat);
      sideSkirt.position.set(side * 0.6, 0.62, 0.24);
      sideSkirt.castShadow = true;
      bodyRoot.add(sideSkirt);

      const postFront = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.72, 8), frameMat);
      postFront.position.set(side * 0.54, 1.24, -0.62);
      bodyRoot.add(postFront);

      const postRear = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.72, 8), frameMat);
      postRear.position.set(side * 0.58, 1.24, 0.92);
      bodyRoot.add(postRear);
    }

    const rearBack = new THREE.Mesh(new THREE.BoxGeometry(1.26, 0.64, 0.16), greenMat);
    rearBack.position.set(0, 0.66, 0.96);
    bodyRoot.add(rearBack);

    // Classic Black Soft-Top Canopy Roof
    const roof = new THREE.Mesh(new THREE.BoxGeometry(1.26, 0.14, 1.76), canopyMat);
    roof.position.set(0, 1.62, 0.12);
    roof.castShadow = true;
    bodyRoot.add(roof);

    // Driver handlebars & seat
    const handlebar = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.58, 8), chromeMat);
    handlebar.rotation.z = Math.PI / 2;
    handlebar.position.set(0, 0.92, -0.45);
    bodyRoot.add(handlebar);

    const driverSeat = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.42, 0.34), seatMat);
    driverSeat.position.set(0, 0.62, -0.02);
    bodyRoot.add(driverSeat);

    const singleHeadlight = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.06, 12), headlightMat);
    singleHeadlight.rotation.x = Math.PI / 2;
    singleHeadlight.position.set(0, 0.64, -1.21);
    bodyRoot.add(singleHeadlight);

    const flame = createNitroFlameMesh();
    flame.position.set(0.24, 0.3, 1.24);
    bodyRoot.add(flame);
    nitroFlames.push(flame);
  } else if (kind === 'thar') {
    // Black 4x4 Desi Off-Road SUV (Thar style)
    wheelRadius = 0.42;
    wheeliePivot.position.set(0, wheelRadius, 1.15);
    const bodyRoot = new THREE.Group();
    bodyRoot.position.set(0, -wheelRadius, -1.15);
    wheeliePivot.add(bodyRoot);

    const wheelZFront = -1.18;
    const wheelZRear = 1.15;
    const wheelX = 0.96;

    for (const side of [-1, 1] as const) {
      const steerPivot = new THREE.Group();
      steerPivot.position.set(side * wheelX, wheelRadius, wheelZFront);
      const fWheel = createWheelMesh(wheelRadius, 0.28, 0x1e293b, 0x94a3b8);
      steerPivot.add(fWheel);
      bodyRoot.add(steerPivot);
      frontSteerPivots.push(steerPivot);
      wheels.push(fWheel);

      const rWheel = createWheelMesh(wheelRadius, 0.28, 0x1e293b, 0x94a3b8);
      rWheel.position.set(side * wheelX, wheelRadius, wheelZRear);
      bodyRoot.add(rWheel);
      wheels.push(rWheel);
    }

    const tub = new THREE.Mesh(new THREE.BoxGeometry(1.74, 0.24, 3.35), frameMat);
    tub.position.set(0, 0.44, 0);
    tub.castShadow = true;
    bodyRoot.add(tub);

    const hood = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.46, 1.18), paintMat);
    hood.position.set(0, 0.8, -1.04);
    hood.castShadow = true;
    bodyRoot.add(hood);

    // Flared rugged fenders
    for (const side of [-1, 1] as const) {
      const fenderFront = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.14, 0.72), frameMat);
      fenderFront.position.set(side * 0.9, 0.86, -1.16);
      bodyRoot.add(fenderFront);

      const door = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.56, 1.38), paintMat);
      door.position.set(side * 0.78, 0.82, 0.18);
      door.castShadow = true;
      bodyRoot.add(door);

      const barTop = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 1.72, 8), frameMat);
      barTop.rotation.x = Math.PI / 2;
      barTop.position.set(side * 0.68, 1.66, 0.44);
      bodyRoot.add(barTop);

      const barRear = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.72, 8), frameMat);
      barRear.position.set(side * 0.68, 1.32, 1.24);
      bodyRoot.add(barRear);
    }

    const rearQuarter = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.58, 0.78), paintMat);
    rearQuarter.position.set(0, 0.84, 1.22);
    rearQuarter.castShadow = true;
    bodyRoot.add(rearQuarter);

    // Vertical Iconic 7-slot Grille + Round LED Headlights
    const grille = new THREE.Mesh(new THREE.BoxGeometry(1.16, 0.42, 0.08), frameMat);
    grille.position.set(0, 0.8, -1.65);
    bodyRoot.add(grille);

    for (const side of [-1, 1] as const) {
      const roundHl = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.06, 12), headlightMat);
      roundHl.rotation.x = Math.PI / 2;
      roundHl.position.set(side * 0.62, 0.82, -1.66);
      bodyRoot.add(roundHl);

      const tl = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.16, 0.06), taillightMat);
      tl.position.set(side * 0.68, 0.84, 1.62);
      bodyRoot.add(tl);
    }

    // Upright windshield
    const windshield = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.56, 0.05), glassMat);
    windshield.position.set(0, 1.32, -0.44);
    windshield.rotation.x = 0.25;
    bodyRoot.add(windshield);

    // Spare 5th wheel mounted on rear tailgate!
    const spareWheel = createWheelMesh(wheelRadius * 0.92, 0.24, 0x1e293b, 0x94a3b8);
    spareWheel.rotation.z = 0;
    spareWheel.rotation.x = Math.PI / 2;
    spareWheel.position.set(0, 0.96, 1.72);
    bodyRoot.add(spareWheel);

    const steerWheel = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.025, 8, 16), frameMat);
    steerWheel.position.set(0.32, 1.02, -0.2);
    steerWheel.rotation.x = -0.35;
    bodyRoot.add(steerWheel);

    const seatBack = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.58, 0.12), seatMat);
    seatBack.position.set(0.32, 1.0, 0.38);
    bodyRoot.add(seatBack);

    const flame = createNitroFlameMesh();
    flame.position.set(0.55, 0.44, 1.78);
    bodyRoot.add(flame);
    nitroFlames.push(flame);
  } else if (kind === 'f1') {
    // Authentic Open-Wheel Formula 1 Racer (carbon floor, halo, wide aero wings, slick tires)
    wheelRadius = 0.34;
    wheeliePivot.position.set(0, wheelRadius, 1.38);
    const bodyRoot = new THREE.Group();
    bodyRoot.position.set(0, -wheelRadius, -1.38);
    wheeliePivot.add(bodyRoot);

    const carbonMat = new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      roughness: 0.42,
      metalness: 0.45,
    });
    const stripeMat = new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      roughness: 0.25,
      metalness: 0.2,
    });
    const tireWallMat = new THREE.MeshStandardMaterial({
      color: 0xe11d48,
      emissive: 0x9f1239,
      emissiveIntensity: 0.35,
      roughness: 0.35,
    });

    const wheelZFront = -1.48;
    const wheelZRear = 1.38;
    const wheelX = 0.94;

    for (const side of [-1, 1] as const) {
      const steerPivot = new THREE.Group();
      steerPivot.position.set(side * wheelX, wheelRadius, wheelZFront);
      const fWheel = createWheelMesh(wheelRadius, 0.31, 0x0f172a, 0x64748b);
      const fRing = new THREE.Mesh(new THREE.TorusGeometry(wheelRadius * 0.72, 0.014, 8, 22), tireWallMat);
      fRing.rotation.x = Math.PI / 2;
      fRing.position.y = -side * 0.158;
      fWheel.add(fRing);
      steerPivot.add(fWheel);
      bodyRoot.add(steerPivot);
      frontSteerPivots.push(steerPivot);
      wheels.push(fWheel);

      const rWheel = createWheelMesh(wheelRadius * 1.04, 0.4, 0x0f172a, 0x64748b);
      rWheel.position.set(side * wheelX, wheelRadius * 1.04, wheelZRear);
      const rRing = new THREE.Mesh(new THREE.TorusGeometry(wheelRadius * 0.75, 0.016, 8, 22), tireWallMat);
      rRing.rotation.x = Math.PI / 2;
      rRing.position.y = -side * 0.203;
      rWheel.add(rRing);
      bodyRoot.add(rWheel);
      wheels.push(rWheel);

      // Carbon double-wishbone suspension arms
      const fArmTop = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.035, 0.14), carbonMat);
      fArmTop.position.set(side * 0.54, wheelRadius + 0.08, wheelZFront + 0.05);
      bodyRoot.add(fArmTop);

      const fArmLow = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.035, 0.18), carbonMat);
      fArmLow.position.set(side * 0.54, wheelRadius - 0.08, wheelZFront + 0.02);
      bodyRoot.add(fArmLow);

      const rArm = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.04, 0.2), carbonMat);
      rArm.position.set(side * 0.54, wheelRadius + 0.04, wheelZRear);
      bodyRoot.add(rArm);
    }

    // Ground-effect carbon floor & rear diffuser
    const floorPlank = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.06, 3.8), carbonMat);
    floorPlank.position.set(0, 0.11, 0.15);
    floorPlank.castShadow = true;
    bodyRoot.add(floorPlank);

    // Multi-element Front Wing & Endplates
    const frontWingMain = new THREE.Mesh(new THREE.BoxGeometry(2.06, 0.05, 0.46), carbonMat);
    frontWingMain.position.set(0, 0.15, -2.18);
    frontWingMain.castShadow = true;
    bodyRoot.add(frontWingMain);

    const frontWingFlap = new THREE.Mesh(new THREE.BoxGeometry(1.98, 0.045, 0.26), paintMat);
    frontWingFlap.position.set(0, 0.21, -2.06);
    frontWingFlap.rotation.x = 0.22;
    bodyRoot.add(frontWingFlap);

    for (const side of [-1, 1] as const) {
      const fEndplate = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.28, 0.54), paintMat);
      fEndplate.position.set(side * 1.03, 0.24, -2.14);
      fEndplate.castShadow = true;
      bodyRoot.add(fEndplate);
    }

    // Tapered F1 Nosecone & Survival Monocoque Cell
    const noseTip = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.16, 0.92), paintMat);
    noseTip.position.set(0, 0.28, -1.78);
    noseTip.rotation.x = 0.11;
    noseTip.castShadow = true;
    bodyRoot.add(noseTip);

    const noseStripe = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.03, 0.85), stripeMat);
    noseStripe.position.set(0, 0.37, -1.75);
    noseStripe.rotation.x = 0.11;
    bodyRoot.add(noseStripe);

    const monocoque = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.38, 1.48), paintMat);
    monocoque.position.set(0, 0.39, -0.68);
    monocoque.castShadow = true;
    bodyRoot.add(monocoque);

    // Sidepods, Air Intakes & Bargeboards
    for (const side of [-1, 1] as const) {
      const sidepod = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.36, 1.56), paintMat);
      sidepod.position.set(side * 0.5, 0.34, 0.42);
      sidepod.castShadow = true;
      bodyRoot.add(sidepod);

      const intake = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.26, 0.08), carbonMat);
      intake.position.set(side * 0.5, 0.36, -0.37);
      bodyRoot.add(intake);

      const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.05, 0.08), carbonMat);
      mirror.position.set(side * 0.46, 0.62, -0.25);
      bodyRoot.add(mirror);
    }

    // Engine Cover, Roll Hoop Airbox & Dorsal Shark Fin
    const engineCover = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.48, 1.44), paintMat);
    engineCover.position.set(0, 0.5, 0.88);
    engineCover.castShadow = true;
    bodyRoot.add(engineCover);

    const airbox = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.26, 0.45), carbonMat);
    airbox.position.set(0, 0.84, 0.42);
    bodyRoot.add(airbox);

    const sharkFin = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.36, 1.05), stripeMat);
    sharkFin.position.set(0, 0.84, 1.02);
    bodyRoot.add(sharkFin);

    // Halo Cockpit Protection Bar
    const haloStem = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.22, 0.08), carbonMat);
    haloStem.position.set(0, 0.68, -0.24);
    haloStem.rotation.x = -0.35;
    bodyRoot.add(haloStem);

    const haloLoop = new THREE.Mesh(
      new THREE.TorusGeometry(0.28, 0.028, 8, 18, Math.PI * 1.15),
      carbonMat
    );
    haloLoop.rotation.x = -Math.PI / 2;
    haloLoop.rotation.z = -Math.PI * 0.075;
    haloLoop.position.set(0, 0.74, 0.04);
    bodyRoot.add(haloLoop);

    // Steering Yoke
    const f1Yoke = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.14, 0.04), carbonMat);
    f1Yoke.position.set(0, 0.56, -0.22);
    f1Yoke.rotation.x = -0.25;
    bodyRoot.add(f1Yoke);

    // Tall Dual-Plane Rear Wing + Endplates + FIA Rain Light
    for (const side of [-1, 1] as const) {
      const rPylon = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.48, 0.26), carbonMat);
      rPylon.position.set(side * 0.18, 0.68, 1.82);
      bodyRoot.add(rPylon);

      const rEndplate = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.62, 0.58), paintMat);
      rEndplate.position.set(side * 0.82, 0.74, 1.86);
      rEndplate.castShadow = true;
      bodyRoot.add(rEndplate);
    }

    const rearWingMain = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.055, 0.36), carbonMat);
    rearWingMain.position.set(0, 0.9, 1.86);
    rearWingMain.rotation.x = 0.18;
    rearWingMain.castShadow = true;
    bodyRoot.add(rearWingMain);

    const rearWingDrs = new THREE.Mesh(new THREE.BoxGeometry(1.58, 0.05, 0.22), paintMat);
    rearWingDrs.position.set(0, 1.0, 1.98);
    rearWingDrs.rotation.x = 0.42;
    bodyRoot.add(rearWingDrs);

    const rainLight = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.14, 0.06), taillightMat);
    rainLight.position.set(0, 0.24, 2.02);
    bodyRoot.add(rainLight);

    const exhaustPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.075, 0.24, 12), chromeMat);
    exhaustPipe.rotation.x = Math.PI / 2;
    exhaustPipe.position.set(0, 0.36, 1.95);
    bodyRoot.add(exhaustPipe);

    const flame = createNitroFlameMesh();
    flame.position.set(0, 0.36, 2.24);
    bodyRoot.add(flame);
    nitroFlames.push(flame);
  } else if (kind === 'car') {
    wheelRadius = 0.32;
    wheeliePivot.position.set(0, wheelRadius, 1.12);
    const bodyRoot = new THREE.Group();
    bodyRoot.position.set(0, -wheelRadius, -1.12);
    wheeliePivot.add(bodyRoot);

    const wheelZFront = -1.16;
    const wheelZRear = 1.12;
    const wheelX = 0.86;

    for (const side of [-1, 1] as const) {
      const steerPivot = new THREE.Group();
      steerPivot.position.set(side * wheelX, wheelRadius, wheelZFront);
      const fWheel = createWheelMesh(wheelRadius, 0.22);
      steerPivot.add(fWheel);
      bodyRoot.add(steerPivot);
      frontSteerPivots.push(steerPivot);
      wheels.push(fWheel);

      const rWheel = createWheelMesh(wheelRadius, 0.24);
      rWheel.position.set(side * wheelX, wheelRadius, wheelZRear);
      bodyRoot.add(rWheel);
      wheels.push(rWheel);
    }

    const floor = new THREE.Mesh(new THREE.BoxGeometry(1.76, 0.16, 3.65), frameMat);
    floor.position.set(0, 0.26, 0);
    floor.castShadow = true;
    bodyRoot.add(floor);

    const hood = new THREE.Mesh(new THREE.BoxGeometry(1.68, 0.38, 1.32), paintMat);
    hood.position.set(0, 0.52, -1.14);
    hood.castShadow = true;
    bodyRoot.add(hood);

    for (const side of [-1, 1] as const) {
      const door = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.44, 1.48), paintMat);
      door.position.set(side * 0.78, 0.55, 0.14);
      door.castShadow = true;
      bodyRoot.add(door);
    }

    const rearDeck = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.44, 0.96), paintMat);
    rearDeck.position.set(0, 0.56, 1.32);
    rearDeck.castShadow = true;
    bodyRoot.add(rearDeck);

    const wing = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.06, 0.24), frameMat);
    wing.position.set(0, 0.92, 1.66);
    wing.castShadow = true;
    bodyRoot.add(wing);

    const dash = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.24, 0.36), seatMat);
    dash.position.set(0, 0.64, -0.44);
    bodyRoot.add(dash);

    const steerWheel = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.022, 8, 16), frameMat);
    steerWheel.position.set(-0.26, 0.74, -0.24);
    steerWheel.rotation.x = -0.35;
    bodyRoot.add(steerWheel);

    for (const side of [-1, 1] as const) {
      const seatBack = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.56, 0.12), seatMat);
      seatBack.position.set(side * 0.28, 0.68, 0.42);
      seatBack.rotation.x = 0.14;
      bodyRoot.add(seatBack);
    }

    const windshield = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.44, 0.04), glassMat);
    windshield.position.set(0, 0.9, -0.54);
    windshield.rotation.x = 0.72;
    bodyRoot.add(windshield);

    for (const side of [-1, 1] as const) {
      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.1, 0.06), headlightMat);
      hl.position.set(side * 0.58, 0.54, -1.81);
      bodyRoot.add(hl);

      const tl = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.1, 0.06), taillightMat);
      tl.position.set(side * 0.58, 0.6, 1.81);
      bodyRoot.add(tl);

      const flame = createNitroFlameMesh();
      flame.position.set(side * 0.45, 0.32, 1.98);
      bodyRoot.add(flame);
      nitroFlames.push(flame);
    }
  } else {
    // 'buggy' - Tactical Off-Road Buggy
    wheelRadius = 0.37;
    wheeliePivot.position.set(0, wheelRadius, 1.05);
    const bodyRoot = new THREE.Group();
    bodyRoot.position.set(0, -wheelRadius, -1.05);
    wheeliePivot.add(bodyRoot);

    const wheelZFront = -1.08;
    const wheelZRear = 1.05;
    const wheelX = 0.92;

    for (const side of [-1, 1] as const) {
      const steerPivot = new THREE.Group();
      steerPivot.position.set(side * wheelX, wheelRadius, wheelZFront);
      const fWheel = createWheelMesh(wheelRadius, 0.28);
      steerPivot.add(fWheel);
      bodyRoot.add(steerPivot);
      frontSteerPivots.push(steerPivot);
      wheels.push(fWheel);

      const rWheel = createWheelMesh(wheelRadius, 0.3);
      rWheel.position.set(side * wheelX, wheelRadius, wheelZRear);
      bodyRoot.add(rWheel);
      wheels.push(rWheel);
    }

    const tub = new THREE.Mesh(new THREE.BoxGeometry(1.44, 0.24, 2.85), frameMat);
    tub.position.set(0, 0.42, 0);
    tub.castShadow = true;
    bodyRoot.add(tub);

    const nosePanel = new THREE.Mesh(new THREE.BoxGeometry(1.22, 0.24, 0.96), paintMat);
    nosePanel.position.set(0, 0.62, -0.94);
    nosePanel.rotation.x = 0.18;
    nosePanel.castShadow = true;
    bodyRoot.add(nosePanel);

    const rearEngine = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.44, 0.85), paintMat);
    rearEngine.position.set(0, 0.68, 0.95);
    rearEngine.castShadow = true;
    bodyRoot.add(rearEngine);

    for (const side of [-1, 1] as const) {
      const barTop = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 1.65, 8), frameMat);
      barTop.rotation.x = Math.PI / 2;
      barTop.position.set(side * 0.56, 1.38, 0.14);
      bodyRoot.add(barTop);

      const postFront = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.95, 8), frameMat);
      postFront.rotation.x = -0.42;
      postFront.position.set(side * 0.56, 0.98, -0.58);
      bodyRoot.add(postFront);

      const postRear = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.86, 8), frameMat);
      postRear.rotation.x = 0.3;
      postRear.position.set(side * 0.56, 1.0, 0.84);
      bodyRoot.add(postRear);
    }

    const roofLightBar = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.08, 0.1), headlightMat);
    roofLightBar.position.set(0, 1.44, -0.38);
    bodyRoot.add(roofLightBar);

    const steerWheel = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.022, 8, 16), chromeMat);
    steerWheel.position.set(0, 0.82, -0.26);
    steerWheel.rotation.x = -0.35;
    bodyRoot.add(steerWheel);

    const seatBack = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.54, 0.12), seatMat);
    seatBack.position.set(0, 0.78, 0.42);
    bodyRoot.add(seatBack);

    for (const side of [-1, 1] as const) {
      const tl = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.09, 0.05), taillightMat);
      tl.position.set(side * 0.42, 0.74, 1.39);
      bodyRoot.add(tl);
    }

    const flame = createNitroFlameMesh();
    flame.position.set(0, 0.58, 1.52);
    bodyRoot.add(flame);
    nitroFlames.push(flame);
  }

  // Ground contact shadow right beneath vehicle
  const isNarrow = isBikeKind(kind) || kind === 'auto';
  const shadowWidth = isBikeKind(kind) ? 1.4 : kind === 'auto' ? 1.9 : kind === 'f1' ? 2.5 : 2.6;
  const shadowLength = isNarrow ? 2.6 : kind === 'f1' ? 4.9 : 4.2;
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(shadowWidth, shadowLength),
    new THREE.MeshBasicMaterial({
      map: getSharedShadowTexture(),
      transparent: true,
      depthWrite: false,
      opacity: 0.82,
    })
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.set(0, 0.014, 0);
  root.add(shadow);

  let parkedHalo: THREE.Mesh | undefined;
  if (showParkedHalo) {
    parkedHalo = new THREE.Mesh(
      new THREE.RingGeometry(isBikeKind(kind) ? 1.15 : 1.85, isBikeKind(kind) ? 1.32 : 2.05, 32),
      new THREE.MeshBasicMaterial({
        color: 0xf59e0b,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.7,
        depthWrite: false,
      })
    );
    parkedHalo.rotation.x = -Math.PI / 2;
    parkedHalo.position.set(0, 0.025, 0);
    root.add(parkedHalo);
  }

  return {
    root,
    chassis,
    wheeliePivot,
    frontSteerPivots,
    wheels,
    nitroFlames,
    shadow,
    parkedHalo,
    wheelRadius,
    kind,
  };
}

export function animateVehicleMesh(
  parts: VehicleParts,
  speed: number,
  steerInput: number,
  altitude: number,
  dt: number,
  elapsed = 0,
  wheelieAngle = 0,
  nitroActive = false,
  signedSpeed?: number,
  isBraking = false
): void {
  const steer = THREE.MathUtils.clamp(steerInput, -1, 1);
  const wheelRollSpeed = signedSpeed !== undefined ? signedSpeed : speed;

  // Suspension height + micro engine idle vibration
  const idleVib = Math.abs(speed) < 0.8 ? Math.sin(elapsed * 26) * 0.004 : 0;
  parts.chassis.position.y = altitude + idleVib;

  // Dynamic body lean/roll + wheelie / brake dive pitch
  const brakePitch = isBraking && Math.abs(speed) > 1.5 ? -0.065 : 0;
  if (isBikeKind(parts.kind)) {
    const leanTarget = -steer * Math.min(1, Math.abs(speed) / 14) * 0.28;
    parts.chassis.rotation.z = THREE.MathUtils.damp(parts.chassis.rotation.z, leanTarget, 10, dt);
    parts.wheeliePivot.rotation.x = THREE.MathUtils.damp(
      parts.wheeliePivot.rotation.x,
      wheelieAngle + brakePitch,
      10,
      dt
    );
  } else {
    const rollTarget = steer * Math.min(1, Math.abs(speed) / 18) * 0.055;
    parts.chassis.rotation.z = THREE.MathUtils.damp(parts.chassis.rotation.z, rollTarget, 9, dt);
    parts.wheeliePivot.rotation.x = THREE.MathUtils.damp(
      parts.wheeliePivot.rotation.x,
      wheelieAngle * 0.35 + brakePitch * 0.65,
      10,
      dt
    );
  }

  // Front wheel steering angle
  const steerAngle = -steer * (isBikeKind(parts.kind) || parts.kind === 'auto' ? 0.36 : 0.42);
  for (const pivot of parts.frontSteerPivots) {
    pivot.rotation.y = THREE.MathUtils.damp(pivot.rotation.y, steerAngle, 14, dt);
  }

  // Tire rolling rotation (-X is forward rolling toward -Z; reverses cleanly when backing up)
  const spinDelta = (wheelRollSpeed / Math.max(0.2, parts.wheelRadius)) * dt;
  for (const wheel of parts.wheels) {
    wheel.rotation.x -= spinDelta;
  }

  // Nitro flame booster flicker
  for (const flame of parts.nitroFlames) {
    flame.visible = nitroActive;
    if (nitroActive) {
      const flicker = 0.85 + Math.sin(elapsed * 55) * 0.35;
      flame.scale.set(1, flicker, 1);
    }
  }

  // Dynamic shadow scaling with jump altitude
  const sScale = Math.max(0.45, 1.0 - altitude * 0.14);
  parts.shadow.scale.set(sScale, sScale, 1);
  (parts.shadow.material as THREE.MeshBasicMaterial).opacity = Math.max(0.2, 0.84 - altitude * 0.2);

  if (parts.parkedHalo) {
    const pulse = 1 + Math.sin(elapsed * 3.2) * 0.06;
    parts.parkedHalo.scale.set(pulse, pulse, 1);
  }
}

export function buildStuntRampMesh(width: number, length: number, height: number): THREE.Group {
  const group = new THREE.Group();

  // Hazard yellow-black striped deck texture
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, 256, 512);

  ctx.fillStyle = '#f59e0b';
  for (let y = -64; y < 576; y += 64) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(256, y + 48);
    ctx.lineTo(256, y + 76);
    ctx.lineTo(0, y + 28);
    ctx.closePath();
    ctx.fill();
  }
  // Glowing directional launch chevrons down center
  ctx.fillStyle = '#38bdf8';
  for (let y = 90; y < 480; y += 110) {
    ctx.beginPath();
    ctx.moveTo(128, y);
    ctx.lineTo(188, y + 48);
    ctx.lineTo(164, y + 48);
    ctx.lineTo(128, y + 20);
    ctx.lineTo(92, y + 48);
    ctx.lineTo(68, y + 48);
    ctx.closePath();
    ctx.fill();
  }

  const deckTex = new THREE.CanvasTexture(canvas);
  deckTex.colorSpace = THREE.SRGBColorSpace;

  // Wedge triangle profile extruded along width (low at +Z back entry, high at -Z launch lip!)
  const shape = new THREE.Shape();
  shape.moveTo(-length * 0.5, 0);
  shape.lineTo(length * 0.5, 0);
  shape.lineTo(length * 0.5, height);
  shape.closePath();

  const extrudeGeo = new THREE.ExtrudeGeometry(shape, {
    depth: width,
    bevelEnabled: false,
  });
  // Rotate so length spans along +Z (entry) -> -Z (lip), centered on X
  extrudeGeo.rotateY(Math.PI / 2);
  extrudeGeo.translate(-width * 0.5, 0, 0);

  const sideMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.65,
    metalness: 0.4,
  });
  const deckMat = new THREE.MeshStandardMaterial({
    map: deckTex,
    roughness: 0.48,
    metalness: 0.25,
  });

  const wedge = new THREE.Mesh(extrudeGeo, [sideMat, deckMat]);
  wedge.castShadow = true;
  wedge.receiveShadow = true;
  group.add(wedge);

  // Sloped top launch deck overlay so hazard chevrons render crisply on top surface
  const slopeLen = Math.hypot(length, height);
  const slopeAngle = Math.atan2(height, length);
  const topDeck = new THREE.Mesh(
    new THREE.PlaneGeometry(width * 0.96, slopeLen),
    deckMat
  );
  topDeck.rotation.x = -Math.PI / 2 + slopeAngle;
  topDeck.position.set(0, height * 0.5 + 0.025, 0);
  topDeck.receiveShadow = true;
  group.add(topDeck);

  return group;
}
