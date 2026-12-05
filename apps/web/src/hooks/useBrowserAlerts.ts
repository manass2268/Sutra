import { useState, useEffect, useCallback } from 'react';
import {
  showPwaNotification,
  enableMobilePushNotifications,
} from '../lib/notifications';

export function useBrowserAlerts(unreadCount: number, userId?: string) {
  const [permission, setPermission] = useState<NotificationPermission>(() =>
    typeof window !== 'undefined' && 'Notification' in window
      ? Notification.permission
      : 'denied'
  );

  // Sync tab title badge with unread count
  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.title = unreadCount > 0 ? `(${unreadCount}) SUTRAA` : 'SUTRAA';
  }, [unreadCount]);

  // Auto-sync FCM token if permission is already granted
  useEffect(() => {
    if (!userId || typeof window === 'undefined' || !('Notification' in window)) return;
    setPermission(Notification.permission);
    if (Notification.permission === 'granted') {
      enableMobilePushNotifications(userId).catch(() => {});
    }
  }, [userId]);

  const requestPermission = useCallback(async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      return 'denied' as NotificationPermission;
    }

    const perm = userId
      ? await enableMobilePushNotifications(userId)
      : await Notification.requestPermission();

    setPermission(perm);
    if (perm === 'granted') {
      await showPwaNotification(
        'SUTRAA Alerts Enabled',
        'You will now receive real-time message notifications.'
      );
    }
    return perm;
  }, [userId]);

  const triggerIncomingAlert = useCallback(
    (title: string, body: string, onClick?: () => void, chatId?: string) => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        return;
      }
      showPwaNotification(title, body, chatId).catch(() => {});
      if (onClick && typeof window !== 'undefined') {
        window.addEventListener('focus', onClick, { once: true });
      }
    },
    []
  );

  return { permission, requestPermission, triggerIncomingAlert };
}