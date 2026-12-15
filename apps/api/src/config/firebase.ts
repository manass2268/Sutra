import 'dotenv/config';
import admin from 'firebase-admin';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import { getMessaging, type Messaging } from 'firebase-admin/messaging';

let dbInstance: Firestore | null = null;

export const initFirebaseAdmin = () => {
  if (!admin.apps.length) {
    const projectId = process.env.FIREBASE_PROJECT_ID?.trim() || 'sutra-1bdf3';
    const safeClientEmail = process.env.FIREBASE_CLIENT_EMAIL?.trim();
    const safePrivateKey = process.env.FIREBASE_PRIVATE_KEY
      ? process.env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, '\n').replace(/"/g, '').trim()
      : undefined;

    if (safeClientEmail && safePrivateKey) {
      admin.initializeApp({
        credential: admin.credential.cert({
          projectId,
          clientEmail: safeClientEmail,
          privateKey: safePrivateKey,
        }),
        projectId,
      });
    } else {
      admin.initializeApp({ projectId });
    }

    console.log(`Firebase Admin Initialized for project: ${projectId}`);
  }
};

export const getFirestoreDB = (): Firestore => {
  initFirebaseAdmin();
  if (!dbInstance) {
    dbInstance = getFirestore(admin.app(), 'default');
    dbInstance.settings({
      ignoreUndefinedProperties: true,
    });
  }
  return dbInstance;
};

export const getFirebaseAuth = () => {
  initFirebaseAdmin();
  return admin.auth();
};

export const getFirebaseMessaging = (): Messaging => {
  initFirebaseAdmin();
  return getMessaging(admin.app());
};

export const adminAuth = getFirebaseAuth();
export const adminDb = getFirestoreDB();
export const adminMessaging = getFirebaseMessaging();

export default admin;