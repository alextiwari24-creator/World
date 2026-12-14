import React, { useEffect } from 'react';
import { AltitudeMode, Pin, useMapsLibrary } from '@vis.gl/react-google-maps';
import {
  GestureHandling,
  Map3D,
  MapMode,
  Marker3D,
} from '@vis.gl/react-google-maps/3d';
import type { BeaconItem, PlayerState } from '../types/game';

interface Aerial3DArenaProps {
  playerLat: number;
  playerLng: number;
  cameraHeading: number;
  peers: PlayerState[];
  beacons: BeaconItem[];
  onUnavailable?: () => void;
}

export const Aerial3DArena: React.FC<Aerial3DArenaProps> = ({
  playerLat,
  playerLng,
  cameraHeading,
  peers,
  beacons,
  onUnavailable,
}) => {
  const maps3dLib = useMapsLibrary('maps3d');
  const markerLib = useMapsLibrary('marker');

  // Fallback automatically to AI 3D world if maps3d library fails to load within 6s
  useEffect(() => {
    if (maps3dLib && markerLib) return;
    const timer = window.setTimeout(() => {
      if (!maps3dLib || !markerLib) {
        onUnavailable?.();
      }
    }, 6000);
    return () => window.clearTimeout(timer);
  }, [maps3dLib, markerLib, onUnavailable]);

  if (!maps3dLib || !markerLib) {
    return (
      <div className="w-full h-full bg-slate-950 flex items-center justify-center text-xs text-slate-300">
        Loading 3D City view...
      </div>
    );
  }

  return (
    <div className="w-full h-full bg-slate-950">
      <Map3D
        internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
        mode={MapMode.HYBRID}
        gestureHandling={GestureHandling.GREEDY}
        center={{ lat: playerLat, lng: playerLng, altitude: 6 }}
        range={52}
        heading={cameraHeading}
        tilt={67}
        roll={0}
        onError={() => onUnavailable?.()}
        style={{ width: '100%', height: '100%' }}
      >
        {beacons.map((b) => (
          <Marker3D
            key={b.id}
            position={{ lat: b.lat, lng: b.lng, altitude: 14 }}
            altitudeMode={AltitudeMode.RELATIVE_TO_GROUND}
            extruded
            label={b.label}
          >
            <Pin
              background={b.kind === 'crown' ? '#f59e0b' : b.kind === 'boost' ? '#06b6d4' : '#10b981'}
              borderColor="#0f172a"
              glyphColor="#ffffff"
              scale={0.9}
            />
          </Marker3D>
        ))}
        {peers.map((p) => (
          <Marker3D
            key={p.id}
            position={{ lat: p.lat, lng: p.lng, altitude: 10 }}
            altitudeMode={AltitudeMode.RELATIVE_TO_GROUND}
            extruded
            label={p.name}
          >
            <Pin
              background={p.color}
              borderColor="#ffffff"
              glyphColor="#ffffff"
              scale={0.85}
            />
          </Marker3D>
        ))}
      </Map3D>
    </div>
  );
};
