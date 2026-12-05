export type MessageStatus = 'sent' | 'delivered' | 'read';

export interface AppUser {
  uid: string;
  displayName: string;
  email: string;
  username?: string;
  phoneNumber?: string;
  phoneDigits?: string;
  bio?: string;
  photoURL?: string;
  isOnline?: boolean;
  statusText?: string;
}

export interface ParticipantDetail {
  displayName: string;
  username?: string;
  photoURL?: string;
  email?: string;
}

export interface ReplyPreview {
  id: string;
  senderName: string;
  text: string;
}

export interface UserPresenceInfo {
  isOnline: boolean;
  lastSeen?: any;
  statusText?: string;
}

export interface ChatRoom {
  id: string;
  name?: string;
  isGroup: boolean;
  participants: string[];
  participantDetails?: Record<string, ParticipantDetail>;
  lastMessage?: string;
  lastSenderId?: string;
  lastMessageStatus?: MessageStatus;
  lastMessageDeleted?: boolean;
  unreadCounts?: Record<string, number>;
  typingUsers?: Record<string, boolean>;
  updatedAt?: any;
  createdAt?: any;
  createdBy?: string;
  isPinned?: boolean;
  isLocked?: boolean;
}

export interface Message {
  id: string;
  text: string;
  senderId: string;
  senderName: string;
  senderPhoto?: string;
  createdAt?: any;
  status?: MessageStatus;
  isDeleted?: boolean;
  deleted?: boolean;
  deletedFor?: string[];
  reactions?: Record<string, string>;
  replyTo?: ReplyPreview | null;
  fileUrl?: string;
  fileName?: string;
  fileType?: 'image' | 'document';
  fileSize?: string;
  pinned?: boolean;
  starredBy?: Record<string, boolean>;
  editedAt?: any;
  forwarded?: boolean;
}

export const slimScrollbar =
  '[&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:bg-white/10 [&::-webkit-scrollbar-thumb]:rounded-full hover:[&::-webkit-scrollbar-thumb]:bg-white/20';