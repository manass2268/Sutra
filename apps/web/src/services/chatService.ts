import {
  collection,
  doc,
  addDoc,
  setDoc,
  updateDoc,
  getDoc,
  getDocs,
  serverTimestamp,
  increment,
  writeBatch,
  arrayUnion,
  arrayRemove,
  deleteField,
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import type { AppUser, ChatRoom, Message, ReplyPreview } from '../types/chat';

export interface SenderIdentity {
  uid: string;
  displayName: string;
  photoURL: string;
}

export interface AttachmentInput {
  fileUrl: string;
  fileName: string;
  fileType: 'image' | 'document';
  fileSize: string;
}

export type ServiceActionResult = { ok: true } | { ok: false; reason: string };

export async function validateMessagingAllowed(
  userId: string,
  chat: ChatRoom
): Promise<ServiceActionResult> {
  const [meSnap, sysSnap] = await Promise.all([
    getDoc(doc(db, 'users', userId)),
    getDoc(doc(db, 'system', 'config')),
  ]);

  const meData = meSnap.exists() ? meSnap.data() : {};
  const isMeAdmin = meData.isAdmin === true || meData.role === 'admin';

  if (!isMeAdmin) {
    if (meData.isMuted === true) {
      return { ok: false, reason: 'Your messaging access is currently muted by the Admin.' };
    }
    if (sysSnap.exists() && sysSnap.data().allowMessaging === false) {
      return { ok: false, reason: 'Global messaging is temporarily paused by the Admin.' };
    }
    if (chat.isLocked === true) {
      return { ok: false, reason: 'This chat room has been frozen by the Admin.' };
    }
  }

  return { ok: true };
}

export async function markChatAsRead(chatId: string, userId: string): Promise<void> {
  await updateDoc(doc(db, 'chats', chatId), {
    [`unreadCounts.${userId}`]: 0,
  });
}

export async function markChatAsDelivered(chatId: string): Promise<void> {
  await updateDoc(doc(db, 'chats', chatId), {
    lastMessageStatus: 'delivered',
  });
}

export async function setChatTypingStatus(
  chatId: string,
  userId: string,
  isTyping: boolean
): Promise<void> {
  await updateDoc(doc(db, 'chats', chatId), {
    [`typingUsers.${userId}`]: isTyping,
  });
}

export async function startDirectChat(
  currentUser: {
    uid: string;
    displayName?: string | null;
    photoURL?: string | null;
    email?: string | null;
  },
  targetUser: AppUser,
  existingChats: ChatRoom[]
): Promise<string> {
  await setDoc(
    doc(db, 'users', currentUser.uid),
    {
      savedContacts: arrayUnion(targetUser.uid),
      removedContacts: arrayRemove(targetUser.uid),
    },
    { merge: true }
  ).catch(() => {});

  const existing = existingChats.find(
    (c) => !c.isGroup && c.participants.includes(targetUser.uid)
  );
  if (existing) return existing.id;

  const mySnap = await getDoc(doc(db, 'users', currentUser.uid));
  const myData = mySnap.exists() ? mySnap.data() : {};
  const myUsername = myData.username || '';
  const myPhotoURL = myData.photoURL || currentUser.photoURL || '';
  const myDisplayName = myData.displayName || currentUser.displayName || 'Sutra User';

  const newChatRef = await addDoc(collection(db, 'chats'), {
    isGroup: false,
    participants: [currentUser.uid, targetUser.uid],
    participantDetails: {
      [currentUser.uid]: {
        displayName: myDisplayName,
        username: myUsername,
        photoURL: myPhotoURL,
        email: currentUser.email || '',
      },
      [targetUser.uid]: {
        displayName: targetUser.displayName || 'Sutra User',
        username: targetUser.username || '',
        photoURL: targetUser.photoURL || '',
        email: targetUser.email || '',
      },
    },
    lastMessage: 'Started a conversation',
    lastSenderId: currentUser.uid,
    lastMessageStatus: 'sent',
    lastMessageDeleted: false,
    unreadCounts: { [currentUser.uid]: 0, [targetUser.uid]: 0 },
    typingUsers: {},
    updatedAt: serverTimestamp(),
    createdBy: currentUser.uid,
  });

  return newChatRef.id;
}

export async function createGroupChat(
  currentUser: {
    uid: string;
    displayName?: string | null;
    photoURL?: string | null;
    email?: string | null;
  },
  groupName: string,
  selectedUsers: AppUser[]
): Promise<{ ok: true; chatId: string } | { ok: false; reason: string }> {
  const [mySnap, sysSnap] = await Promise.all([
    getDoc(doc(db, 'users', currentUser.uid)),
    getDoc(doc(db, 'system', 'config')),
  ]);

  const myData = mySnap.exists() ? mySnap.data() : {};
  const isMeAdmin = myData.isAdmin === true || myData.role === 'admin';

  if (!isMeAdmin && sysSnap.exists() && sysSnap.data().allowGroupCreation === false) {
    return { ok: false, reason: 'Group creation is currently disabled by the Admin.' };
  }

  const myUsername = myData.username || '';
  const myPhotoURL = myData.photoURL || currentUser.photoURL || '';
  const myDisplayName = myData.displayName || currentUser.displayName || 'You';

  const participantIds = [currentUser.uid, ...selectedUsers.map((u) => u.uid)];
  const participantDetails: Record<string, any> = {
    [currentUser.uid]: {
      displayName: myDisplayName,
      username: myUsername,
      photoURL: myPhotoURL,
      email: currentUser.email || '',
    },
  };
  const unreadCounts: Record<string, number> = { [currentUser.uid]: 0 };

  selectedUsers.forEach((u) => {
    participantDetails[u.uid] = {
      displayName: u.displayName || 'User',
      username: u.username || '',
      photoURL: u.photoURL || '',
      email: u.email || '',
    };
    unreadCounts[u.uid] = 1;
  });

  const newGroupRef = await addDoc(collection(db, 'chats'), {
    name: groupName.trim(),
    isGroup: true,
    participants: participantIds,
    participantDetails,
    lastMessage: `${myDisplayName} created group`,
    lastSenderId: currentUser.uid,
    lastMessageStatus: 'sent',
    lastMessageDeleted: false,
    unreadCounts,
    typingUsers: {},
    updatedAt: serverTimestamp(),
    createdBy: currentUser.uid,
  });

  return { ok: true, chatId: newGroupRef.id };
}

function buildChatMetaUpdate(
  chat: ChatRoom,
  senderId: string,
  lastMessage: string
): Record<string, any> {
  const updatePayload: Record<string, any> = {
    lastMessage,
    lastSenderId: senderId,
    lastMessageStatus: 'sent',
    lastMessageDeleted: false,
    [`typingUsers.${senderId}`]: false,
    updatedAt: serverTimestamp(),
    [`unreadCounts.${senderId}`]: 0,
  };

  chat.participants.forEach((uid) => {
    if (uid !== senderId) {
      updatePayload[`unreadCounts.${uid}`] = increment(1);
    }
  });

  return updatePayload;
}

export async function sendTextMessage(
  chat: ChatRoom,
  sender: SenderIdentity,
  text: string,
  replyTo?: ReplyPreview | null
): Promise<ServiceActionResult> {
  const check = await validateMessagingAllowed(sender.uid, chat);
  if (!check.ok) return check;

  await addDoc(collection(db, 'chats', chat.id, 'messages'), {
    text,
    senderId: sender.uid,
    senderName: sender.displayName,
    senderPhoto: sender.photoURL,
    status: 'sent',
    isDeleted: false,
    deletedFor: [],
    reactions: {},
    replyTo: replyTo || null,
    createdAt: serverTimestamp(),
  });

  await updateDoc(doc(db, 'chats', chat.id), buildChatMetaUpdate(chat, sender.uid, text));
  return { ok: true };
}

export async function sendAttachmentMessage(
  chat: ChatRoom,
  sender: SenderIdentity,
  attachment: AttachmentInput
): Promise<ServiceActionResult> {
  const check = await validateMessagingAllowed(sender.uid, chat);
  if (!check.ok) return check;

  await addDoc(collection(db, 'chats', chat.id, 'messages'), {
    text: '',
    fileUrl: attachment.fileUrl,
    fileName: attachment.fileName,
    fileType: attachment.fileType,
    fileSize: attachment.fileSize,
    senderId: sender.uid,
    senderName: sender.displayName,
    senderPhoto: sender.photoURL,
    status: 'sent',
    isDeleted: false,
    deletedFor: [],
    reactions: {},
    replyTo: null,
    createdAt: serverTimestamp(),
  });

  const summary =
    attachment.fileType === 'image' ? '📷 Photo' : `📎 ${attachment.fileName}`;
  await updateDoc(doc(db, 'chats', chat.id), buildChatMetaUpdate(chat, sender.uid, summary));
  return { ok: true };
}

export async function editTextMessage(
  chatId: string,
  messageId: string,
  newText: string,
  isLastMessage: boolean
): Promise<void> {
  await updateDoc(doc(db, 'chats', chatId, 'messages', messageId), {
    text: newText,
    editedAt: serverTimestamp(),
  });

  if (isLastMessage) {
    await updateDoc(doc(db, 'chats', chatId), {
      lastMessage: newText,
    });
  }
}

export async function forwardMessages(
  sourceMessages: Message[],
  targetChatIds: string[],
  allChats: ChatRoom[],
  sender: SenderIdentity
): Promise<number> {
  let deliveredChats = 0;

  for (const chatId of targetChatIds) {
    const targetRoom = allChats.find((c) => c.id === chatId);
    if (!targetRoom) continue;

    const check = await validateMessagingAllowed(sender.uid, targetRoom);
    if (!check.ok) continue;

    let lastSummary = 'Forwarded message';
    for (const src of sourceMessages) {
      if (src.isDeleted) continue;

      const payload: Record<string, any> = {
        text: src.text || '',
        senderId: sender.uid,
        senderName: sender.displayName,
        senderPhoto: sender.photoURL,
        status: 'sent',
        isDeleted: false,
        deletedFor: [],
        reactions: {},
        replyTo: null,
        forwarded: true,
        createdAt: serverTimestamp(),
      };

      if (src.fileUrl) {
        payload.fileUrl = src.fileUrl;
        payload.fileName = src.fileName || 'Attachment';
        payload.fileType = src.fileType || 'document';
        payload.fileSize = src.fileSize || '';
      }

      await addDoc(collection(db, 'chats', chatId, 'messages'), payload);
      lastSummary =
        src.text ||
        (src.fileType === 'image' ? '📷 Photo' : `📎 ${src.fileName || 'Attachment'}`);
    }

    await updateDoc(
      doc(db, 'chats', chatId),
      buildChatMetaUpdate(targetRoom, sender.uid, lastSummary)
    );
    deliveredChats += 1;
  }

  return deliveredChats;
}

export async function toggleMessageReaction(
  chatId: string,
  messageId: string,
  userId: string,
  emoji: string,
  currentEmoji?: string
): Promise<void> {
  await updateDoc(doc(db, 'chats', chatId, 'messages', messageId), {
    [`reactions.${userId}`]: currentEmoji === emoji ? deleteField() : emoji,
  });
}

export async function toggleMessagePin(
  chatId: string,
  messageId: string,
  nextPinned: boolean
): Promise<void> {
  await updateDoc(doc(db, 'chats', chatId, 'messages', messageId), {
    pinned: nextPinned,
  });
}

export async function toggleMessagesStar(
  chatId: string,
  messageIds: string[],
  userId: string,
  nextStar: boolean
): Promise<void> {
  await Promise.all(
    messageIds.map((id) =>
      updateDoc(doc(db, 'chats', chatId, 'messages', id), {
        [`starredBy.${userId}`]: nextStar,
      })
    )
  );
}

export async function deleteMessageForMe(
  chatId: string,
  messageId: string,
  userId: string
): Promise<void> {
  await updateDoc(doc(db, 'chats', chatId, 'messages', messageId), {
    deletedFor: arrayUnion(userId),
  });
}

export async function deleteMessageForEveryone(
  chatId: string,
  messageId: string,
  isLastMessage: boolean
): Promise<void> {
  await updateDoc(doc(db, 'chats', chatId, 'messages', messageId), {
    isDeleted: true,
    text: 'This message was deleted',
    reactions: {},
    replyTo: null,
  });

  if (isLastMessage) {
    await updateDoc(doc(db, 'chats', chatId), {
      lastMessage: 'This message was deleted',
      lastMessageDeleted: true,
    });
  }
}

export async function clearChatHistory(chatId: string): Promise<void> {
  const snap = await getDocs(collection(db, 'chats', chatId, 'messages'));
  const batch = writeBatch(db);
  snap.docs.forEach((d) => batch.delete(d.ref));
  await batch.commit();

  await updateDoc(doc(db, 'chats', chatId), {
    lastMessage: 'Chat history cleared',
    lastMessageDeleted: false,
    updatedAt: serverTimestamp(),
  });
}