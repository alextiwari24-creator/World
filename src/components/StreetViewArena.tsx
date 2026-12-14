import React, { useEffect, useRef } from 'react';
import { useMapsLibrary } from '@vis.gl/react-google-maps';
import type { LivePose } from '../types/game';
import {
  bearingDegrees,
  haversineMeters,
  moveLatLngByMeters,
  shortestAngleDiff,
} from '../utils/geo';
import { triggerGmpQuotaBanner } from '../main';

interface StreetViewArenaProps {
  livePoseRef: React.MutableRefObject<LivePose>;
  dropToken: number;
  dropLat: number;
  dropLng: number;
  onStreetSnap?: (lat: number, lng: number, description?: string) => void;
  onUnavailable?: () => void;
}

interface CachedPano {
  pano: string;
  lat: number;
  lng: number;
  description?: string;
  links: Array<{ pano: string; heading: number }>;
}

const MAX_PANO_CACHE = 220;
const MAX_PREFETCHED_URLS = 900;

export const StreetViewArena: React.FC<StreetViewArenaProps> = ({
  livePoseRef,
  dropToken,
  dropLat,
  dropLng,
  onStreetSnap,
  onUnavailable,
}) => {
  const streetViewLib = useMapsLibrary('streetView');
  const containerRef = useRef<HTMLDivElement | null>(null);
  const panoRef = useRef<google.maps.StreetViewPanorama | null>(null);
  const svServiceRef = useRef<google.maps.StreetViewService | null>(null);

  const lastPanoPosRef = useRef<{ lat: number; lng: number }>({ lat: dropLat, lng: dropLng });
  const currentPanoIdRef = useRef<string>('');
  const lastLookupAtRef = useRef<number>(0);
  const lastAheadProbeAtRef = useRef<number>(0);
  const lastPanoSwitchAtRef = useRef<number>(0);
  const isLookingUpRef = useRef<boolean>(false);

  // Spatial + PanoID LRU cache & HTTP tile pre-warmer
  const panoCacheRef = useRef<Map<string, CachedPano>>(new Map());
  const inFlightPanoRef = useRef<Set<string>>(new Set());
  const prefetchedUrlsRef = useRef<Set<string>>(new Set());
  const helpersRef = useRef<{
    storeCachedPano: (data: google.maps.StreetViewPanoramaData) => CachedPano | null;
    warmTileImages: (data: google.maps.StreetViewPanoramaData, warmZoom2?: boolean) => void;
    prefetchAdjacentLinks: () => void;
  } | null>(null);

  const callbacksRef = useRef({ onStreetSnap, onUnavailable });
  callbacksRef.current = { onStreetSnap, onUnavailable };

  // Initialize single StreetViewPanorama instance
  useEffect(() => {
    if (!streetViewLib || !containerRef.current || panoRef.current) return;

    const { StreetViewPanorama, StreetViewService } = streetViewLib;
    const sv = new StreetViewService();
    svServiceRef.current = sv;

    const initialPose = livePoseRef.current;
    const panorama = new StreetViewPanorama(containerRef.current, {
      pov: { heading: initialPose.camHeading, pitch: initialPose.camPitch },
      zoom: initialPose.camZoom,
      visible: false,
      addressControl: false,
      linksControl: false,
      panControl: false,
      zoomControl: false,
      fullscreenControl: false,
      enableCloseButton: false,
      clickToGo: false,
      scrollwheel: false,
      disableDefaultUI: true,
      motionTracking: false,
      motionTrackingControl: false,
    });

    const warmTileImages = (data: google.maps.StreetViewPanoramaData, warmZoom2 = false) => {
      const tiles = data.tiles as
        | (google.maps.StreetViewTileData & {
            getTileUrl?: (panoId: string, zoom: number, x: number, y: number) => string;
          })
        | undefined;
      const panoId = data.location?.pano;
      if (!panoId || !tiles || typeof tiles.getTileUrl !== 'function') return;

      const prefetched = prefetchedUrlsRef.current;
      if (prefetched.size > MAX_PREFETCHED_URLS) {
        prefetched.clear();
      }

      try {
        const queueUrl = (url: string) => {
          if (!url || prefetched.has(url)) return;
          prefetched.add(url);
          const img = new Image();
          img.decoding = 'async';
          img.src = url;
        };

        // Always warm zoom 0 & zoom 1 (2x1 grid) so node swap renders immediately without blanks
        queueUrl(tiles.getTileUrl(panoId, 0, 0, 0));
        for (let y = 0; y < 1; y++) {
          for (let x = 0; x < 2; x++) {
            queueUrl(tiles.getTileUrl(panoId, 1, x, y));
          }
        }

        // Also warm crisp horizon-band zoom 2 tiles (4x2) for primary forward nodes
        if (warmZoom2) {
          for (let y = 0; y < 2; y++) {
            for (let x = 0; x < 4; x++) {
              queueUrl(tiles.getTileUrl(panoId, 2, x, y));
            }
          }
        }
      } catch {
        // Ignore if custom getTileUrl is unavailable
      }
    };

    const storeCachedPano = (data: google.maps.StreetViewPanoramaData): CachedPano | null => {
      const loc = data.location;
      if (!loc?.pano || !loc.latLng) return null;
      const cache = panoCacheRef.current;
      const entry: CachedPano = {
        pano: loc.pano,
        lat: loc.latLng.lat(),
        lng: loc.latLng.lng(),
        description: loc.description || loc.shortDescription || undefined,
        links: (data.links || []).flatMap((l) =>
          l?.pano && typeof l.heading === 'number' ? [{ pano: l.pano, heading: l.heading }] : []
        ),
      };
      if (cache.has(entry.pano)) {
        cache.delete(entry.pano);
      }
      cache.set(entry.pano, entry);
      if (cache.size > MAX_PANO_CACHE) {
        const oldestKey = cache.keys().next().value;
        if (oldestKey) cache.delete(oldestKey);
      }
      return entry;
    };

    const getTravelHeading = () => {
      const pose = livePoseRef.current;
      return pose.speed > 0.6 ? pose.heading : pose.camHeading;
    };

    const prefetchPanoById = (panoId: string, hopsRemaining: number, warmZoom2: boolean) => {
      if (!panoId) return;
      const existing = panoCacheRef.current.get(panoId);
      if (existing) {
        if (hopsRemaining > 0) {
          const travelH = getTravelHeading();
          const forwardLink = [...existing.links].sort(
            (a, b) =>
              Math.abs(shortestAngleDiff(travelH, a.heading)) -
              Math.abs(shortestAngleDiff(travelH, b.heading))
          )[0];
          if (forwardLink) prefetchPanoById(forwardLink.pano, hopsRemaining - 1, hopsRemaining >= 2);
        }
        return;
      }
      if (inFlightPanoRef.current.has(panoId)) return;
      inFlightPanoRef.current.add(panoId);

      sv.getPanorama({ pano: panoId })
        .then(({ data }: google.maps.StreetViewResponse) => {
          const saved = storeCachedPano(data);
          warmTileImages(data, warmZoom2);
          if (saved && hopsRemaining > 0) {
            const travelH = getTravelHeading();
            const forwardLink = [...saved.links].sort(
              (a, b) =>
                Math.abs(shortestAngleDiff(travelH, a.heading)) -
                Math.abs(shortestAngleDiff(travelH, b.heading))
            )[0];
            if (forwardLink) {
              prefetchPanoById(forwardLink.pano, hopsRemaining - 1, hopsRemaining >= 2);
            }
          }
        })
        .catch(() => {})
        .finally(() => {
          inFlightPanoRef.current.delete(panoId);
        });
    };

    const prefetchAdjacentLinks = () => {
      const links = panorama.getLinks();
      if (!links || links.length === 0) return;
      const travelH = getTravelHeading();
      const sorted = links
        .flatMap((l) =>
          l?.pano && typeof l.heading === 'number' ? [{ pano: l.pano, heading: l.heading }] : []
        )
        .sort(
          (a, b) =>
            Math.abs(shortestAngleDiff(travelH, a.heading)) -
            Math.abs(shortestAngleDiff(travelH, b.heading))
        );

      // Deep 3-hop prefetch straight ahead in direction of movement, 1-hop on side streets
      sorted.slice(0, 4).forEach((link, idx) => {
        prefetchPanoById(link.pano, idx === 0 ? 3 : 0, idx <= 1);
      });
    };

    helpersRef.current = {
      storeCachedPano,
      warmTileImages,
      prefetchAdjacentLinks,
    };

    const posListener = panorama.addListener('position_changed', () => {
      const pos = panorama.getPosition();
      if (pos) {
        lastPanoPosRef.current = { lat: pos.lat(), lng: pos.lng() };
      }
    });

    const panoListener = panorama.addListener('pano_changed', () => {
      currentPanoIdRef.current = panorama.getPano();
      prefetchAdjacentLinks();
    });

    const linksListener = panorama.addListener('links_changed', () => {
      prefetchAdjacentLinks();
    });

    const statusListener = panorama.addListener('status_changed', () => {
      const st = String(panorama.getStatus());
      if (isLookingUpRef.current) return;
      if (st === 'UNKNOWN_ERROR' || (st === 'ZERO_RESULTS' && currentPanoIdRef.current !== '')) {
        callbacksRef.current.onUnavailable?.();
      }
    });

    panoRef.current = panorama;

    // 60fps zero-React-lag POV, optical walking stride, proactive lookahead, and hysteresis node stepping
    let rafId = 0;
    let lastHeading = -9999;
    let lastPitch = -9999;
    let lastZoom = -9999;
    let walkStridePhase = 0;
    let smoothStrideZoom = 0;
    let lastTickTime = performance.now();

    const syncFrame = (now: number) => {
      const dt = Math.min(0.05, (now - lastTickTime) / 1000);
      lastTickTime = now;
      const pose = livePoseRef.current;

      // 1. Instant 60fps POV sync + velocity-scaled walking head-bob
      if (pose.speed > 0.45 && pose.altitude <= 0.06) {
        walkStridePhase += dt * Math.min(18, 4.8 + pose.speed * 0.92);
      }
      const headBobPitch =
        pose.speed > 0.45 && pose.altitude <= 0.06
          ? Math.sin(walkStridePhase * 2) * Math.min(0.32, (pose.speed / 12) * 0.28)
          : 0;
      const targetPitch = pose.camPitch + headBobPitch;

      if (
        Math.abs(shortestAngleDiff(lastHeading, pose.camHeading)) > 0.04 ||
        Math.abs(lastPitch - targetPitch) > 0.04
      ) {
        panorama.setPov({ heading: pose.camHeading, pitch: targetPitch });
        lastHeading = pose.camHeading;
        lastPitch = targetPitch;
      }

      // 2. Smooth optical forward stride zoom between Street View nodes
      const distMoved = haversineMeters(
        lastPanoPosRef.current.lat,
        lastPanoPosRef.current.lng,
        pose.lat,
        pose.lng
      );

      const targetStrideZoom = pose.isMoving
        ? Math.min(0.32, (distMoved / 10) * 0.24 + (pose.speed / 14) * 0.06)
        : 0;
      smoothStrideZoom += (targetStrideZoom - smoothStrideZoom) * Math.min(1, dt * 8);
      const targetZoom = Math.max(0.45, Math.min(2.6, pose.camZoom + smoothStrideZoom));
      if (Math.abs(lastZoom - targetZoom) > 0.008) {
        panorama.setZoom(targetZoom);
        lastZoom = targetZoom;
      }

      // 3. Proactive lookahead prefetch scaled with speed so fast walking/vehicles load blocks BEFORE arrival
      const probeInterval = pose.speed > 13 ? 450 : 900;
      if (pose.speed > 1.2 && now - lastAheadProbeAtRef.current >= probeInterval) {
        lastAheadProbeAtRef.current = now;
        const lookDist = Math.min(48, Math.max(16, pose.speed * 1.45));
        const rad = (pose.heading * Math.PI) / 180;
        const ahead = moveLatLngByMeters(
          pose.lat,
          pose.lng,
          Math.cos(rad) * lookDist,
          Math.sin(rad) * lookDist
        );
        let alreadyCovered = false;
        for (const cached of panoCacheRef.current.values()) {
          if (haversineMeters(ahead.lat, ahead.lng, cached.lat, cached.lng) < 12) {
            alreadyCovered = true;
            break;
          }
        }
        if (!alreadyCovered) {
          sv.getPanorama({
            location: ahead,
            radius: 45,
            preference: streetViewLib.StreetViewPreference.NEAREST,
            source: streetViewLib.StreetViewSource.OUTDOOR,
          })
            .then(({ data }: google.maps.StreetViewResponse) => {
              const saved = storeCachedPano(data);
              warmTileImages(data, true);
              if (saved) {
                const travelH = getTravelHeading();
                const forward = [...saved.links].sort(
                  (a, b) =>
                    Math.abs(shortestAngleDiff(travelH, a.heading)) -
                    Math.abs(shortestAngleDiff(travelH, b.heading))
                )[0];
                if (forward) prefetchPanoById(forward.pano, 1, false);
              }
            })
            .catch(() => {});
        }
      }

      // 4. Voronoi hysteresis stepping (adapts cadence smoothly for walking vs high-speed vehicles)
      const sinceSwitch = now - lastPanoSwitchAtRef.current;
      const minSwitchGap = pose.speed > 13 ? 220 : 360;
      if (!isLookingUpRef.current && distMoved >= 6.8 && sinceSwitch >= minSwitchGap) {
        const moveBearing = bearingDegrees(
          lastPanoPosRef.current.lat,
          lastPanoPosRef.current.lng,
          pose.lat,
          pose.lng
        );
        const links = panorama.getLinks();
        let stepped = false;

        if (links && links.length > 0) {
          let bestCached: CachedPano | null = null;
          let bestCachedDist = distMoved - 1.3;

          for (const link of links) {
            if (!link?.pano) continue;
            const cached = panoCacheRef.current.get(link.pano);
            if (!cached) continue;
            const dToNext = haversineMeters(pose.lat, pose.lng, cached.lat, cached.lng);
            if (dToNext < bestCachedDist) {
              bestCachedDist = dToNext;
              bestCached = cached;
            }
          }

          if (bestCached) {
            lastPanoPosRef.current = { lat: bestCached.lat, lng: bestCached.lng };
            currentPanoIdRef.current = bestCached.pano;
            lastPanoSwitchAtRef.current = now;
            smoothStrideZoom *= 0.25;
            panorama.setPano(bestCached.pano);
            stepped = true;
          } else if (distMoved >= 10.5 && distMoved < 28) {
            let bestLink: google.maps.StreetViewLink | null = null;
            let bestDiff = 52;
            for (const link of links) {
              if (!link || typeof link.heading !== 'number' || !link.pano) continue;
              const diff = Math.abs(shortestAngleDiff(moveBearing, link.heading));
              if (diff < bestDiff) {
                bestDiff = diff;
                bestLink = link;
              }
            }
            if (bestLink?.pano) {
              currentPanoIdRef.current = bestLink.pano;
              lastPanoSwitchAtRef.current = now;
              smoothStrideZoom *= 0.25;
              panorama.setPano(bestLink.pano);
              stepped = true;
            }
          }
        }

        // 5. Spatial LRU cache lookup before falling back to StreetViewService
        if (!stepped && distMoved >= 12) {
          let bestLocal: CachedPano | null = null;
          let bestLocalDist = 11.5;
          for (const cached of panoCacheRef.current.values()) {
            if (cached.pano === currentPanoIdRef.current) continue;
            const d = haversineMeters(pose.lat, pose.lng, cached.lat, cached.lng);
            if (d < bestLocalDist) {
              bestLocalDist = d;
              bestLocal = cached;
            }
          }

          if (bestLocal) {
            lastPanoPosRef.current = { lat: bestLocal.lat, lng: bestLocal.lng };
            currentPanoIdRef.current = bestLocal.pano;
            lastPanoSwitchAtRef.current = now;
            smoothStrideZoom *= 0.25;
            panorama.setPano(bestLocal.pano);
          } else if (now - lastLookupAtRef.current >= 420) {
            lastLookupAtRef.current = now;
            isLookingUpRef.current = true;
            sv.getPanorama({
              location: { lat: pose.lat, lng: pose.lng },
              radius: 55,
              preference: streetViewLib.StreetViewPreference.NEAREST,
              source: streetViewLib.StreetViewSource.OUTDOOR,
            })
              .catch(() =>
                sv.getPanorama({
                  location: { lat: pose.lat, lng: pose.lng },
                  radius: 95,
                  preference: streetViewLib.StreetViewPreference.NEAREST,
                  source: streetViewLib.StreetViewSource.DEFAULT,
                })
              )
              .then(({ data }: google.maps.StreetViewResponse) => {
                const saved = storeCachedPano(data);
                warmTileImages(data, true);
                if (saved && saved.pano !== panorama.getPano()) {
                  lastPanoPosRef.current = { lat: saved.lat, lng: saved.lng };
                  currentPanoIdRef.current = saved.pano;
                  lastPanoSwitchAtRef.current = performance.now();
                  smoothStrideZoom *= 0.25;
                  panorama.setPano(saved.pano);
                  panorama.setVisible(true);
                }
              })
              .catch((err: unknown) => {
                const msg = String(err);
                if (msg.includes('OVER_QUERY_LIMIT') || msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429')) {
                  triggerGmpQuotaBanner();
                  return;
                }
                if (distMoved > 42 && (msg.includes('ZERO_RESULTS') || msg.includes('NOT_FOUND'))) {
                  callbacksRef.current.onUnavailable?.();
                }
              })
              .finally(() => {
                isLookingUpRef.current = false;
              });
          }
        }
      }

      rafId = requestAnimationFrame(syncFrame);
    };

    rafId = requestAnimationFrame(syncFrame);

    return () => {
      cancelAnimationFrame(rafId);
      posListener.remove();
      panoListener.remove();
      linksListener.remove();
      statusListener.remove();
      google.maps.event.clearInstanceListeners(panorama);
      helpersRef.current = null;
      panoRef.current = null;
      svServiceRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [streetViewLib]);

  // Snap to new drop location whenever dropToken increments & immediately pre-warm surrounding corridor
  useEffect(() => {
    if (!streetViewLib || !panoRef.current || !svServiceRef.current) return;
    const sv = svServiceRef.current;
    const pano = panoRef.current;
    const { StreetViewPreference, StreetViewSource } = streetViewLib;

    let cancelled = false;
    currentPanoIdRef.current = '';
    isLookingUpRef.current = true;
    lastLookupAtRef.current = performance.now();

    sv.getPanorama({
      location: { lat: dropLat, lng: dropLng },
      radius: 180,
      preference: StreetViewPreference.NEAREST,
      source: StreetViewSource.OUTDOOR,
    })
      .catch((firstErr: unknown) => {
        const msg = String(firstErr);
        if (msg.includes('OVER_QUERY_LIMIT') || msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429')) {
          throw firstErr;
        }
        return sv.getPanorama({
          location: { lat: dropLat, lng: dropLng },
          radius: 320,
          preference: StreetViewPreference.NEAREST,
          source: StreetViewSource.DEFAULT,
        });
      })
      .then(({ data }: google.maps.StreetViewResponse) => {
        if (cancelled) return;
        const loc = data.location;
        if (loc?.pano && loc.latLng) {
          const snappedLat = loc.latLng.lat();
          const snappedLng = loc.latLng.lng();
          lastPanoPosRef.current = { lat: snappedLat, lng: snappedLng };
          currentPanoIdRef.current = loc.pano;
          helpersRef.current?.storeCachedPano(data);
          helpersRef.current?.warmTileImages(data, true);
          panoramaSetSafe(pano, loc.pano);
          helpersRef.current?.prefetchAdjacentLinks();
          callbacksRef.current.onStreetSnap?.(
            snappedLat,
            snappedLng,
            loc.description || loc.shortDescription || undefined
          );
        } else {
          callbacksRef.current.onUnavailable?.();
        }
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const msg = String(err);
        if (msg.includes('OVER_QUERY_LIMIT') || msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429')) {
          triggerGmpQuotaBanner();
          return;
        }
        callbacksRef.current.onUnavailable?.();
      })
      .finally(() => {
        isLookingUpRef.current = false;
      });

    function panoramaSetSafe(targetPano: google.maps.StreetViewPanorama, panoId: string) {
      targetPano.setPano(panoId);
      targetPano.setVisible(true);
    }

    return () => {
      cancelled = true;
    };
  }, [streetViewLib, dropToken, dropLat, dropLng]);

  return (
    <div
      ref={containerRef}
      className="w-full h-full min-w-[200px] min-h-[200px] bg-slate-950"
    />
  );
};
