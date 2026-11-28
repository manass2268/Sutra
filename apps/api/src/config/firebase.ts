import admin from 'firebase-admin';
import { getFirestore, Firestore } from 'firebase-admin/firestore';

let dbInstance: Firestore | null = null;

export const initFirebaseAdmin = () => {
  if (!admin.apps.length) {
    const safeClientEmail = process.env.FIREBASE_CLIENT_EMAIL?.trim();
    const safePrivateKey = process.env.FIREBASE_PRIVATE_KEY
      ? process.env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, '\n').replace(/"/g, '').trim()
      : undefined;

    admin.initializeApp({
      credential: admin.credential.cert({
        projectId: "sutra-1bdf3",
        clientEmail: safeClientEmail,
        privateKey: safePrivateKey,
      }),
      projectId: "sutra-1bdf3",
    });
    console.log('Firebase Admin Initialized for project: sutra-1bdf3');
  }
};

export const getFirestoreDB = () => {
  if (!dbInstance) {
    
    dbInstance = getFirestore(admin.app(), 'default');
    dbInstance.settings({
      ignoreUndefinedProperties: true,
    });
  }
  return dbInstance;
};

export const getFirebaseAuth = () => admin.auth();

export default admin;