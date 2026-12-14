import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
void testConnection();

export type ValidSkinId = 'rohan' | 'aarav' | 'priya' | 'vikram';

export interface RiderCloudProfile {
  ownerId: string;
  displayName: string;
  skinId: ValidSkinId;
  bestScore: number;
  totalTags: number;
  lastDropLabel: string;
  lastDropLat: number;
  lastDropLng: number;
}

export interface LeaderboardEntryRecord {
  ownerId: string;
  displayName: string;
  skinId: ValidSkinId;
  bestScore: number;
  totalTags: number;
  cityLabel: string;
  isPublic: boolean;
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function sanitizeRiderName(raw: string): string {
  const trimmed = raw.trim().slice(0, 24);
  return trimmed || 'Rohan';
}

export function sanitizeCityLabel(raw: string): string {
  const trimmed = raw.trim().slice(0, 60);
  return trimmed || 'Mumbai Marine Drive';
}

export function sanitizeSkinId(raw: string): ValidSkinId {
  if (raw === 'rohan' || raw === 'aarav' || raw === 'priya' || raw === 'vikram') {
    return raw;
  }
  return 'rohan';
}

export async function signInWithGoogle(): Promise<User> {
  const cred = await signInWithPopup(auth, googleProvider);
  return cred.user;
}

export async function signOutFirebase(): Promise<void> {
  await signOut(auth);
}

export async function loadRiderProfile(uid: string): Promise<RiderCloudProfile | null> {
  const currentUid = auth.currentUser?.uid;
  if (!currentUid || currentUid !== uid || !auth.currentUser?.emailVerified) return null;

  const path = `players/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'players', uid));
    if (!snap.exists()) return null;
    const data = snap.data();
    return {
      ownerId: String(data.ownerId || uid),
      displayName: sanitizeRiderName(String(data.displayName || 'Rohan')),
      skinId: sanitizeSkinId(String(data.skinId || 'rohan')),
      bestScore: clamp(Math.round(Number(data.bestScore || 0)), 0, 10000000),
      totalTags: clamp(Math.round(Number(data.totalTags || 0)), 0, 1000000),
      lastDropLabel: sanitizeCityLabel(String(data.lastDropLabel || 'Mumbai Marine Drive')),
      lastDropLat: clamp(Number(data.lastDropLat ?? 18.9432), -85, 85),
      lastDropLng: clamp(Number(data.lastDropLng ?? 72.8235), -180, 180),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveRiderCloudState(input: {
  uid: string;
  displayName: string;
  skinId: string;
  bestScore: number;
  totalTags: number;
  lastDropLabel: string;
  lastDropLat: number;
  lastDropLng: number;
}): Promise<void> {
  const currentUser = auth.currentUser;
  if (!currentUser || currentUser.uid !== input.uid || !currentUser.emailVerified) return;

  const displayName = sanitizeRiderName(input.displayName);
  const skinId = sanitizeSkinId(input.skinId);
  const bestScore = clamp(Math.round(input.bestScore), 0, 10000000);
  const totalTags = clamp(Math.round(input.totalTags), 0, 1000000);
  const lastDropLabel = sanitizeCityLabel(input.lastDropLabel);
  const lastDropLat = clamp(Number.isFinite(input.lastDropLat) ? input.lastDropLat : 18.9432, -85, 85);
  const lastDropLng = clamp(Number.isFinite(input.lastDropLng) ? input.lastDropLng : 72.8235, -180, 180);

  const playerPath = `players/${input.uid}`;
  const playerRef = doc(db, 'players', input.uid);
  try {
    const existingSnap = await getDoc(playerRef);
    if (!existingSnap.exists()) {
      await setDoc(playerRef, {
        ownerId: input.uid,
        displayName,
        skinId,
        bestScore,
        totalTags,
        lastDropLabel,
        lastDropLat,
        lastDropLng,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(playerRef, {
        displayName,
        skinId,
        bestScore,
        totalTags,
        lastDropLabel,
        lastDropLat,
        lastDropLng,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, playerPath);
  }

  const lbPath = `leaderboard/${input.uid}`;
  const lbRef = doc(db, 'leaderboard', input.uid);
  try {
    const existingLb = await getDoc(lbRef);
    if (!existingLb.exists()) {
      await setDoc(lbRef, {
        ownerId: input.uid,
        displayName,
        skinId,
        bestScore,
        totalTags,
        cityLabel: lastDropLabel,
        isPublic: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(lbRef, {
        displayName,
        skinId,
        bestScore,
        totalTags,
        cityLabel: lastDropLabel,
        isPublic: true,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, lbPath);
  }
}

export async function loadTopLeaderboard(): Promise<LeaderboardEntryRecord[]> {
  const currentUser = auth.currentUser;
  if (!currentUser || !currentUser.emailVerified) return [];

  const path = 'leaderboard';
  try {
    const q = query(
      collection(db, path),
      where('isPublic', '==', true),
      limit(20)
    );
    const snap = await getDocs(q);
    const entries: LeaderboardEntryRecord[] = [];
    snap.forEach((d) => {
      const data = d.data();
      entries.push({
        ownerId: String(data.ownerId || d.id),
        displayName: sanitizeRiderName(String(data.displayName || 'Rider')),
        skinId: sanitizeSkinId(String(data.skinId || 'rohan')),
        bestScore: clamp(Math.round(Number(data.bestScore || 0)), 0, 10000000),
        totalTags: clamp(Math.round(Number(data.totalTags || 0)), 0, 1000000),
        cityLabel: sanitizeCityLabel(String(data.cityLabel || 'India')),
        isPublic: Boolean(data.isPublic),
      });
    });
    return entries.sort((a, b) => b.bestScore - a.bestScore).slice(0, 8);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}
