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
  const isAndroidOrNative =
    Capacitor.isNativePlatform() ||
    Capacitor.getPlatform() !== 'web' ||
    /Android/i.test(navigator.userAgent);

 
  if (isAndroidOrNative) {
    const webClientId = (import.meta.env.VITE_GOOGLE_WEB_CLIENT_ID || '').trim();
    if (!webClientId) {
      throw new Error('EROR Check the client Id');
    }

    if (!isSocialInitialized) {
      await SocialLogin.initialize({
        google: {
          webClientId,
        },
      });
      isSocialInitialized = true;
    }

    const res = await SocialLogin.login({
      provider: 'google',
      options: {},
    });

    const idToken = (res?.result as { idToken?: string } | undefined)?.idToken;
    if (!idToken) {
      throw new Error('Google account select nahi hua ya ID token nahi mila.');
    }

    const credential = GoogleAuthProvider.credential(idToken);
    return signInWithCredential(auth, credential);
  }

  // Desktop Browser Only
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  return signInWithPopup(auth, provider);
}