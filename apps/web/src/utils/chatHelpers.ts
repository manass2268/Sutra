import type { ChatRoom } from '../types/chat';

export function getOtherUid(chat: ChatRoom, currentUserId?: string): string | undefined {
  if (chat.isGroup) return undefined;
  return chat.participants.find((id) => id !== currentUserId);
}

export function getChatName(chat: ChatRoom, currentUserId?: string): string {
  if (chat.isGroup) return chat.name || 'Unnamed Group';
  const otherUid = getOtherUid(chat, currentUserId);
  return (otherUid && chat.participantDetails?.[otherUid]?.displayName) || 'Direct Chat';
}

export function getChatAvatar(chat: ChatRoom, currentUserId?: string): string | null {
  if (chat.isGroup) return null;
  const otherUid = getOtherUid(chat, currentUserId);
  return (otherUid && chat.participantDetails?.[otherUid]?.photoURL) || null;
}

export function getUnreadCount(
  chat: ChatRoom,
  currentUserId?: string,
  activeChatId?: string | null
): number {
  if (!currentUserId || activeChatId === chat.id) return 0;
  return chat.unreadCounts?.[currentUserId] || 0;
}