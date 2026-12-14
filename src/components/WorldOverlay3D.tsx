import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type {
  AiWorldBlueprint,
  BeaconItem,
  HairStyle,
  LivePose,
  PlayerState,
  StuntRamp,
  VehicleItem,
  VehicleKind,
  WorldViewMode,
} from '../types/game';
import { latLngToLocalMeters } from '../utils/geo';
import {
  animateCharacterRig,
  buildBeaconMesh,
  buildCharacterRig,
  disposeObject3D,
  type CharacterParts,
} from '../three/CharacterRig';
import {
  animateVehicleMesh,
  buildStuntRampMesh,
  buildVehicleMesh,
  isBikeKind,
  type VehicleParts,
} from '../three/VehicleRig';
import {
  buildAiWorldScene,
  updateAiWorldTransform,
  type AiWorldParts,
} from '../three/AiWorldScene';

export interface WorldOverlayProps {
  livePoseRef: React.MutableRefObject<LivePose>;
  selfColor: string;
  selfAccent: string;
  selfSkinTone: string;
  selfHairColor: string;
  selfHairStyle: HairStyle;
  selfPantsColor: string;
  activeVehicleColor?: string;
  worldMode: WorldViewMode;
  peers: PlayerState[];
  beacons: BeaconItem[];
  vehicles: VehicleItem[];
  stuntRamps: StuntRamp[];
  aiWorldBlueprint: AiWorldBlueprint | null;
  renderAiWorld: boolean;
}

interface DustPuff {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
}

const PEER_SKIN_TONES = ['#eec2a2', '#d9a077', '#c68863', '#8d583c', '#f1c7a6'];
const PEER_HAIR_COLORS = ['#181412', '#2c1e16', '#4a3222', '#111827'];
const PEER_HAIR_STYLES: HairStyle[] = ['fade', 'crop', 'spiky', 'bun'];

function hashString(str: string): number {
  let h = 0;
  for (let i = 0; i < str.length; i++) {
    h = (h * 31 + str.charCodeAt(i)) | 0;
  }
  return Math.abs(h);
}

