import { initializeApp, getApps } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import {
  getFirestore,
  initializeFirestore,
  doc,
  setDoc,
  onSnapshot,
  getDoc,
  getDocs,
  collection,
  getDocFromServer,
  Firestore,
} from 'firebase/firestore';
import { firebaseConfig, firestoreDatabaseId } from './firebaseConfig';

const app = getApps().length === 0 ? initializeApp(firebaseConfig) : getApps()[0];

function createFirestoreInstance(): Firestore {
  try {
    return initializeFirestore(
      app,
      { experimentalForceLongPolling: true },
      firestoreDatabaseId
    );
  } catch {
    return getFirestore(app, firestoreDatabaseId);
  }
}

export const db = createFirestoreInstance();
export const auth = getAuth(app);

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

function buildFirestoreErrorInfo(
  error: unknown,
  operationType: OperationType,
  path: string | null
): FirestoreErrorInfo {
  return {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid ?? null,
      email: auth.currentUser?.email ?? null,
      emailVerified: auth.currentUser?.emailVerified ?? null,
      isAnonymous: auth.currentUser?.isAnonymous ?? null,
      tenantId: auth.currentUser?.tenantId ?? null,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
}

function isNetworkOrOfflineError(msg: string): boolean {
  const low = msg.toLowerCase();
  return (
    low.includes('offline') ||
    low.includes('timeout') ||
    low.includes('unavailable') ||
    low.includes('network') ||
    low.includes('failed to fetch') ||
    low.includes('could not reach cloud firestore')
  );
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
  options?: { silent?: boolean }
): FirestoreErrorInfo {
  const errInfo = buildFirestoreErrorInfo(error, operationType, path);
  if (options?.silent && isNetworkOrOfflineError(errInfo.error)) {
    console.warn(`[Firestore Offline Fallback] ${operationType} ${path || ''}:`, errInfo.error);
  } else {
    console.error('Firestore Error:', JSON.stringify(errInfo));
  }
  if (!options?.silent) {
    throw new Error(JSON.stringify(errInfo));
  }
  return errInfo;
}

function cleanUndefined(obj: any): any {
  if (obj === undefined) return null;
  if (obj === null || typeof obj !== 'object') return obj;
  if (Array.isArray(obj)) {
    return obj.map(cleanUndefined);
  }
  const cleaned: any = {};
  for (const key of Object.keys(obj)) {
    const val = obj[key];
    if (val !== undefined) {
      cleaned[key] = cleanUndefined(val);
    } else {
      cleaned[key] = null;
    }
  }
  return cleaned;
}

/**
 * Ensures Firestore documents stay safely under the 1 MiB document limit.
 * If oversized base64 images cause payload > 850 KB, trims heavy data:image URIs while keeping all structured data intact.
 */
function enforcePayloadSizeLimit(payload: any): any {
  const MAX_SAFE_BYTES = 850_000;
  try {
    const serialized = JSON.stringify(payload);
    if (serialized.length <= MAX_SAFE_BYTES) {
      return payload;
    }

    const cloned = JSON.parse(serialized);
    if (Array.isArray(cloned.defectSurveys)) {
      cloned.defectSurveys = cloned.defectSurveys.map((d: any) => {
        if (d && typeof d.photoUrl === 'string' && d.photoUrl.startsWith('data:image/') && d.photoUrl.length > 30_000) {
          return { ...d, photoUrl: '' };
        }
        return d;
      });
    }

    if (JSON.stringify(cloned).length > MAX_SAFE_BYTES && cloned.vessel?.photoUrl?.startsWith('data:image/')) {
      cloned.vessel.photoUrl = '';
    }

    return cloned;
  } catch {
    return payload;
  }
}

export const CLIENT_INSTANCE_ID = `client-${Math.random().toString(36).slice(2, 10)}-${Date.now()}`;

export type CloudConnectionState = 'checking' | 'connected' | 'offline' | 'error';

let connectionState: CloudConnectionState = 'checking';
let lastConnectionError: string | null = null;
const connectionListeners = new Set<(state: CloudConnectionState, err?: string | null) => void>();

function setConnectionState(next: CloudConnectionState, err: string | null = null) {
  connectionState = next;
  lastConnectionError = err;
  connectionListeners.forEach((cb) => cb(next, err));
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Timeout (${timeoutMs}ms): ${label} - client offline or blocked`));
    }, timeoutMs);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

async function testConnection(): Promise<void> {
  if (typeof window === 'undefined') return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    setConnectionState('offline', 'Browser is offline (using local SQLite storage)');
    return;
  }
  try {
    await withTimeout(getDocFromServer(doc(db, 'test', 'connection')), 8000, 'testConnection');
    setConnectionState('connected', null);
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    if (isNetworkOrOfflineError(msg)) {
      setConnectionState('offline', 'Cloud Firestore unreachable or offline (using local SQLite storage)');
    } else if (msg.toLowerCase().includes('permission') || msg.toLowerCase().includes('missing or insufficient')) {
      setConnectionState('connected', null);
    } else {
      setConnectionState('error', msg);
    }
  }
}

// Run startup connection validation
testConnection();

export const firebaseSyncService = {
  getConnectionState(): { state: CloudConnectionState; error: string | null } {
    return { state: connectionState, error: lastConnectionError };
  },

  subscribeConnectionState(cb: (state: CloudConnectionState, err?: string | null) => void): () => void {
    connectionListeners.add(cb);
    cb(connectionState, lastConnectionError);
    return () => connectionListeners.delete(cb);
  },

  async verifyConnection(): Promise<CloudConnectionState> {
    await testConnection();
    return connectionState;
  },

  async saveProjectData(projectId: string, data: any): Promise<string | null> {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setConnectionState('offline', 'Browser is offline');
      return null;
    }
    const path = `projects/${projectId}`;
    try {
      const docRef = doc(db, 'projects', projectId);
      const sanitizedData = enforcePayloadSizeLimit(cleanUndefined({ ...data, id: projectId, isDeleted: false }));
      const updatedAt = new Date().toISOString();
      await withTimeout(
        setDoc(
          docRef,
          {
            ...sanitizedData,
            id: projectId,
            isDeleted: false,
            updatedAt,
            lastClientId: CLIENT_INSTANCE_ID,
          },
          { merge: true }
        ),
        12000,
        `saveProjectData(${projectId})`
      );
      setConnectionState('connected', null);
      return updatedAt;
    } catch (e) {
      const info = handleFirestoreError(e, OperationType.WRITE, path, { silent: true });
      if (isNetworkOrOfflineError(info.error)) {
        setConnectionState('offline', info.error);
      } else {
        setConnectionState('error', info.error);
      }
      return null;
    }
  },

  async markProjectDeleted(projectId: string): Promise<boolean> {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setConnectionState('offline', 'Browser is offline');
      return false;
    }
    const path = `projects/${projectId}`;
    try {
      const docRef = doc(db, 'projects', projectId);
      await withTimeout(
        setDoc(
          docRef,
          {
            id: projectId,
            isDeleted: true,
            workItems: [],
            opnameItems: [],
            defectSurveys: [],
            updatedAt: new Date().toISOString(),
            lastClientId: CLIENT_INSTANCE_ID,
          },
          { merge: true }
        ),
        10000,
        `markProjectDeleted(${projectId})`
      );
      setConnectionState('connected', null);
      return true;
    } catch (e) {
      handleFirestoreError(e, OperationType.DELETE, path, { silent: true });
      return false;
    }
  },

  async loadProjectData(projectId: string): Promise<any | null> {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setConnectionState('offline', 'Browser is offline');
      return null;
    }
    const path = `projects/${projectId}`;
    try {
      const docRef = doc(db, 'projects', projectId);
      const snap = await withTimeout(getDoc(docRef), 12000, `loadProjectData(${projectId})`);
      setConnectionState('connected', null);
      if (snap.exists()) {
        return { id: snap.id, ...snap.data() };
      }
      return null;
    } catch (e) {
      const info = handleFirestoreError(e, OperationType.GET, path, { silent: true });
      if (isNetworkOrOfflineError(info.error)) {
        setConnectionState('offline', info.error);
      }
      return null;
    }
  },

  async loadAllProjects(): Promise<any[] | null> {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setConnectionState('offline', 'Browser is offline');
      return null;
    }
    const path = 'projects';
    try {
      const snap = await withTimeout(getDocs(collection(db, path)), 12000, 'loadAllProjects');
      setConnectionState('connected', null);
      const docs: any[] = [];
      snap.forEach((d) => {
        docs.push({ id: d.id, ...d.data() });
      });
      return docs;
    } catch (e) {
      const info = handleFirestoreError(e, OperationType.LIST, path, { silent: true });
      if (isNetworkOrOfflineError(info.error)) {
        setConnectionState('offline', info.error);
      } else {
        setConnectionState('error', info.error);
      }
      return null;
    }
  },

  subscribeAllProjects(onUpdate: (docs: any[]) => void): () => void {
    const path = 'projects';
    const unsubscribe = onSnapshot(
      collection(db, path),
      (snap) => {
        setConnectionState('connected', null);
        const docs: any[] = [];
        snap.forEach((d) => {
          docs.push({ id: d.id, ...d.data() });
        });
        onUpdate(docs);
      },
      (error) => {
        const info = handleFirestoreError(error, OperationType.LIST, path, { silent: true });
        if (isNetworkOrOfflineError(info.error)) {
          setConnectionState('offline', info.error);
        } else {
          setConnectionState('error', info.error);
        }
      }
    );
    return unsubscribe;
  },

  subscribeProjectData(projectId: string, onUpdate: (data: any) => void): () => void {
    const path = `projects/${projectId}`;
    const docRef = doc(db, 'projects', projectId);
    const unsubscribe = onSnapshot(
      docRef,
      (docSnap) => {
        setConnectionState('connected', null);
        if (docSnap.exists()) {
          const data = docSnap.data();
          if (data?.lastClientId === CLIENT_INSTANCE_ID) {
            return;
          }
          onUpdate({ id: docSnap.id, ...data });
        }
      },
      (error) => {
        const info = handleFirestoreError(error, OperationType.GET, path, { silent: true });
        if (isNetworkOrOfflineError(info.error)) {
          setConnectionState('offline', info.error);
        }
      }
    );
    return unsubscribe;
  },
};
