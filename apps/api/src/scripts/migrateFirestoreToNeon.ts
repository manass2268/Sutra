import fs from 'fs';
import path from 'path';
import { adminDb } from '../config/firebase';
import { pool } from '../config/db';

function toIsoDate(ts: any, fallback = new Date()): string {
  if (!ts) return fallback.toISOString();
  if (typeof ts.toDate === 'function') return ts.toDate().toISOString();
  if (typeof ts.seconds === 'number') {
    const ms = ts.seconds * 1000 + Math.floor((ts.nanoseconds || 0) / 1e6);
    return new Date(ms).toISOString();
  }
  if (ts instanceof Date) return ts.toISOString();
  if (typeof ts === 'string' || typeof ts === 'number') {
    const d = new Date(ts);
    return Number.isNaN(d.getTime()) ? fallback.toISOString() : d.toISOString();
  }
  return fallback.toISOString();
}

function toNullableIsoDate(ts: any): string | null {
  if (!ts) return null;
  return toIsoDate(ts);
}

async function runMigration() {
  console.log('1. Reading Firestore collections (read-only)...');

  const [usersSnap, chatsSnap, callsSnap, sysSnap, pushSnap] = await Promise.all([
    adminDb.collection('users').get(),
    adminDb.collection('chats').get(),
    adminDb.collection('calls').get(),
    adminDb.doc('system/config').get(),
    adminDb.collection('push_commands').get(),
  ]);

  const backupPayload: Record<string, any> = {
    exportedAt: new Date().toISOString(),
    systemConfig: sysSnap.exists ? sysSnap.data() : null,
    users: usersSnap.docs.map((d) => ({ id: d.id, ...d.data() })),
    chats: [] as any[],
    calls: callsSnap.docs.map((d) => ({ id: d.id, ...d.data() })),
    pushCommands: pushSnap.docs.map((d) => ({ id: d.id, ...d.data() })),
  };

  const chatMessagesMap = new Map<string, any[]>();
  let totalFirestoreMessages = 0;

  for (const chatDoc of chatsSnap.docs) {
    const msgsSnap = await adminDb
      .collection('chats')
      .doc(chatDoc.id)
      .collection('messages')
      .get();
    const msgs = msgsSnap.docs.map((m) => ({ id: m.id, ...m.data() }));
    chatMessagesMap.set(chatDoc.id, msgs);
    totalFirestoreMessages += msgs.length;
    backupPayload.chats.push({
      id: chatDoc.id,
      ...chatDoc.data(),
      messages: msgs,
    });
  }

  const backupDir = path.resolve(__dirname, '../../../backups');
  fs.mkdirSync(backupDir, { recursive: true });
  const backupFile = path.join(
    backupDir,
    `firestore-backup-${new Date().toISOString().replace(/[:.]/g, '-')}.json`
  );
  fs.writeFileSync(backupFile, JSON.stringify(backupPayload, null, 2), 'utf-8');
  console.log(`2. Backup saved to ${backupFile}`);

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // A. System Config
    const sysData = sysSnap.exists ? sysSnap.data()! : {};
    await client.query(
      `INSERT INTO system_config (
        id, broadcast_text, broadcast_active, maintenance_mode,
        require_approval, allow_messaging, allow_group_creation, updated_at
      ) VALUES (1, $1, $2, $3, $4, $5, $6, NOW())
      ON CONFLICT (id) DO UPDATE SET
        broadcast_text = EXCLUDED.broadcast_text,
        broadcast_active = EXCLUDED.broadcast_active,
        maintenance_mode = EXCLUDED.maintenance_mode,
        require_approval = EXCLUDED.require_approval,
        allow_messaging = EXCLUDED.allow_messaging,
        allow_group_creation = EXCLUDED.allow_group_creation,
        updated_at = NOW()`,
      [
        sysData.broadcastText || '',
        Boolean(sysData.broadcastActive),
        Boolean(sysData.maintenanceMode),
        Boolean(sysData.requireApproval),
        sysData.allowMessaging !== false,
        sysData.allowGroupCreation !== false,
      ]
    );

    // B. Users, Contacts, FCM Tokens, Telemetry
    const validUserIds = new Set<string>();
    const usedUsernames = new Set<string>();
    const usedEmails = new Set<string>();

    for (const userDoc of usersSnap.docs) {
      const u = userDoc.data();
      const uid = userDoc.id;
      validUserIds.add(uid);

      let email = (u.email || `${uid}@sutraa.local`).trim().toLowerCase();
      if (usedEmails.has(email)) email = `${uid}_${email}`;
      usedEmails.add(email);

      const rawBase = (u.username || email.split('@')[0] || `user_${uid.slice(0, 6)}`)
        .trim()
        .toLowerCase();
      let username = rawBase;
      if (usedUsernames.has(username)) username = `${rawBase}_${uid.slice(0, 4).toLowerCase()}`;
      usedUsernames.add(username);

      const isAdmin =
        u.isAdmin === true || u.isAdmin === 'true' || u.role === 'admin';
      const approval =
        u.approvalStatus === 'pending' || u.approvalStatus === 'rejected'
          ? u.approvalStatus
          : 'approved';

      await client.query(
        `INSERT INTO users (
          uid, email, username, display_name, phone_number, phone_digits,
          bio, photo_url, is_online, last_seen, status_text, read_receipts,
          is_admin, ghost_mode, is_suspended, is_muted, approval_status, created_at, updated_at
        ) VALUES (
          $1, $2, $3, $4, $5, $6,
          $7, $8, $9, $10, $11, $12,
          $13, $14, $15, $16, $17, $18, NOW()
        )
        ON CONFLICT (uid) DO UPDATE SET
          email = EXCLUDED.email,
          username = EXCLUDED.username,
          display_name = EXCLUDED.display_name,
          phone_number = EXCLUDED.phone_number,
          phone_digits = EXCLUDED.phone_digits,
          bio = EXCLUDED.bio,
          photo_url = EXCLUDED.photo_url,
          is_online = EXCLUDED.is_online,
          last_seen = EXCLUDED.last_seen,
          status_text = EXCLUDED.status_text,
          read_receipts = EXCLUDED.read_receipts,
          is_admin = EXCLUDED.is_admin,
          ghost_mode = EXCLUDED.ghost_mode,
          is_suspended = EXCLUDED.is_suspended,
          is_muted = EXCLUDED.is_muted,
          approval_status = EXCLUDED.approval_status`,
        [
          uid,
          email,
          username,
          u.displayName || username,
          u.phoneNumber || null,
          u.phoneDigits || null,
          u.bio || null,
          u.photoURL || null,
          Boolean(u.isOnline) && !Boolean(u.ghostMode),
          toNullableIsoDate(u.lastSeen),
          u.statusText || null,
          typeof u.readReceipts === 'boolean' ? u.readReceipts : true,
          isAdmin,
          isAdmin && Boolean(u.ghostMode),
          Boolean(u.isSuspended),
          Boolean(u.isMuted),
          approval,
          toIsoDate(u.createdAt),
        ]
      );

      const tokens: string[] = [];
      if (typeof u.fcmToken === 'string' && u.fcmToken.trim()) tokens.push(u.fcmToken.trim());
      if (Array.isArray(u.fcmTokens)) {
        u.fcmTokens.forEach((t: any) => {
          if (typeof t === 'string' && t.trim()) tokens.push(t.trim());
        });
      }
      for (const token of Array.from(new Set(tokens))) {
        await client.query(
          `INSERT INTO user_fcm_tokens (token, uid, platform, updated_at)
           VALUES ($1, $2, 'web', NOW())
           ON CONFLICT (token) DO UPDATE SET uid = EXCLUDED.uid, updated_at = NOW()`,
          [token, uid]
        );
      }

      if (u.ipAddress || u.city || u.latitude || u.longitude || u.userAgent) {
        await client.query(
          `INSERT INTO user_telemetry (
            uid, ip_address, city, region, country, latitude, longitude, user_agent, updated_at
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW())
          ON CONFLICT (uid) DO UPDATE SET
            ip_address = EXCLUDED.ip_address,
            city = EXCLUDED.city,
            region = EXCLUDED.region,
            country = EXCLUDED.country,
            latitude = EXCLUDED.latitude,
            longitude = EXCLUDED.longitude,
            user_agent = EXCLUDED.user_agent,
            updated_at = NOW()`,
          [
            uid,
            u.ipAddress || null,
            u.city || null,
            u.region || null,
            u.country || null,
            typeof u.latitude === 'number' ? u.latitude : null,
            typeof u.longitude === 'number' ? u.longitude : null,
            u.userAgent || null,
          ]
        );
      }
    }

    for (const userDoc of usersSnap.docs) {
      const u = userDoc.data();
      const ownerUid = userDoc.id;
      const saved: string[] = Array.isArray(u.savedContacts) ? u.savedContacts : [];
      const removed: string[] = Array.isArray(u.removedContacts) ? u.removedContacts : [];

      for (const targetUid of saved) {
        if (validUserIds.has(targetUid) && targetUid !== ownerUid) {
          await client.query(
            `INSERT INTO user_contacts (owner_uid, contact_uid, relation_type)
             VALUES ($1, $2, 'saved')
             ON CONFLICT (owner_uid, contact_uid) DO UPDATE SET relation_type = 'saved'`,
            [ownerUid, targetUid]
          );
        }
      }
      for (const targetUid of removed) {
        if (validUserIds.has(targetUid) && targetUid !== ownerUid) {
          await client.query(
            `INSERT INTO user_contacts (owner_uid, contact_uid, relation_type)
             VALUES ($1, $2, 'removed')
             ON CONFLICT (owner_uid, contact_uid) DO UPDATE SET relation_type = 'removed'`,
            [ownerUid, targetUid]
          );
        }
      }
    }

    // C. Chats & Chat Participants
    for (const chatDoc of chatsSnap.docs) {
      const c = chatDoc.data();
      const chatId = chatDoc.id;
      const createdBy = validUserIds.has(c.createdBy) ? c.createdBy : null;
      const lastSenderId = validUserIds.has(c.lastSenderId) ? c.lastSenderId : null;
      const status =
        c.lastMessageStatus === 'delivered' || c.lastMessageStatus === 'read'
          ? c.lastMessageStatus
          : 'sent';

      await client.query(
        `INSERT INTO chats (
          id, name, is_group, created_by, last_message, last_sender_id,
          last_message_status, last_message_deleted, is_locked, created_at, updated_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
        ON CONFLICT (id) DO UPDATE SET
          name = EXCLUDED.name,
          is_group = EXCLUDED.is_group,
          last_message = EXCLUDED.last_message,
          last_sender_id = EXCLUDED.last_sender_id,
          last_message_status = EXCLUDED.last_message_status,
          last_message_deleted = EXCLUDED.last_message_deleted,
          is_locked = EXCLUDED.is_locked,
          updated_at = EXCLUDED.updated_at`,
        [
          chatId,
          c.name || null,
          Boolean(c.isGroup),
          createdBy,
          c.lastMessage || null,
          lastSenderId,
          status,
          Boolean(c.lastMessageDeleted),
          Boolean(c.isLocked),
          toIsoDate(c.createdAt || c.updatedAt),
          toIsoDate(c.updatedAt || c.createdAt),
        ]
      );

      const participants: string[] = Array.isArray(c.participants) ? c.participants : [];
      for (const uid of participants) {
        if (!validUserIds.has(uid)) continue;
        const unread = Number(c.unreadCounts?.[uid] || 0);
        const role = uid === c.createdBy ? 'admin' : 'member';
        await client.query(
          `INSERT INTO chat_participants (
            chat_id, uid, role, unread_count, is_pinned
          ) VALUES ($1, $2, $3, $4, $5)
          ON CONFLICT (chat_id, uid) DO UPDATE SET
            role = EXCLUDED.role,
            unread_count = EXCLUDED.unread_count,
            is_pinned = EXCLUDED.is_pinned`,
          [chatId, uid, role, unread, Boolean(c.isPinned)]
        );
      }

      // D. Messages
      const msgs = chatMessagesMap.get(chatId) || [];
      const validMsgIds = new Set(msgs.map((m) => m.id));

      for (const m of msgs) {
        if (!validUserIds.has(m.senderId)) continue;
        const msgStatus =
          m.status === 'delivered' || m.status === 'read' ? m.status : 'sent';
        const isDeleted = Boolean(m.isDeleted || m.deleted);
        const fileType =
          m.fileType === 'image' || m.fileType === 'document' ? m.fileType : null;

        await client.query(
          `INSERT INTO messages (
            id, chat_id, sender_id, text, status, is_deleted, is_pinned,
            is_forwarded, reply_to_id, reply_to_sender_name, reply_to_text,
            file_url, file_name, file_type, file_size, edited_at, created_at
          ) VALUES (
            $1, $2, $3, $4, $5, $6, $7,
            $8, NULL, $9, $10,
            $11, $12, $13, $14, $15, $16
          )
          ON CONFLICT (id) DO UPDATE SET
            text = EXCLUDED.text,
            status = EXCLUDED.status,
            is_deleted = EXCLUDED.is_deleted,
            is_pinned = EXCLUDED.is_pinned,
            edited_at = EXCLUDED.edited_at`,
          [
            m.id,
            chatId,
            m.senderId,
            m.text || '',
            msgStatus,
            isDeleted,
            Boolean(m.pinned),
            Boolean(m.forwarded),
            m.replyTo?.senderName || null,
            m.replyTo?.text || null,
            m.fileUrl || null,
            m.fileName || null,
            fileType,
            m.fileSize || null,
            toNullableIsoDate(m.editedAt),
            toIsoDate(m.createdAt),
          ]
        );
      }

      for (const m of msgs) {
        if (!validUserIds.has(m.senderId)) continue;
        if (m.replyTo?.id && validMsgIds.has(m.replyTo.id)) {
          await client.query(`UPDATE messages SET reply_to_id = $1 WHERE id = $2`, [
            m.replyTo.id,
            m.id,
          ]);
        }

        if (m.reactions && typeof m.reactions === 'object') {
          for (const [uid, emoji] of Object.entries(m.reactions)) {
            if (validUserIds.has(uid) && typeof emoji === 'string') {
              await client.query(
                `INSERT INTO message_reactions (message_id, uid, emoji)
                 VALUES ($1, $2, $3)
                 ON CONFLICT (message_id, uid) DO UPDATE SET emoji = EXCLUDED.emoji`,
                [m.id, uid, emoji]
              );
            }
          }
        }

        if (m.starredBy && typeof m.starredBy === 'object') {
          for (const [uid, isStarred] of Object.entries(m.starredBy)) {
            if (validUserIds.has(uid) && isStarred === true) {
              await client.query(
                `INSERT INTO message_stars (message_id, uid)
                 VALUES ($1, $2) ON CONFLICT DO NOTHING`,
                [m.id, uid]
              );
            }
          }
        }

        if (Array.isArray(m.deletedFor)) {
          for (const uid of m.deletedFor) {
            if (validUserIds.has(uid)) {
              await client.query(
                `INSERT INTO message_hidden_for (message_id, uid)
                 VALUES ($1, $2) ON CONFLICT DO NOTHING`,
                [m.id, uid]
              );
            }
          }
        }
      }
    }

    // E. Calls
    for (const callDoc of callsSnap.docs) {
      const call = callDoc.data();
      if (!validUserIds.has(call.callerId) || !validUserIds.has(call.calleeId)) continue;
      const callType = call.type === 'video' || call.callType === 'video' ? 'video' : 'audio';
      await client.query(
        `INSERT INTO calls (id, caller_id, callee_id, call_type, status, started_at, ended_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (id) DO NOTHING`,
        [
          callDoc.id,
          call.callerId,
          call.calleeId,
          callType,
          call.status || 'ended',
          toIsoDate(call.createdAt || call.startedAt),
          toNullableIsoDate(call.endedAt),
        ]
      );
    }

    // F. Admin Push Commands
    for (const cmdDoc of pushSnap.docs) {
      const cmd = cmdDoc.data();
      if (!validUserIds.has(cmd.issuedBy)) continue;
      await client.query(
        `INSERT INTO admin_push_commands (id, target_uid, issued_by, command_type, title, message, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (id) DO NOTHING`,
        [
          cmdDoc.id,
          cmd.targetUid || 'ALL',
          cmd.issuedBy,
          cmd.type || 'toast',
          cmd.title || null,
          cmd.message || null,
          cmd.createdAtMs ? new Date(cmd.createdAtMs).toISOString() : toIsoDate(cmd.createdAt),
        ]
      );
    }

    await client.query('COMMIT');
    console.log('3. Migration transaction committed successfully.');

    const [uCnt, cCnt, mCnt] = await Promise.all([
      client.query('SELECT COUNT(*)::int AS count FROM users'),
      client.query('SELECT COUNT(*)::int AS count FROM chats'),
      client.query('SELECT COUNT(*)::int AS count FROM messages'),
    ]);

    console.table([
      { Entity: 'users', Firestore: usersSnap.size, NeonPostgres: uCnt.rows[0].count },
      { Entity: 'chats', Firestore: chatsSnap.size, NeonPostgres: cCnt.rows[0].count },
      { Entity: 'messages', Firestore: totalFirestoreMessages, NeonPostgres: mCnt.rows[0].count },
    ]);
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Migration rolled back due to error:', err);
    process.exitCode = 1;
  } finally {
    client.release();
    await pool.end();
  }
}

runMigration();