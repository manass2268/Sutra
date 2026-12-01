import { getApp } from 'firebase/app';
import { getMessaging, getToken, onMessage, isSupported } from 'firebase/messaging';
import { doc, updateDoc, arrayUnion } from 'firebase/firestore';
import { db } from './firebase';

const VAPID_KEY = 'BC-i9Lp8eOTmPYqpOBxN57Q7ELbaQZiLS_C3M9nOGsx3WPjDOePU5hiZgPCL0l_cXPN3UTjeIyMepTPHbjRBQwY';

export async function showPwaNotification(
  title: string,
  body: string,
  chatId?: string
): Promise<void> {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;

  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.ready;
      await reg.showNotification(title, {
        body,
        icon: '/SUTRA-logo-192.png',
        badge: '/SUTRA-favicon-64.png',
        tag: chatId || 'sutraa-chat',
        data: { url: '/dashboard' },
      });
      return;
    }
    new Notification(title, { body, icon: '/SUTRA-logo-192.png' });
  } catch (err) {
    console.warn('Notification display error:', err);
  }
}

export async function enableMobilePushNotifications(userId: string): Promise<NotificationPermission> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'denied';
  }

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return permission;

  try {
    const supported = await isSupported();
    if (!supported || !('serviceWorker' in navigator)) return permission;

    const registration = await navigator.serviceWorker.ready;
    const messaging = getMessaging(getApp());

    const token = await getToken(messaging, {
      vapidKey: VAPID_KEY,
      serviceWorkerRegistration: registration,
    });

    if (token && userId) {
      await updateDoc(doc(db, 'users', userId), {
        fcmTokens: arrayUnion(token),
        notificationsEnabled: true,
      });
    }

    onMessage(messaging, (payload) => {
      if (document.visibilityState === 'hidden') {
        const title = payload.notification?.title || 'SUTRAA';
        const body = payload.notification?.body || 'New message received';
        showPwaNotification(title, body, payload.data?.chatId);
      }
    });
  } catch (err) {
    console.warn('FCM token setup warning:', err);
  }

  return permission;
}