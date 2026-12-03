import { initializeApp, type FirebaseApp } from "firebase/app";
import { getAuth, type Auth } from "firebase/auth";
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager, type Firestore } from "firebase/firestore";

/**
 * Firebase の初期化。設定値(.env.local の VITE_FIREBASE_*)が無いときは null を返し、
 * アプリはログインなしで、端末の中だけで動く
 */
export interface FirebaseHandles {
  app: FirebaseApp;
  auth: Auth;
  db: Firestore;
}

let handles: FirebaseHandles | null | undefined;

export function firebase(): FirebaseHandles | null {
  if (handles !== undefined) return handles;
  const env = import.meta.env;
  const apiKey = env.VITE_FIREBASE_API_KEY as string | undefined;
  const appId = env.VITE_FIREBASE_APP_ID as string | undefined;
  if (!apiKey || !appId) return (handles = null);
  const app = initializeApp({
    apiKey,
    appId,
    authDomain: (env.VITE_FIREBASE_AUTH_DOMAIN as string | undefined) ?? "shift-palette.web.app",
    projectId: (env.VITE_FIREBASE_PROJECT_ID as string | undefined) ?? "shift-palette",
    storageBucket: (env.VITE_FIREBASE_STORAGE_BUCKET as string | undefined) ?? "shift-palette.firebasestorage.app",
    messagingSenderId: (env.VITE_FIREBASE_MESSAGING_SENDER_ID as string | undefined) ?? "92285628811",
  });
  // オフラインでも読み書きできるよう、端末にキャッシュする(iOS の Firestore と同じ)
  const db = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });
  return (handles = { app, auth: getAuth(app), db });
}