export const WorldOverlay3D: React.FC<WorldOverlayProps> = (props) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const stateRef = useRef<WorldOverlayProps>(props);
  stateRef.current = props;

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });

    const isSoftwareGl = (() => {
      try {
        const gl = renderer.getContext();
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
        const gpu = String(gl.getParameter(param));
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.18;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setClearColor(0x000000, 0);
    renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);

    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const initAspect = (container.clientWidth || window.innerWidth) / Math.max(1, container.clientHeight || window.innerHeight);
    const camera = new THREE.PerspectiveCamera(58, initAspect, 0.1, 600);
    camera.rotation.order = 'YXZ';

    let envTarget: THREE.WebGLRenderTarget | null = null;
    if (!isSoftwareGl) {
      const pmremGenerator = new THREE.PMREMGenerator(renderer);
      envTarget = pmremGenerator.fromScene(new RoomEnvironment(), 0.06);
      scene.environment = envTarget.texture;
      pmremGenerator.dispose();
    }

    const hemi = new THREE.HemisphereLight(0xe0f2fe, 0x334155, isSoftwareGl ? 1.28 : 0.98);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff7ed, isSoftwareGl ? 2.15 : 2.35);
    keyLight.position.set(12, 24, 10);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(isSoftwareGl ? 512 : 1024, isSoftwareGl ? 512 : 1024);
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 75;
    keyLight.shadow.camera.left = -22;
    keyLight.shadow.camera.right = 22;
    keyLight.shadow.camera.top = 22;
    keyLight.shadow.camera.bottom = -22;
    keyLight.shadow.bias = -0.0004;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x7dd3fc, 0.72);
    rimLight.position.set(-8, 7, -10);
    scene.add(rimLight);

    // Asphalt shadow-catcher plane right at ground level (used over real Street View / 3D Map)
    const catcherGeo = new THREE.PlaneGeometry(28, 28);
    const catcherMat = new THREE.ShadowMaterial({ opacity: 0.48 });
    const shadowCatcher = new THREE.Mesh(catcherGeo, catcherMat);
    shadowCatcher.rotation.x = -Math.PI / 2;
    shadowCatcher.position.set(0, 0.003, 0);
    shadowCatcher.receiveShadow = true;
    scene.add(shadowCatcher);

    // Pooled footstep, tire-smoke & landing dust puffs
    const dustGeo = new THREE.SphereGeometry(0.11, 6, 6);
    const dustPool: DustPuff[] = [];
    for (let i = 0; i < 20; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xcbd5e1,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(dustGeo, mat);
      mesh.visible = false;
      scene.add(mesh);
      dustPool.push({ mesh, vx: 0, vy: 0, vz: 0, life: 0, maxLife: 0.48 });
    }
    let dustIdx = 0;
    const spawnDust = (x: number, z: number, count: number, spread = 0.85) => {
      for (let i = 0; i < count; i++) {
        const p = dustPool[dustIdx % dustPool.length];
        dustIdx++;
        p.mesh.position.set(
          x + (Math.random() - 0.5) * 0.4,
          0.05 + Math.random() * 0.06,
          z + (Math.random() - 0.5) * 0.4
        );
        p.vx = (Math.random() - 0.5) * spread;
        p.vy = 0.45 + Math.random() * 0.75;
        p.vz = (Math.random() - 0.5) * spread;
        p.life = p.maxLife;
        p.mesh.visible = true;
      }
    };

    let activeSelfKey = [
      stateRef.current.selfColor,
      stateRef.current.selfAccent,
      stateRef.current.selfSkinTone,
      stateRef.current.selfHairColor,
      stateRef.current.selfHairStyle,
      stateRef.current.selfPantsColor,
    ].join('|');

    let selfRig = buildCharacterRig({
      primaryColorHex: stateRef.current.selfColor,
      accentColorHex: stateRef.current.selfAccent,
      skinTone: stateRef.current.selfSkinTone,
      hairColor: stateRef.current.selfHairColor,
      hairStyle: stateRef.current.selfHairStyle,
      pantsColor: stateRef.current.selfPantsColor,
    });
    scene.add(selfRig.root);

    let aiWorldParts: AiWorldParts | null = null;
    let activeAiBlueprintRef: AiWorldBlueprint | null = null;

    let selfVehicleRig: { kind: VehicleKind; color: string; parts: VehicleParts } | null = null;
    const peerRigs: Record<string, { rig: CharacterParts; color: string }> = {};
    const peerVehicleRigs: Record<string, { kind: VehicleKind; parts: VehicleParts }> = {};
    const parkedVehicleRigs: Record<string, { kind: VehicleKind; color: string; parts: VehicleParts }> = {};
    const beaconMeshes: Record<string, THREE.Group> = {};
    const rampMeshes: Record<string, THREE.Group> = {};

    const handleContextLost = (e: Event) => {
      e.preventDefault();
    };
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost);

    const handleResize = () => {
      const w = container.clientWidth || window.innerWidth;
      const h = Math.max(1, container.clientHeight || window.innerHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', handleResize);

    const clock = new THREE.Clock();
    let frameId = 0;
    let disposed = false;
    let prevStepHalf = 0;
    let prevAlt = 0;
    let tireSmokeTimer = 0;

    function afterDraw(cb: () => void) {
      try {
        const gl = renderer.getContext() as WebGL2RenderingContext;
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        const poll = () => {
          if (disposed) return;
          const status = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
          if (status === gl.UNSIGNALED) {
            frameId = window.setTimeout(poll, 4);
          } else {
            if (sync) gl.deleteSync(sync);
            frameId = window.setTimeout(cb, 16);
          }
        };
        frameId = window.setTimeout(poll, 4);
      } catch {
        frameId = window.setTimeout(cb, 16);
      }
    }

    function tick() {
      if (disposed) return;
      const dt = Math.min(0.06, clock.getDelta());
      const elapsed = clock.elapsedTime;
      const st = stateRef.current;
      const pose = st.livePoseRef.current;

      // Sync Gemini AI Procedural 3D World when real Street View or 3D is unavailable
      if (st.renderAiWorld && st.aiWorldBlueprint) {
        if (activeAiBlueprintRef !== st.aiWorldBlueprint || !aiWorldParts) {
          if (aiWorldParts) {
            scene.remove(aiWorldParts.root);
            disposeObject3D(aiWorldParts.root);
          }
          const maxAniso = isSoftwareGl ? 1 : renderer.capabilities.getMaxAnisotropy();
          aiWorldParts = buildAiWorldScene(st.aiWorldBlueprint, maxAniso);
          scene.add(aiWorldParts.root);
          activeAiBlueprintRef = st.aiWorldBlueprint;
          scene.fog = new THREE.FogExp2(st.aiWorldBlueprint.fogHex, 0.0075);
          keyLight.color.set(st.aiWorldBlueprint.sunColorHex);
          hemi.color.set(st.aiWorldBlueprint.skyHorizonHex);
          shadowCatcher.visible = false;
        }
        updateAiWorldTransform(aiWorldParts, pose.lat, pose.lng);
      } else if (aiWorldParts) {
        scene.remove(aiWorldParts.root);
        disposeObject3D(aiWorldParts.root);
        aiWorldParts = null;
        activeAiBlueprintRef = null;
        scene.fog = null;
        keyLight.color.set(0xfff7ed);
        hemi.color.set(0xe0f2fe);
        shadowCatcher.visible = true;
      }

      const nextSelfKey = [
        st.selfColor,
        st.selfAccent,
        st.selfSkinTone,
        st.selfHairColor,
        st.selfHairStyle,
        st.selfPantsColor,
      ].join('|');

      if (nextSelfKey !== activeSelfKey) {
        scene.remove(selfRig.root);
        disposeObject3D(selfRig.root);
        activeSelfKey = nextSelfKey;
        selfRig = buildCharacterRig({
          primaryColorHex: st.selfColor,
          accentColorHex: st.selfAccent,
          skinTone: st.selfSkinTone,
          hairColor: st.selfHairColor,
          hairStyle: st.selfHairStyle,
          pantsColor: st.selfPantsColor,
        });
        scene.add(selfRig.root);
      }

      // Sync Player's Active Ride Vehicle Mesh
      const activeVehColor = st.activeVehicleColor || '#ef4444';
      if (pose.vehicleType) {
        if (
          !selfVehicleRig ||
          selfVehicleRig.kind !== pose.vehicleType ||
          selfVehicleRig.color !== activeVehColor
        ) {
          if (selfVehicleRig) {
            scene.remove(selfVehicleRig.parts.root);
            disposeObject3D(selfVehicleRig.parts.root);
          }
          const parts = buildVehicleMesh(pose.vehicleType, activeVehColor, false);
          scene.add(parts.root);
          selfVehicleRig = { kind: pose.vehicleType, color: activeVehColor, parts };
        }
      } else if (selfVehicleRig) {
        scene.remove(selfVehicleRig.parts.root);
        disposeObject3D(selfVehicleRig.parts.root);
        selfVehicleRig = null;
      }

      const camHeadingRad = THREE.MathUtils.degToRad(pose.camHeading);
      const camPitchRad = THREE.MathUtils.degToRad(pose.camPitch);

      let targetFov: number;
      if (st.worldMode === 'streetview') {
        const halfHorizRad = Math.atan(1 / Math.pow(1.48, pose.camZoom - 1));
        const baseVertDeg = THREE.MathUtils.radToDeg(
          2 * Math.atan(Math.tan(halfHorizRad) / Math.max(0.85, camera.aspect))
        );
        const speedFovBonus = Math.min(8.5, (pose.speed / 24) * 6.5);
        targetFov = THREE.MathUtils.clamp(baseVertDeg + speedFovBonus, 28, 78);
      } else {
        targetFov = 50 + Math.min(6, (pose.speed / 24) * 5);
      }

      if (Math.abs(camera.fov - targetFov) > 0.12) {
        camera.fov = THREE.MathUtils.damp(camera.fov, targetFov, 12, dt);
        camera.updateProjectionMatrix();
      }

      const shakeAmp = pose.cameraShake;
      const shakeX = shakeAmp > 0.005 ? Math.sin(elapsed * 58) * shakeAmp * 0.08 : 0;
      const shakeY = shakeAmp > 0.005 ? Math.cos(elapsed * 71) * shakeAmp * 0.08 : 0;

      if (st.worldMode === 'streetview') {
        const baseFollowDist =
          pose.vehicleType === 'f1'
            ? 6.6
            : pose.vehicleType === 'car' || pose.vehicleType === 'buggy' || pose.vehicleType === 'thar'
              ? 6.3
              : pose.vehicleType === 'auto'
                ? 5.7
                : pose.vehicleType
                  ? 5.2
                  : 4.65;
        const speedPullback = Math.min(1.25, (pose.speed / 44) * 1.05);
        const followDist = baseFollowDist + speedPullback;
        const baseCamY =
          pose.vehicleType === 'thar'
            ? 3.05
            : pose.vehicleType === 'f1'
              ? 2.48
              : pose.vehicleType === 'car' || pose.vehicleType === 'buggy' || pose.vehicleType === 'auto'
                ? 2.8
                : pose.vehicleType
                  ? 2.55
                  : 2.45;
        const camX = -Math.sin(camHeadingRad) * followDist + shakeX;
        const camZ = Math.cos(camHeadingRad) * followDist;
        const camY = baseCamY + pose.altitude * 0.28 + shakeY;
        camera.position.set(camX, camY, camZ);
        camera.rotation.y = -camHeadingRad;
        camera.rotation.x = camPitchRad;
      } else {
        const chaseDist = st.renderAiWorld ? (pose.vehicleType ? 15.5 : 13.5) : pose.vehicleType ? 12.8 : 11.2;
        const camHeight = st.renderAiWorld ? 6.8 : 4.85;
        const camX = -Math.sin(camHeadingRad) * chaseDist + shakeX;
        const camZ = Math.cos(camHeadingRad) * chaseDist;
        camera.position.set(camX, camHeight + pose.altitude * 0.35 + shakeY, camZ);
        camera.rotation.y = -camHeadingRad;
        camera.rotation.x = THREE.MathUtils.degToRad(st.renderAiWorld ? -24 : -23);
      }

      // Position human character & active vehicle at local origin (0, 0, 0)
      selfRig.root.position.set(0, 0, 0);
      selfRig.root.rotation.y = -THREE.MathUtils.degToRad(pose.heading);
      animateCharacterRig(selfRig, pose.action, pose.altitude, dt, {
        speed: pose.speed,
        turnRate: pose.turnRate,
        vy: pose.vy,
        impactIntensity: pose.impactIntensity,
        vehicleType: pose.vehicleType,
        steerInput: pose.steerInput,
        wheelieAngle: pose.wheelieAngle,
      });

      if (selfVehicleRig) {
        selfVehicleRig.parts.root.position.set(0, 0, 0);
        selfVehicleRig.parts.root.rotation.y = -THREE.MathUtils.degToRad(pose.heading);
        animateVehicleMesh(
          selfVehicleRig.parts,
          pose.speed,
          pose.steerInput,
          pose.altitude,
          dt,
          elapsed,
          pose.wheelieAngle,
          pose.nitroActive,
          pose.signedSpeed,
          Boolean(pose.isBraking)
        );
      }

      if (pose.vehicleType) {
        if (pose.altitude <= 0.08 && (pose.speed > 7.5 || (pose.isBraking && pose.speed > 3.2))) {
          tireSmokeTimer += dt;
          const smokeInterval = pose.isBraking ? 0.045 : 0.08;
          if (tireSmokeTimer >= smokeInterval) {
            tireSmokeTimer = 0;
            const hRad = THREE.MathUtils.degToRad(pose.heading);
            spawnDust(-Math.sin(hRad) * 1.1, Math.cos(hRad) * 1.1, pose.isBraking ? 3 : 2, pose.isBraking ? 1.7 : 1.35);
          }
        }
      } else if (pose.altitude <= 0.06 && pose.speed > 0.8) {
        const curHalf = Math.floor(selfRig.phase / Math.PI);
        if (curHalf !== prevStepHalf) {
          prevStepHalf = curHalf;
          spawnDust(0, 0, pose.speed > 7.5 ? 2 : 1, 0.9);
        }
      }
      if (prevAlt > 0.16 && pose.altitude <= 0.04) {
        const burstCount = Math.min(8, Math.max(3, Math.round(pose.impactIntensity * 7)));
        spawnDust(0, 0, burstCount, 1.4 + pose.impactIntensity * 1.1);
      }
      prevAlt = pose.altitude;

      for (const p of dustPool) {
        if (!p.mesh.visible) continue;
        p.life -= dt;
        if (p.life <= 0) {
          p.mesh.visible = false;
          continue;
        }
        const ratio = p.life / p.maxLife;
        p.mesh.position.x += p.vx * dt;
        p.mesh.position.y += p.vy * dt;
        p.mesh.position.z += p.vz * dt;
        const scale = 0.65 + (1 - ratio) * 1.9;
        p.mesh.scale.setScalar(scale);
        (p.mesh.material as THREE.MeshBasicMaterial).opacity = ratio * 0.42;
      }

      // Update remote players / offline human bots (and their vehicles if riding)
      const activePeerIds: Record<string, boolean> = {};
      for (const peer of st.peers) {
        activePeerIds[peer.id] = true;
        if (!peerRigs[peer.id] || peerRigs[peer.id].color !== peer.color) {
          if (peerRigs[peer.id]) {
            scene.remove(peerRigs[peer.id].rig.root);
            disposeObject3D(peerRigs[peer.id].rig.root);
          }
          const h = hashString(peer.id + peer.name);
          const rig = buildCharacterRig({
            primaryColorHex: peer.color,
            accentColorHex: '#f8fafc',
            skinTone: PEER_SKIN_TONES[h % PEER_SKIN_TONES.length],
            hairColor: PEER_HAIR_COLORS[(h >> 2) % PEER_HAIR_COLORS.length],
            hairStyle: PEER_HAIR_STYLES[(h >> 4) % PEER_HAIR_STYLES.length],
            pantsColor: '#1e293b',
            labelName: peer.name,
          });
          scene.add(rig.root);
          peerRigs[peer.id] = { rig, color: peer.color };
        }

        const entry = peerRigs[peer.id];
        const { x, z } = latLngToLocalMeters(pose.lat, pose.lng, peer.lat, peer.lng);
        entry.rig.root.position.x = THREE.MathUtils.damp(entry.rig.root.position.x, x, 16, dt);
        entry.rig.root.position.z = THREE.MathUtils.damp(entry.rig.root.position.z, z, 16, dt);
        entry.rig.root.rotation.y = -THREE.MathUtils.degToRad(peer.heading);
        const visible = x * x + z * z < 260 * 260;
        entry.rig.root.visible = visible;
        animateCharacterRig(entry.rig, peer.action, peer.altitude, dt, {
          vehicleType: peer.vehicleType ?? null,
        });

        if (peer.vehicleType) {
          if (!peerVehicleRigs[peer.id] || peerVehicleRigs[peer.id].kind !== peer.vehicleType) {
            if (peerVehicleRigs[peer.id]) {
              scene.remove(peerVehicleRigs[peer.id].parts.root);
              disposeObject3D(peerVehicleRigs[peer.id].parts.root);
            }
            const parts = buildVehicleMesh(peer.vehicleType, peer.color, false);
            scene.add(parts.root);
            peerVehicleRigs[peer.id] = { kind: peer.vehicleType, parts };
          }
          const pv = peerVehicleRigs[peer.id];
          pv.parts.root.position.set(entry.rig.root.position.x, 0, entry.rig.root.position.z);
          pv.parts.root.rotation.y = entry.rig.root.rotation.y;
          pv.parts.root.visible = visible;
          animateVehicleMesh(pv.parts, peer.action === 'drive' ? 16 : 0, 0, peer.altitude, dt, elapsed);
        } else if (peerVehicleRigs[peer.id]) {
          scene.remove(peerVehicleRigs[peer.id].parts.root);
          disposeObject3D(peerVehicleRigs[peer.id].parts.root);
          delete peerVehicleRigs[peer.id];
        }
      }

      for (const id of Object.keys(peerRigs)) {
        if (!activePeerIds[id]) {
          scene.remove(peerRigs[id].rig.root);
          disposeObject3D(peerRigs[id].rig.root);
          delete peerRigs[id];
          if (peerVehicleRigs[id]) {
            scene.remove(peerVehicleRigs[id].parts.root);
            disposeObject3D(peerVehicleRigs[id].parts.root);
            delete peerVehicleRigs[id];
          }
        }
      }

      // Render Parked Rideable Vehicles on the Street
      const activeVehicleIds: Record<string, boolean> = {};
      for (const v of st.vehicles) {
        activeVehicleIds[v.id] = true;
        if (
          !parkedVehicleRigs[v.id] ||
          parkedVehicleRigs[v.id].kind !== v.kind ||
          parkedVehicleRigs[v.id].color !== v.color
        ) {
          if (parkedVehicleRigs[v.id]) {
            scene.remove(parkedVehicleRigs[v.id].parts.root);
            disposeObject3D(parkedVehicleRigs[v.id].parts.root);
          }
          const parts = buildVehicleMesh(v.kind, v.color, true);
          scene.add(parts.root);
          parkedVehicleRigs[v.id] = { kind: v.kind, color: v.color, parts };
        }
        const pv = parkedVehicleRigs[v.id];
        const { x, z } = latLngToLocalMeters(pose.lat, pose.lng, v.lat, v.lng);
        pv.parts.root.position.set(x, 0, z);
        pv.parts.root.rotation.y = -THREE.MathUtils.degToRad(v.heading);
        pv.parts.root.visible = x * x + z * z < 280 * 280;
        animateVehicleMesh(pv.parts, 0, 0, 0, dt, elapsed);
      }

      for (const id of Object.keys(parkedVehicleRigs)) {
        if (!activeVehicleIds[id]) {
          scene.remove(parkedVehicleRigs[id].parts.root);
          disposeObject3D(parkedVehicleRigs[id].parts.root);
          delete parkedVehicleRigs[id];
        }
      }

      // Update 3D Supply Beacons
      const activeBeaconIds: Record<string, boolean> = {};
      for (const b of st.beacons) {
        activeBeaconIds[b.id] = true;
        if (!beaconMeshes[b.id]) {
          const mesh = buildBeaconMesh(b.kind);
          scene.add(mesh);
          beaconMeshes[b.id] = mesh;
        }
        const bGroup = beaconMeshes[b.id];
        const { x, z } = latLngToLocalMeters(pose.lat, pose.lng, b.lat, b.lng);
        bGroup.position.set(x, 0, z);
        bGroup.visible = x * x + z * z < 280 * 280;
        const crystal = bGroup.getObjectByName('crystal');
        const ring = bGroup.getObjectByName('ring');
        if (crystal) {
          crystal.rotation.y = elapsed * 2.1;
          crystal.position.y = 1.32 + Math.sin(elapsed * 3) * 0.16;
        }
        if (ring) {
          ring.rotation.z = elapsed * 1.4;
        }
      }

      for (const id of Object.keys(beaconMeshes)) {
        if (!activeBeaconIds[id]) {
          scene.remove(beaconMeshes[id]);
          disposeObject3D(beaconMeshes[id]);
          delete beaconMeshes[id];
        }
      }

      // Update 3D Stunt Mega Ramps
      const activeRampIds: Record<string, boolean> = {};
      for (const r of st.stuntRamps) {
        activeRampIds[r.id] = true;
        if (!rampMeshes[r.id]) {
          const mesh = buildStuntRampMesh(r.width, r.length, r.height);
          scene.add(mesh);
          rampMeshes[r.id] = mesh;
        }
        const rMesh = rampMeshes[r.id];
        const { x, z } = latLngToLocalMeters(pose.lat, pose.lng, r.lat, r.lng);
        rMesh.position.set(x, 0, z);
        rMesh.rotation.y = -THREE.MathUtils.degToRad(r.heading);
        rMesh.visible = x * x + z * z < 280 * 280;
      }

      for (const id of Object.keys(rampMeshes)) {
        if (!activeRampIds[id]) {
          scene.remove(rampMeshes[id]);
          disposeObject3D(rampMeshes[id]);
          delete rampMeshes[id];
        }
      }

      renderer.render(scene, camera);

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    }

    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      window.removeEventListener('resize', handleResize);
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
      if (aiWorldParts) disposeObject3D(aiWorldParts.root);
      disposeObject3D(selfRig.root);
      if (selfVehicleRig) disposeObject3D(selfVehicleRig.parts.root);
      for (const entry of Object.values(peerRigs)) {
        disposeObject3D(entry.rig.root);
      }
      for (const pv of Object.values(peerVehicleRigs)) {
        disposeObject3D(pv.parts.root);
      }
      for (const pv of Object.values(parkedVehicleRigs)) {
        disposeObject3D(pv.parts.root);
      }
      for (const mesh of Object.values(beaconMeshes)) {
        disposeObject3D(mesh);
      }
      for (const mesh of Object.values(rampMeshes)) {
        disposeObject3D(mesh);
      }
      catcherGeo.dispose();
      catcherMat.dispose();
      dustGeo.dispose();
      for (const p of dustPool) {
        (p.mesh.material as THREE.Material).dispose();
      }
      envTarget?.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  return (
    <div className="absolute inset-0 z-10 pointer-events-none" aria-hidden="true">
      {!props.renderAiWorld && (
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            background:
              'radial-gradient(circle at 50% 50%, rgba(2,6,23,0) 58%, rgba(2,6,23,0.34) 100%)',
          }}
        />
      )}
      <div ref={mountRef} className="w-full h-full" />
    </div>
  );
};
