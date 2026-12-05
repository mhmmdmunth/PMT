import rawConfig from '../../firebase-applet-config.json';

export interface AppFirebaseConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket: string;
  messagingSenderId: string;
  appId: string;
  measurementId?: string;
}

function readEnv(key: string): string {
  try {
    const val = (import.meta as any)?.env?.[key];
    return typeof val === 'string' ? val.trim() : '';
  } catch {
    return '';
  }
}

export const firebaseConfig: AppFirebaseConfig = {
  apiKey: readEnv('VITE_FIREBASE_API_KEY') || rawConfig.apiKey || '',
  authDomain: readEnv('VITE_FIREBASE_AUTH_DOMAIN') || rawConfig.authDomain || '',
  projectId: readEnv('VITE_FIREBASE_PROJECT_ID') || rawConfig.projectId || '',
  storageBucket: readEnv('VITE_FIREBASE_STORAGE_BUCKET') || rawConfig.storageBucket || '',
  messagingSenderId: readEnv('VITE_FIREBASE_MESSAGING_SENDER_ID') || rawConfig.messagingSenderId || '',
  appId: readEnv('VITE_FIREBASE_APP_ID') || rawConfig.appId || '',
  measurementId: readEnv('VITE_FIREBASE_MEASUREMENT_ID') || rawConfig.measurementId || '',
};

export const firestoreDatabaseId: string =
  readEnv('VITE_FIREBASE_FIRESTORE_DATABASE_ID') ||
  (rawConfig as any).firestoreDatabaseId ||
  '(default)';

export const hasFirebaseConfig: boolean = Boolean(
  firebaseConfig.apiKey && firebaseConfig.projectId && firebaseConfig.appId
);
