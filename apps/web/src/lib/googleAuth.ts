import { Capacitor } from '@capacitor/core';
import { SocialLogin } from '@capgo/capacitor-social-login';
import {
  GoogleAuthProvider,
  signInWithCredential,
  signInWithPopup,
  type UserCredential,
} from 'firebase/auth';
import { auth } from './firebase';

let isSocialInitialized = false;

export async function signInWithGoogleUniversal(): Promise<UserCredential> {
  if (Capacitor.isNativePlatform()) {
    const webClientId = (import.meta.env.VITE_GOOGLE_WEB_CLIENT_ID || '').trim();
    if (!webClientId) {
      throw new Error('VITE_GOOGLE_WEB_CLIENT_ID is missing in apps/web/.env');
    }

    if (!isSocialInitialized) {
      await SocialLogin.initialize({
        google: {
          webClientId,
          mode: 'online',
        },
      });
      isSocialInitialized = true;
    }

    const res = await SocialLogin.login({
      provider: 'google',
      options: {
        scopes: ['email', 'profile'],
      },
    });

    const idToken = 'idToken' in res.result ? res.result.idToken : null;
    if (!idToken) {
      throw new Error('Google account selection cancelled or no ID token returned.');
    }

    const credential = GoogleAuthProvider.credential(idToken);
    return signInWithCredential(auth, credential);
  }

  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  return signInWithPopup(auth, provider);
}