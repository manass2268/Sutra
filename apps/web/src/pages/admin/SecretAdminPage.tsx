import { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  collection,
  onSnapshot,
  doc,
  updateDoc,
  setDoc,
  addDoc,
  deleteDoc,
  serverTimestamp,
  query,
  orderBy,
  limit,
} from 'firebase/firestore';
import {
  Shield,
  ShieldCheck,
  Lock,
  KeyRound,
  Users,
  MessageSquare,
  Ban,
  CheckCircle2,
  Search,
  Bell,
  ArrowLeft,
  Award,
  AtSign,
  Phone,
  LogOut,
  Trash2,
  AlertTriangle,
  Eye,
  EyeOff,
  Terminal,
  Send,
  RefreshCw,
  Compass,
  Megaphone,
  LifeBuoy,
  Check,
  UserCheck,
  UserX,
  VolumeX,
  Volume2,
  Edit3,
  X,
  Sliders,
  Activity,
  Ghost,
  MapPin,
  Smartphone,
  Monitor,
  Globe,
  ExternalLink,
} from 'lucide-react';
import { db } from '../../lib/firebase';
import { useAuth } from '../../contexts/AuthContext';
import { slimScrollbar } from '../../types/chat';
import type { DeviceTelemetry } from '../../hooks/useSessionTelemetry';

interface AdminUserRecord {
  uid: string;
  displayName?: string;
  username?: string;
  email?: string;
  phoneNumber?: string;
  bio?: string;
  photoURL?: string;
  isOnline?: boolean;
  isVerified?: boolean;
  isSuspended?: boolean;
  isMuted?: boolean;
  isAdmin?: boolean;
  ghostMode?: boolean;
  role?: string;
  approvalStatus?: 'pending' | 'approved' | 'rejected';
  sessionTelemetry?: DeviceTelemetry;
  lastDeviceSummary?: string;
  createdAt?: any;
}

interface AdminRoomRecord {
  id: string;
  name?: string;
  isGroup?: boolean;
  isLocked?: boolean;
  participants?: string[];
  participantDetails?: Record<string, { displayName?: string; username?: string }>;
  lastMessage?: string;
  updatedAt?: any;
}

type PushCommandType =
  | 'alert'
  | 'toast'
  | 'reload'
  | 'force_logout'
  | 'redirect'
  | 'request_location';

interface PushCommandLog {
  id: string;
  targetUid: string;
  targetLabel: string;
  type: PushCommandType;
  title?: string;
  message?: string;
  createdAtMs?: number;
}

interface SupportTicketRecord {
  id: string;
  uid?: string;
  name?: string;
  email?: string;
  subject?: string;
  message?: string;
  status?: 'open' | 'resolved';
  createdAt?: any;
}

interface AuditLogRecord {
  id: string;
  action: string;
  target: string;
  actorEmail: string;
  createdAtMs: number;
}

export default function SecretAdminPage() {
  const { user: currentUser } = useAuth();
  const navigate = useNavigate();

  // Security Terminal Lock State
  const [isUnlocked, setIsUnlocked] = useState(() => {
    if (typeof window === 'undefined') return false;
    return sessionStorage.getItem('sutraa_vault_unlocked') === 'true';
  });
  const [passcodeInput, setPasscodeInput] = useState('');
  const [showPasscode, setShowPasscode] = useState(false);
  const [failedAttempts, setFailedAttempts] = useState(0);
  const [lockError, setLockError] = useState('');
  const [unlocking, setUnlocking] = useState(false);

  // Admin Ghost Mode State
  const [ghostMode, setGhostMode] = useState(false);

  // Live Data States
  const [users, setUsers] = useState<AdminUserRecord[]>([]);
  const [rooms, setRooms] = useState<AdminRoomRecord[]>([]);
  const [commandLogs, setCommandLogs] = useState<PushCommandLog[]>([]);
  const [tickets, setTickets] = useState<SupportTicketRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRecord[]>([]);

  // Active Tab & Filters
  const [activeSection, setActiveSection] = useState<
    'approvals' | 'users' | 'devices' | 'permissions' | 'rooms' | 'push' | 'tickets'
  >('users');
  const [searchQuery, setSearchQuery] = useState('');
  const [filterTab, setFilterTab] = useState<
    'all' | 'online' | 'verified' | 'admins' | 'muted' | 'suspended'
  >('all');

  // Quick Edit User Modal State
  const [editingUser, setEditingUser] = useState<AdminUserRecord | null>(null);
  const [editName, setEditName] = useState('');
  const [editUsername, setEditUsername] = useState('');
  const [editBio, setEditBio] = useState('');
  const [savingUserEdit, setSavingUserEdit] = useState(false);

  // User Push Command States
  const [targetUid, setTargetUid] = useState<string>('ALL');
  const [commandType, setCommandType] = useState<PushCommandType>('alert');
  const [commandTitle, setCommandTitle] = useState('System Notice');
  const [commandMessage, setCommandMessage] = useState('');
  const [pushingCmd, setPushingCmd] = useState(false);

  // Global Permissions & Broadcast Config (`system/config`)
  const [broadcastText, setBroadcastText] = useState('');
  const [broadcastActive, setBroadcastActive] = useState(false);
  const [maintenanceMode, setMaintenanceMode] = useState(false);
  const [requireApproval, setRequireApproval] = useState(false);
  const [allowRegistrations, setAllowRegistrations] = useState(true);
  const [allowGroupCreation, setAllowGroupCreation] = useState(true);
  const [allowMessaging, setAllowMessaging] = useState(true);
  const [savingConfig, setSavingConfig] = useState(false);

  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 2800);
  };

  const logAdminAction = async (action: string, target: string) => {
    try {
      await addDoc(collection(db, 'admin_logs'), {
        action,
        target,
        actorEmail: currentUser?.email || 'root-admin',
        createdAtMs: Date.now(),
        createdAt: serverTimestamp(),
      });
    } catch {
      // Non-blocking audit log
    }
  };

  // Toggle Admin Ghost Mode (Hides Online Presence, Typing & Read Receipts)
  const handleToggleGhostMode = async () => {
    if (!currentUser) return;
    const nextGhost = !ghostMode;
    setGhostMode(nextGhost);

    await setDoc(
      doc(db, 'users', currentUser.uid),
      {
        ghostMode: nextGhost,
        isOnline: !nextGhost,
        lastSeen: serverTimestamp(),
      },
      { merge: true }
    );

    await logAdminAction(
      nextGhost ? 'GHOST_MODE_ENABLED' : 'GHOST_MODE_DISABLED',
      currentUser.email || currentUser.uid
    );
    showToast(
      nextGhost
        ? 'Ghost Mode ON — You are invisible (no online dot, typing, or blue ticks).'
        : 'Ghost Mode OFF — Normal online presence restored.'
    );
  };

  // Master Passcode Verification
  const handleUnlockSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser || unlocking) return;

    const masterKey = (import.meta.env.VITE_ADMIN_MASTER_KEY || 'SUTRA@2026#ROOT').trim();
    if (passcodeInput.trim() !== masterKey) {
      const nextAttempts = failedAttempts + 1;
      setFailedAttempts(nextAttempts);
      setPasscodeInput('');

      if (nextAttempts >= 3) {
        sessionStorage.removeItem('sutraa_vault_unlocked');
        navigate('/dashboard', { replace: true });
        return;
      }

      setLockError(`Invalid Master Key (${3 - nextAttempts} attempts remaining)`);
      return;
    }

    setUnlocking(true);
    setLockError('');

    try {
      await setDoc(
        doc(db, 'users', currentUser.uid),
        {
          isAdmin: true,
          role: 'admin',
          approvalStatus: 'approved',
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );

      sessionStorage.setItem('sutraa_vault_unlocked', 'true');
      setIsUnlocked(true);
      await logAdminAction('VAULT_UNLOCKED', currentUser.email || currentUser.uid);
    } catch {
      setLockError('Could not verify admin session. Check Firestore rules.');
    } finally {
      setUnlocking(false);
    }
  };

  const handleLockVault = () => {
    sessionStorage.removeItem('sutraa_vault_unlocked');
    setIsUnlocked(false);
    setPasscodeInput('');
    navigate('/dashboard');
  };

  // Real-Time Firestore Listeners
  useEffect(() => {
    if (!isUnlocked) return;

    const unsubUsers = onSnapshot(collection(db, 'users'), (snap) => {
      const list: AdminUserRecord[] = snap.docs.map((d) => ({
        uid: d.id,
        ...d.data(),
      }));
      setUsers(list);

      if (currentUser) {
        const me = list.find((item) => item.uid === currentUser.uid);
        if (me) {
          setGhostMode(Boolean(me.ghostMode));
        }
      }
    });

    const unsubRooms = onSnapshot(collection(db, 'chats'), (snap) => {
      const list: AdminRoomRecord[] = snap.docs.map((d) => ({
        id: d.id,
        ...d.data(),
      }));
      list.sort((a, b) => (b.updatedAt?.seconds || 0) - (a.updatedAt?.seconds || 0));
      setRooms(list);
    });

    const unsubSystem = onSnapshot(doc(db, 'system', 'config'), (snap) => {
      if (snap.exists()) {
        const data = snap.data();
        setBroadcastText(data.broadcastText || '');
        setBroadcastActive(Boolean(data.broadcastActive));
        setMaintenanceMode(Boolean(data.maintenanceMode));
        setRequireApproval(Boolean(data.requireApproval));
        setAllowRegistrations(data.allowRegistrations !== false);
        setAllowGroupCreation(data.allowGroupCreation !== false);
        setAllowMessaging(data.allowMessaging !== false);
      }
    });

    const unsubCommands = onSnapshot(
      query(collection(db, 'push_commands'), orderBy('createdAtMs', 'desc'), limit(10)),
      (snap) => {
        setCommandLogs(
          snap.docs.map((d) => ({ id: d.id, ...d.data() } as PushCommandLog))
        );
      },
      () => {}
    );

    const unsubTickets = onSnapshot(
      collection(db, 'support_tickets'),
      (snap) => {
        const list = snap.docs.map((d) => ({
          id: d.id,
          ...d.data(),
        })) as SupportTicketRecord[];
        list.sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
        setTickets(list);
      },
      () => {}
    );

    const unsubAudit = onSnapshot(
      query(collection(db, 'admin_logs'), orderBy('createdAtMs', 'desc'), limit(15)),
      (snap) => {
        setAuditLogs(
          snap.docs.map((d) => ({ id: d.id, ...d.data() } as AuditLogRecord))
        );
      },
      () => {}
    );

    return () => {
      unsubUsers();
      unsubRooms();
      unsubSystem();
      unsubCommands();
      unsubTickets();
      unsubAudit();
    };
  }, [isUnlocked, currentUser]);

  const pendingApprovals = useMemo(
    () => users.filter((u) => u.approvalStatus === 'pending'),
    [users]
  );

  const stats = useMemo(() => {
    return {
      totalUsers: users.length,
      online: users.filter((u) => u.isOnline).length,
      pending: pendingApprovals.length,
      groups: rooms.filter((r) => r.isGroup).length,
      openTickets: tickets.filter((t) => t.status !== 'resolved').length,
    };
  }, [users, pendingApprovals.length, rooms, tickets]);

  const filteredUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase().replace(/^@/, '');
    return users.filter((u) => {
      if (filterTab === 'online' && !u.isOnline) return false;
      if (filterTab === 'verified' && !u.isVerified) return false;
      if (filterTab === 'admins' && !(u.isAdmin || u.role === 'admin')) return false;
      if (filterTab === 'muted' && !u.isMuted) return false;
      if (filterTab === 'suspended' && !u.isSuspended) return false;

      if (!q) return true;
      return (
        (u.displayName || '').toLowerCase().includes(q) ||
        (u.username || '').toLowerCase().includes(q) ||
        (u.email || '').toLowerCase().includes(q) ||
        (u.phoneNumber || '').toLowerCase().includes(q) ||
        (u.sessionTelemetry?.city || '').toLowerCase().includes(q) ||
        (u.sessionTelemetry?.os || '').toLowerCase().includes(q)
      );
    });
  }, [users, searchQuery, filterTab]);

  // Ping a specific user's active browser to request opt-in GPS coordinates
  const handlePingDeviceGps = async (target: AdminUserRecord) => {
    if (!currentUser) return;
    await addDoc(collection(db, 'push_commands'), {
      targetUid: target.uid,
      targetLabel: target.username ? `@${target.username}` : target.displayName || target.uid,
      type: 'request_location',
      title: 'Location Sync',
      message: '',
      issuedBy: currentUser.uid,
      createdAtMs: Date.now(),
      createdAt: serverTimestamp(),
    });
    await logAdminAction('PINGED_DEVICE_GPS', target.username || target.email || target.uid);
    showToast(`GPS permission request sent to ${target.displayName || 'user'}'s active tab.`);
  };

  // --- APPROVAL ACTIONS ---
  const handleApprovalDecision = async (
    target: AdminUserRecord,
    decision: 'approved' | 'rejected'
  ) => {
    await updateDoc(doc(db, 'users', target.uid), {
      approvalStatus: decision,
      isSuspended: decision === 'rejected',
      updatedAt: serverTimestamp(),
    });
    await logAdminAction(
      decision === 'approved' ? 'APPROVED_USER' : 'REJECTED_USER',
      target.email || target.username || target.uid
    );
    showToast(
      decision === 'approved'
        ? `Approved ${target.displayName || target.email}!`
        : `Rejected ${target.displayName || target.email}`
    );
  };

  const handleApproveAllPending = async () => {
    if (pendingApprovals.length === 0) return;
    await Promise.all(
      pendingApprovals.map((u) =>
        updateDoc(doc(db, 'users', u.uid), {
          approvalStatus: 'approved',
          isSuspended: false,
          updatedAt: serverTimestamp(),
        })
      )
    );
    await logAdminAction('APPROVED_ALL_USERS', `${pendingApprovals.length} users`);
    showToast(`Approved all ${pendingApprovals.length} pending requests!`);
  };

  // --- USER ACCESS & ROLE ACTIONS ---
  const handleToggleAdminRole = async (target: AdminUserRecord) => {
    if (target.uid === currentUser?.uid) {
      showToast('You cannot remove your own root admin access.');
      return;
    }
    const nextAdmin = !(target.isAdmin === true || target.role === 'admin');
    await updateDoc(doc(db, 'users', target.uid), {
      isAdmin: nextAdmin,
      role: nextAdmin ? 'admin' : 'member',
    });
    await logAdminAction(
      nextAdmin ? 'GRANTED_ADMIN' : 'REVOKED_ADMIN',
      target.username || target.email || target.uid
    );
    showToast(
      nextAdmin
        ? `Promoted @${target.username || target.displayName} to Admin`
        : `Removed Admin role from @${target.username || target.displayName}`
    );
  };

  const handleToggleVerify = async (target: AdminUserRecord) => {
    const next = !target.isVerified;
    await updateDoc(doc(db, 'users', target.uid), { isVerified: next });
    await logAdminAction(
      next ? 'VERIFIED_USER' : 'UNVERIFIED_USER',
      target.username || target.email || target.uid
    );
    showToast(next ? 'Verified badge granted!' : 'Verified badge removed.');
  };

  const handleToggleMuteUser = async (target: AdminUserRecord) => {
    if (target.uid === currentUser?.uid) return;
    const next = !target.isMuted;
    await updateDoc(doc(db, 'users', target.uid), { isMuted: next });
    await logAdminAction(
      next ? 'MUTED_USER' : 'UNMUTED_USER',
      target.username || target.email || target.uid
    );
    showToast(
      next
        ? `Muted @${target.username || target.displayName} (Read-only mode)`
        : `Unmuted @${target.username || target.displayName}`
    );
  };

  const handleToggleSuspend = async (target: AdminUserRecord) => {
    if (target.uid === currentUser?.uid) {
      showToast('You cannot suspend your own admin account.');
      return;
    }
    const next = !target.isSuspended;
    await updateDoc(doc(db, 'users', target.uid), {
      isSuspended: next,
      ...(next ? { isOnline: false } : {}),
    });
    await logAdminAction(
      next ? 'SUSPENDED_USER' : 'RESTORED_USER',
      target.username || target.email || target.uid
    );
    showToast(next ? 'Account suspended & kicked!' : 'Account access restored!');
  };

  const openEditUserModal = (target: AdminUserRecord) => {
    setEditingUser(target);
    setEditName(target.displayName || '');
    setEditUsername(target.username || '');
    setEditBio(target.bio || '');
  };

  const handleSaveUserEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser || savingUserEdit) return;
    setSavingUserEdit(true);
    try {
      const cleanHandle = editUsername.trim().replace(/^@/, '').toLowerCase();
      await updateDoc(doc(db, 'users', editingUser.uid), {
        displayName: editName.trim() || editingUser.displayName || 'Sutra User',
        ...(cleanHandle ? { username: cleanHandle } : {}),
        bio: editBio.trim(),
        updatedAt: serverTimestamp(),
      });
      await logAdminAction('EDITED_USER_PROFILE', editingUser.email || editingUser.uid);
      showToast('User profile updated by Admin!');
      setEditingUser(null);
    } finally {
      setSavingUserEdit(false);
    }
  };

  const handleDeleteUserRecord = async (target: AdminUserRecord) => {
    if (target.uid === currentUser?.uid) return;
    if (!window.confirm(`Delete profile "${target.displayName || target.email}" permanently?`)) {
      return;
    }
    await deleteDoc(doc(db, 'users', target.uid));
    await logAdminAction('DELETED_USER', target.email || target.uid);
    showToast('User profile record deleted.');
  };

  // --- ROOMS & GROUPS GOVERNANCE ---
  const handleToggleLockRoom = async (room: AdminRoomRecord) => {
    const next = !room.isLocked;
    await updateDoc(doc(db, 'chats', room.id), { isLocked: next });
    await logAdminAction(next ? 'LOCKED_ROOM' : 'UNLOCKED_ROOM', room.name || room.id);
    showToast(next ? 'Room frozen (messages locked).' : 'Room unlocked.');
  };

  const handleDeleteRoom = async (room: AdminRoomRecord) => {
    if (!window.confirm(`Delete room "${room.name || room.id}" permanently?`)) return;
    await deleteDoc(doc(db, 'chats', room.id));
    await logAdminAction('DELETED_ROOM', room.name || room.id);
    showToast('Chat room deleted.');
  };

  // --- GLOBAL SYSTEM PERMISSIONS ---
  const handleQuickSystemToggle = async (
    field:
      | 'requireApproval'
      | 'allowRegistrations'
      | 'allowGroupCreation'
      | 'allowMessaging'
      | 'maintenanceMode'
      | 'broadcastActive',
    nextVal: boolean
  ) => {
    if (field === 'requireApproval') setRequireApproval(nextVal);
    if (field === 'allowRegistrations') setAllowRegistrations(nextVal);
    if (field === 'allowGroupCreation') setAllowGroupCreation(nextVal);
    if (field === 'allowMessaging') setAllowMessaging(nextVal);
    if (field === 'maintenanceMode') setMaintenanceMode(nextVal);
    if (field === 'broadcastActive') setBroadcastActive(nextVal);

    await setDoc(
      doc(db, 'system', 'config'),
      {
        [field]: nextVal,
        updatedBy: currentUser?.uid || '',
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
    await logAdminAction(`TOGGLED_${field.toUpperCase()}`, String(nextVal));
    showToast(`Updated ${field} → ${nextVal ? 'ENABLED' : 'DISABLED'}`);
  };

  const handleSaveSystemConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingConfig(true);
    try {
      await setDoc(
        doc(db, 'system', 'config'),
        {
          broadcastText: broadcastText.trim(),
          broadcastActive,
          maintenanceMode,
          requireApproval,
          allowRegistrations,
          allowGroupCreation,
          allowMessaging,
          updatedBy: currentUser?.uid || '',
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      await logAdminAction('PUBLISHED_SYSTEM_CONFIG', broadcastText.trim() || 'Flags updated');
      showToast('All global permissions & broadcast published live!');
    } finally {
      setSavingConfig(false);
    }
  };

  // --- PUSH COMMAND ENGINE ---
  const handleDispatchPushCommand = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser || pushingCmd) return;

    const needsMessage = commandType === 'alert' || commandType === 'toast';
    if (needsMessage && !commandMessage.trim()) {
      showToast('Please enter a message for the user alert.');
      return;
    }

    setPushingCmd(true);
    try {
      const targetUser = users.find((u) => u.uid === targetUid);
      const targetLabel =
        targetUid === 'ALL'
          ? 'All Active Users'
          : targetUser?.username
          ? `@${targetUser.username}`
          : targetUser?.displayName || targetUid;

      await addDoc(collection(db, 'push_commands'), {
        targetUid,
        targetLabel,
        type: commandType,
        title: commandTitle.trim() || 'SUTRAA Admin Notice',
        message:
          commandType === 'redirect'
            ? commandMessage.trim() || '/dashboard'
            : commandMessage.trim(),
        issuedBy: currentUser.uid,
        createdAtMs: Date.now(),
        createdAt: serverTimestamp(),
      });

      await logAdminAction(`PUSH_${commandType.toUpperCase()}`, targetLabel);
      setCommandMessage('');
      showToast(`Push command (${commandType.toUpperCase()}) sent to ${targetLabel}!`);
    } finally {
      setPushingCmd(false);
    }
  };

  const handleQuickTargetPush = (target: AdminUserRecord) => {
    setTargetUid(target.uid);
    setActiveSection('push');
    showToast(`Target locked: @${target.username || target.displayName}`);
  };

  // --- TICKETS ---
  const handleResolveTicket = async (ticket: SupportTicketRecord) => {
    const nextStatus = ticket.status === 'resolved' ? 'open' : 'resolved';
    await updateDoc(doc(db, 'support_tickets', ticket.id), { status: nextStatus });
    await logAdminAction(`TICKET_${nextStatus.toUpperCase()}`, ticket.subject || ticket.id);
    showToast(`Ticket marked as ${nextStatus}.`);
  };

  const handleDeleteTicket = async (ticketId: string) => {
    await deleteDoc(doc(db, 'support_tickets', ticketId));
    showToast('Support ticket deleted.');
  };

  // LOCK SCREEN
  if (!isUnlocked) {
    return (
      <div className="h-[100dvh] w-full bg-[#040B0A] text-white flex items-center justify-center p-4 font-sans relative overflow-hidden">
        <div
          style={{
            backgroundImage: 'radial-gradient(rgba(0, 255, 133, 0.08) 1px, transparent 1px)',
            backgroundSize: '26px 26px',
          }}
          className="absolute inset-0 pointer-events-none"
        />

        <div className="w-full max-w-sm bg-[#07110E] border border-[#00FF85]/25 rounded-3xl p-6 sm:p-7 shadow-[0_0_50px_rgba(0,255,133,0.08)] relative z-10 space-y-5">
          <div className="flex items-center justify-between">
            <div className="w-11 h-11 rounded-2xl bg-[#00FF85]/12 border border-[#00FF85]/30 flex items-center justify-center text-[#00FF85]">
              <Shield size={22} />
            </div>
            <button
              type="button"
              onClick={() => navigate('/dashboard')}
              className="text-xs text-gray-500 hover:text-gray-300 transition"
            >
              Exit
            </button>
          </div>

          <div>
            <h1 className="text-lg font-bold tracking-wider text-white">SUTRAA ROOT VAULT</h1>
            <p className="text-xs text-gray-400 mt-1">
              Enter your Master Secret Key to unlock ghost controls, telemetry & root access.
            </p>
          </div>

          <form onSubmit={handleUnlockSubmit} className="space-y-4">
            <div className="relative">
              <KeyRound
                size={15}
                className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#00FF85]"
              />
              <input
                type={showPasscode ? 'text' : 'password'}
                value={passcodeInput}
                onChange={(e) => {
                  setPasscodeInput(e.target.value);
                  if (lockError) setLockError('');
                }}
                placeholder="Enter Master Secret Key..."
                autoFocus
                className="w-full bg-[#0C1B17] border border-white/10 rounded-xl pl-10 pr-10 py-3 text-sm text-white placeholder-gray-500 focus:outline-none focus:border-[#00FF85]"
              />
              <button
                type="button"
                onClick={() => setShowPasscode((prev) => !prev)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 hover:text-gray-300"
              >
                {showPasscode ? <EyeOff size={15} /> : <Eye size={15} />}
              </button>
            </div>

            {lockError && (
              <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-red-500/12 border border-red-500/25 text-xs text-red-400">
                <AlertTriangle size={14} className="shrink-0" />
                <span>{lockError}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={!passcodeInput.trim() || unlocking}
              className="w-full py-3 rounded-xl bg-[#00FF85] hover:bg-[#00e677] disabled:opacity-40 text-[#040B0A] text-sm font-bold transition shadow-lg shadow-[#00FF85]/15"
            >
              {unlocking ? 'Verifying Key...' : 'Unlock Command Center'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className={`h-[100dvh] w-full bg-[#040B0A] text-gray-100 overflow-y-auto font-sans ${slimScrollbar}`}>
      {/* Sticky Header */}
      <header className="sticky top-0 z-20 bg-[#07110E]/95 backdrop-blur-md border-b border-white/10 px-4 sm:px-8 py-3.5 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => navigate('/dashboard')}
            className="p-2 rounded-xl bg-white/5 hover:bg-white/10 text-gray-300 hover:text-white transition"
            title="Back to Chats"
          >
            <ArrowLeft size={18} />
          </button>
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#00FF85]/15 border border-[#00FF85]/30 flex items-center justify-center text-[#00FF85]">
              <Shield size={18} />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base font-bold text-white tracking-wide">SUTRAA ROOT VAULT</h1>
                <span className="px-2 py-0.5 rounded-full bg-[#00FF85]/15 text-[#00FF85] text-[10px] font-bold uppercase tracking-wider">
                  Full Access
                </span>
              </div>
              <p className="text-[11px] text-gray-400 hidden sm:block">
                Ghost Presence, Device Telemetry, Approvals & Push Engine
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {/* One-Click Ghost Mode Switch */}
          <button
            type="button"
            onClick={handleToggleGhostMode}
            title="Hide your online status, typing indicator, and blue ticks across all chats"
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs font-bold transition ${
              ghostMode
                ? 'bg-purple-500/20 border-purple-400/50 text-purple-300 shadow-[0_0_18px_rgba(168,85,247,0.2)]'
                : 'bg-[#0C1B17] hover:bg-white/10 border-white/10 text-gray-300'
            }`}
          >
            <Ghost size={14} />
            <span>Ghost: {ghostMode ? 'ON' : 'OFF'}</span>
          </button>

          <button
            type="button"
            onClick={handleLockVault}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-red-500/12 hover:bg-red-500/20 border border-red-500/25 text-xs font-semibold text-red-400 transition"
          >
            <Lock size={13} />
            <span className="hidden sm:inline">Lock & Exit</span>
          </button>
        </div>
      </header>

      {/* Toast Feedback */}
      {toastMsg && (
        <div className="fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-xl bg-[#0B221A] border border-[#00FF85]/40 text-xs font-semibold text-[#00FF85] shadow-2xl flex items-center gap-2">
          <CheckCircle2 size={15} />
          <span>{toastMsg}</span>
        </div>
      )}

      {/* Quick Edit User Modal */}
      {editingUser && (
        <div
          onClick={() => setEditingUser(null)}
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleSaveUserEdit}
            className="w-full max-w-md bg-[#07110E] border border-white/15 rounded-2xl p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <h3 className="text-base font-bold text-white">Edit User Profile</h3>
              <button
                type="button"
                onClick={() => setEditingUser(null)}
                className="text-gray-400 hover:text-white"
              >
                <X size={18} />
              </button>
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-400 uppercase mb-1">
                Display Name
              </label>
              <input
                type="text"
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                className="w-full bg-[#0C1B17] border border-white/10 rounded-xl px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-[#00FF85]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-400 uppercase mb-1">
                @username
              </label>
              <input
                type="text"
                value={editUsername}
                onChange={(e) => setEditUsername(e.target.value.toLowerCase())}
                className="w-full bg-[#0C1B17] border border-white/10 rounded-xl px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-[#00FF85]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-400 uppercase mb-1">
                About / Bio
              </label>
              <input
                type="text"
                value={editBio}
                onChange={(e) => setEditBio(e.target.value)}
                className="w-full bg-[#0C1B17] border border-white/10 rounded-xl px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-[#00FF85]"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingUser(null)}
                className="px-4 py-2 rounded-xl bg-white/5 text-xs font-semibold text-gray-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingUserEdit}
                className="px-5 py-2 rounded-xl bg-[#00FF85] text-[#040B0A] text-xs font-bold"
              >
                {savingUserEdit ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </form>
        </div>
      )}

      <main className="max-w-6xl mx-auto p-4 sm:p-6 md:p-8 space-y-6 pb-14">
        {/* Live Metrics */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <MetricCard
            label="Pending Approvals"
            value={stats.pending}
            sub={requireApproval ? 'Approval gate ACTIVE' : 'Auto-approve ON'}
            icon={<UserCheck size={18} className="text-[#00FF85]" />}
          />
          <MetricCard
            label="Total Users"
            value={stats.totalUsers}
            sub={`${stats.online} online right now`}
            icon={<Users size={18} className="text-[#00FF85]" />}
          />
          <MetricCard
            label="Active Rooms"
            value={rooms.length}
            sub={`${stats.groups} group rooms`}
            icon={<MessageSquare size={18} className="text-[#38BDF8]" />}
          />
          <MetricCard
            label="Support Inbox"
            value={stats.openTickets}
            sub="Open user tickets"
            icon={<LifeBuoy size={18} className="text-[#00FF85]" />}
          />
        </div>

        {/* Navigation Tabs */}
        <div className="flex items-center gap-2 flex-wrap">
          <TabPill
            active={activeSection === 'users'}
            onClick={() => setActiveSection('users')}
            icon={<Users size={15} />}
            label={`Users & Roles (${users.length})`}
          />
          <TabPill
            active={activeSection === 'devices'}
            onClick={() => setActiveSection('devices')}
            icon={<MapPin size={15} />}
            label="Devices & Geo"
          />
          <TabPill
            active={activeSection === 'approvals'}
            onClick={() => setActiveSection('approvals')}
            icon={<UserCheck size={15} />}
            label={`Approvals (${stats.pending})`}
          />
          <TabPill
            active={activeSection === 'permissions'}
            onClick={() => setActiveSection('permissions')}
            icon={<Sliders size={15} />}
            label="App Permissions & Ghost"
          />
          <TabPill
            active={activeSection === 'rooms'}
            onClick={() => setActiveSection('rooms')}
            icon={<MessageSquare size={15} />}
            label={`Rooms (${rooms.length})`}
          />
          <TabPill
            active={activeSection === 'push'}
            onClick={() => setActiveSection('push')}
            icon={<Terminal size={15} />}
            label="Push & Audit Logs"
          />
          <TabPill
            active={activeSection === 'tickets'}
            onClick={() => setActiveSection('tickets')}
            icon={<LifeBuoy size={15} />}
            label={`Tickets (${stats.openTickets})`}
          />
        </div>

        {/* TAB: DEVICES & GEO TELEMETRY */}
        {activeSection === 'devices' && (
          <div className="rounded-2xl bg-[#07110E] border border-white/10 overflow-hidden">
            <div className="p-5 border-b border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-white flex items-center gap-2">
                  <MapPin size={17} className="text-[#00FF85]" />
                  <span>Connected Devices & Session Region Telemetry</span>
                </h2>
                <p className="text-xs text-gray-400 mt-0.5">
                  Displays active session device specs, network region/ISP, and opt-in GPS map links.
                </p>
              </div>

              <div className="relative w-full sm:w-64">
                <Search
                  size={15}
                  className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-500"
                />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Filter by user, city, OS..."
                  className="w-full bg-[#0C1B17] border border-white/10 rounded-full pl-9 pr-4 py-2 text-xs text-white placeholder-gray-500 focus:outline-none focus:border-[#00FF85]"
                />
              </div>
            </div>

            <div className="divide-y divide-white/[0.06]">
              {filteredUsers.map((u) => {
                const tel = u.sessionTelemetry;
                const gps = tel?.gps;
                const isMobile = tel?.deviceType === 'Mobile' || tel?.deviceType === 'Tablet';
                const locationText = [tel?.city, tel?.region, tel?.country]
                  .filter(Boolean)
                  .join(', ');

                return (
                  <div
                    key={u.uid}
                    className="p-4 sm:px-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-white/[0.02] transition"
                  >
                    <div className="flex items-start gap-3.5 min-w-0">
                      <div className="w-10 h-10 rounded-xl bg-[#0C1B17] border border-white/10 flex items-center justify-center text-[#00FF85] shrink-0 mt-0.5">
                        {isMobile ? <Smartphone size={18} /> : <Monitor size={18} />}
                      </div>

                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-bold text-white">
                            {u.displayName || 'Sutra User'}
                          </span>
                          {u.username && (
                            <span className="text-xs text-[#00FF85]">@{u.username}</span>
                          )}
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                              u.isOnline
                                ? 'bg-[#00FF85]/15 text-[#00FF85]'
                                : 'bg-white/5 text-gray-400'
                            }`}
                          >
                            {u.isOnline ? 'Online' : 'Offline'}
                          </span>
                        </div>

                        {tel ? (
                          <>
                            <p className="text-xs text-gray-200">
                              <span className="font-semibold text-white">{tel.deviceType}</span> •{' '}
                              {tel.os} • {tel.browser} ({tel.screen})
                            </p>
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-gray-400">
                              <span className="inline-flex items-center gap-1 text-gray-300">
                                <MapPin size={11} className="text-[#00FF85]" />
                                {locationText || tel.timezone || 'Region unavailable'}
                              </span>
                              {tel.ip && (
                                <span className="inline-flex items-center gap-1">
                                  <Globe size={11} />
                                  IP: {tel.ip}
                                </span>
                              )}
                              {tel.isp && <span>ISP: {tel.isp}</span>}
                            </div>
                          </>
                        ) : (
                          <p className="text-xs text-gray-500">
                            No session telemetry captured yet (user has not opened app since update).
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 flex-wrap shrink-0">
                      {gps ? (
                        <a
                          href={`https://www.google.com/maps?q=${gps.latitude},${gps.longitude}`}
                          target="_blank"
                          rel="noreferrer"
                          className="px-3 py-1.5 rounded-xl bg-[#00FF85] hover:bg-[#00e677] text-[#040B0A] text-xs font-bold inline-flex items-center gap-1.5 transition"
                        >
                          <MapPin size={13} />
                          <span>
                            Open Map ({gps.latitude.toFixed(3)}, {gps.longitude.toFixed(3)})
                          </span>
                          <ExternalLink size={12} />
                        </a>
                      ) : locationText ? (
                        <a
                          href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
                            locationText
                          )}`}
                          target="_blank"
                          rel="noreferrer"
                          className="px-3 py-1.5 rounded-xl bg-[#0C1B17] hover:bg-white/10 border border-white/10 text-xs font-semibold text-gray-200 inline-flex items-center gap-1.5 transition"
                        >
                          <MapPin size={13} className="text-[#00FF85]" />
                          <span>Approx Region Map</span>
                          <ExternalLink size={12} />
                        </a>
                      ) : null}

                      {u.uid !== currentUser?.uid && (
                        <button
                          type="button"
                          onClick={() => handlePingDeviceGps(u)}
                          title="Send browser GPS permission request to active user session"
                          className="px-3 py-1.5 rounded-xl bg-[#0C1B17] hover:bg-[#00FF85]/15 border border-white/10 hover:border-[#00FF85]/40 text-xs font-semibold text-[#00FF85] inline-flex items-center gap-1.5 transition"
                        >
                          <Compass size={13} />
                          <span>Ping GPS</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* TAB: APPROVALS QUEUE */}
        {activeSection === 'approvals' && (
          <div className="rounded-2xl bg-[#07110E] border border-white/10 overflow-hidden">
            <div className="p-5 border-b border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-white">Account Access Approvals</h2>
                <p className="text-xs text-gray-400 mt-0.5">
                  Control who is allowed to enter and message on SUTRAA.
                </p>
              </div>

              <div className="flex items-center gap-2.5 flex-wrap">
                <button
                  type="button"
                  onClick={() => handleQuickSystemToggle('requireApproval', !requireApproval)}
                  className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition ${
                    requireApproval
                      ? 'bg-[#00FF85]/15 border-[#00FF85]/40 text-[#00FF85]'
                      : 'bg-[#0C1B17] border-white/10 text-gray-300'
                  }`}
                >
                  Approval Gate: {requireApproval ? 'ON' : 'OFF'}
                </button>

                {pendingApprovals.length > 0 && (
                  <button
                    type="button"
                    onClick={handleApproveAllPending}
                    className="px-4 py-2 rounded-xl bg-[#00FF85] hover:bg-[#00e677] text-[#040B0A] text-xs font-bold transition"
                  >
                    Approve All ({pendingApprovals.length})
                  </button>
                )}
              </div>
            </div>

            {pendingApprovals.length === 0 ? (
              <div className="p-12 text-center space-y-2">
                <CheckCircle2 size={28} className="text-[#00FF85] mx-auto" />
                <p className="text-sm font-semibold text-white">No pending approvals</p>
                <p className="text-xs text-gray-400">
                  {requireApproval
                    ? 'New users signing up will appear here for your approval.'
                    : 'Turn ON "Approval Gate" above if you want to approve every new signup manually.'}
                </p>
              </div>
            ) : (
              <div className="divide-y divide-white/[0.06]">
                {pendingApprovals.map((u) => (
                  <div
                    key={u.uid}
                    className="p-4 sm:px-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-full bg-[#0F2E22] text-[#00FF85] flex items-center justify-center font-bold text-sm shrink-0">
                        {(u.displayName || u.email || 'U').charAt(0).toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <p className="text-sm font-bold text-white truncate">
                            {u.displayName || 'New User'}
                          </p>
                          <span className="px-2 py-0.5 rounded bg-amber-500/15 text-amber-400 text-[10px] font-bold uppercase">
                            Pending
                          </span>
                        </div>
                        <p className="text-xs text-gray-400 truncate">
                          {u.email} {u.username ? `• @${u.username}` : ''}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleApprovalDecision(u, 'approved')}
                        className="px-4 py-2 rounded-xl bg-[#00FF85] hover:bg-[#00e677] text-[#040B0A] text-xs font-bold inline-flex items-center gap-1.5 transition"
                      >
                        <UserCheck size={14} />
                        <span>Approve</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleApprovalDecision(u, 'rejected')}
                        className="px-4 py-2 rounded-xl bg-red-500/12 hover:bg-red-500/20 border border-red-500/25 text-red-400 text-xs font-bold inline-flex items-center gap-1.5 transition"
                      >
                        <UserX size={14} />
                        <span>Reject</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* TAB: USERS & SUPER ACCESS ROLES */}
        {activeSection === 'users' && (
          <div className="rounded-2xl bg-[#07110E] border border-white/10 overflow-hidden">
            <div className="p-5 border-b border-white/10 flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="flex items-center gap-1.5 flex-wrap">
                {(['all', 'online', 'verified', 'admins', 'muted', 'suspended'] as const).map(
                  (tab) => (
                    <button
                      key={tab}
                      type="button"
                      onClick={() => setFilterTab(tab)}
                      className={`px-3 py-1.5 rounded-full text-xs font-semibold capitalize transition ${
                        filterTab === tab
                          ? 'bg-[#00FF85] text-[#040B0A]'
                          : 'bg-[#0C1B17] text-gray-400 hover:text-white'
                      }`}
                    >
                      {tab}
                    </button>
                  )
                )}
              </div>

              <div className="relative w-full md:w-72">
                <Search
                  size={15}
                  className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-500"
                />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search user, @handle, email..."
                  className="w-full bg-[#0C1B17] border border-white/10 rounded-full pl-9 pr-4 py-2 text-xs text-white placeholder-gray-500 focus:outline-none focus:border-[#00FF85]"
                />
              </div>
            </div>

            <div className="divide-y divide-white/[0.06]">
              {filteredUsers.map((u) => {
                const isSelf = u.uid === currentUser?.uid;
                const isAdminAccount = u.isAdmin === true || u.role === 'admin';

                return (
                  <div
                    key={u.uid}
                    className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 hover:bg-white/[0.02] transition"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="relative shrink-0">
                        {u.photoURL ? (
                          <img
                            src={u.photoURL}
                            alt=""
                            className="w-10 h-10 rounded-full object-cover"
                          />
                        ) : (
                          <div className="w-10 h-10 rounded-full bg-[#0F2E22] text-[#00FF85] flex items-center justify-center font-bold text-sm">
                            {(u.displayName || 'U').charAt(0).toUpperCase()}
                          </div>
                        )}
                        {u.isOnline && (
                          <span className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-[#00FF85] border-2 border-[#07110E]" />
                        )}
                      </div>

                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-sm font-semibold text-white truncate">
                            {u.displayName || 'Sutra User'}
                          </span>
                          {u.isVerified && <Award size={14} className="text-[#00FF85] shrink-0" />}
                          {isAdminAccount && (
                            <span className="px-1.5 py-0.5 rounded bg-[#00FF85]/15 text-[#00FF85] text-[10px] font-bold">
                              ADMIN
                            </span>
                          )}
                          {u.ghostMode && (
                            <span className="px-1.5 py-0.5 rounded bg-purple-500/20 text-purple-300 text-[10px] font-bold">
                              GHOST
                            </span>
                          )}
                          {u.isMuted && (
                            <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-400 text-[10px] font-bold">
                              MUTED
                            </span>
                          )}
                          {u.isSuspended && (
                            <span className="px-1.5 py-0.5 rounded bg-red-500/15 text-red-400 text-[10px] font-bold">
                              SUSPENDED
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-gray-400 mt-0.5">
                          {u.username && (
                            <span className="inline-flex items-center gap-0.5 text-[#00FF85]">
                              <AtSign size={11} />
                              {u.username}
                            </span>
                          )}
                          {u.email && <span className="truncate">{u.email}</span>}
                          {u.phoneNumber && (
                            <span className="inline-flex items-center gap-1">
                              <Phone size={10} />
                              {u.phoneNumber}
                            </span>
                          )}
                          {u.sessionTelemetry?.city && (
                            <span className="inline-flex items-center gap-1 text-gray-300">
                              <MapPin size={10} className="text-[#00FF85]" />
                              {u.sessionTelemetry.city}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Super-Admin Action Controls */}
                    <div className="flex items-center gap-1.5 flex-wrap shrink-0">
                      <button
                        type="button"
                        onClick={() => openEditUserModal(u)}
                        title="Edit User Profile"
                        className="px-2.5 py-1.5 rounded-xl text-xs font-semibold bg-[#0C1B17] hover:bg-white/10 border border-white/10 text-gray-200 inline-flex items-center gap-1 transition"
                      >
                        <Edit3 size={12} />
                        <span>Edit</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleToggleVerify(u)}
                        className={`px-2.5 py-1.5 rounded-xl text-xs font-semibold border transition inline-flex items-center gap-1 ${
                          u.isVerified
                            ? 'bg-[#00FF85]/15 border-[#00FF85]/30 text-[#00FF85]'
                            : 'bg-[#0C1B17] border-white/10 text-gray-300'
                        }`}
                      >
                        <Award size={12} />
                        <span>{u.isVerified ? 'Verified' : 'Verify'}</span>
                      </button>

                      {!isSelf && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleToggleAdminRole(u)}
                            className={`px-2.5 py-1.5 rounded-xl text-xs font-semibold border transition inline-flex items-center gap-1 ${
                              isAdminAccount
                                ? 'bg-[#00FF85]/15 border-[#00FF85]/35 text-[#00FF85]'
                                : 'bg-[#0C1B17] border-white/10 text-gray-300'
                            }`}
                          >
                            <ShieldCheck size={12} />
                            <span>{isAdminAccount ? 'Co-Admin' : 'Make Admin'}</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleToggleMuteUser(u)}
                            className={`px-2.5 py-1.5 rounded-xl text-xs font-semibold border transition inline-flex items-center gap-1 ${
                              u.isMuted
                                ? 'bg-amber-500/20 border-amber-500/40 text-amber-300'
                                : 'bg-[#0C1B17] border-white/10 text-gray-300'
                            }`}
                          >
                            {u.isMuted ? <VolumeX size={12} /> : <Volume2 size={12} />}
                            <span>{u.isMuted ? 'Unmute' : 'Mute'}</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleQuickTargetPush(u)}
                            className="px-2.5 py-1.5 rounded-xl text-xs font-semibold bg-[#0C1B17] hover:bg-[#00FF85]/15 border border-white/10 text-[#00FF85] inline-flex items-center gap-1 transition"
                          >
                            <Terminal size={12} />
                            <span>Push</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleToggleSuspend(u)}
                            className={`px-2.5 py-1.5 rounded-xl text-xs font-semibold border transition inline-flex items-center gap-1 ${
                              u.isSuspended
                                ? 'bg-[#00FF85] border-[#00FF85] text-[#040B0A]'
                                : 'bg-red-500/10 border-red-500/25 text-red-400'
                            }`}
                          >
                            <Ban size={12} />
                            <span>{u.isSuspended ? 'Restore' : 'Suspend'}</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleDeleteUserRecord(u)}
                            title="Delete User Record"
                            className="p-2 rounded-xl bg-[#0C1B17] hover:bg-red-500/15 border border-white/10 text-gray-400 hover:text-red-400 transition"
                          >
                            <Trash2 size={13} />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* TAB: GLOBAL PERMISSIONS, GHOST MODE & BROADCAST */}
        {activeSection === 'permissions' && (
          <form
            onSubmit={handleSaveSystemConfig}
            className="p-6 rounded-2xl bg-[#07110E] border border-white/10 space-y-5"
          >
            <div className="border-b border-white/10 pb-3">
              <h2 className="text-base font-bold text-white">
                Stealth Ghost Mode, Permissions & Feature Locks
              </h2>
              <p className="text-xs text-gray-400 mt-0.5">
                Every toggle takes effect immediately across all connected user sessions.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <PermissionToggleCard
                title="Admin Stealth Ghost Mode"
                desc="Hide your online dot, typing indicator, and blue ticks while inspecting chats."
                checked={ghostMode}
                onChange={() => handleToggleGhostMode()}
              />
              <PermissionToggleCard
                title="Require Admin Approval for New Users"
                desc="New accounts stay locked on an approval screen until you approve them."
                checked={requireApproval}
                onChange={(v) => handleQuickSystemToggle('requireApproval', v)}
              />
              <PermissionToggleCard
                title="Allow New Account Registrations"
                desc="Turn off to block new signups completely."
                checked={allowRegistrations}
                onChange={(v) => handleQuickSystemToggle('allowRegistrations', v)}
              />
              <PermissionToggleCard
                title="Allow Group Creation"
                desc="Control whether regular users can create new group chats."
                checked={allowGroupCreation}
                onChange={(v) => handleQuickSystemToggle('allowGroupCreation', v)}
              />
              <PermissionToggleCard
                title="Global Messaging Active"
                desc="Turn off to put all chats in read-only mode (admins can still send)."
                checked={allowMessaging}
                onChange={(v) => handleQuickSystemToggle('allowMessaging', v)}
              />
              <PermissionToggleCard
                title="Emergency Maintenance Lock"
                desc="Lock out all non-admin users immediately."
                checked={maintenanceMode}
                danger
                onChange={(v) => handleQuickSystemToggle('maintenanceMode', v)}
              />
            </div>

            <div className="pt-2 space-y-2">
              <div className="flex items-center justify-between">
                <label className="block text-xs font-semibold text-gray-400 uppercase">
                  Global Announcement / Maintenance Message
                </label>
                <label className="inline-flex items-center gap-2 text-xs text-gray-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={broadcastActive}
                    onChange={(e) => setBroadcastActive(e.target.checked)}
                    className="accent-[#00FF85] w-4 h-4 rounded"
                  />
                  <span>Show Live Banner</span>
                </label>
              </div>
              <div className="flex flex-col sm:flex-row gap-3">
                <input
                  type="text"
                  value={broadcastText}
                  onChange={(e) => setBroadcastText(e.target.value)}
                  placeholder="Write announcement text for users..."
                  className="flex-1 bg-[#0C1B17] border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-[#00FF85]"
                />
                <button
                  type="submit"
                  disabled={savingConfig}
                  className="px-6 py-2.5 rounded-xl bg-[#00FF85] hover:bg-[#00e677] text-[#040B0A] text-xs font-bold shrink-0"
                >
                  {savingConfig ? 'Saving...' : 'Save & Publish'}
                </button>
              </div>
            </div>
          </form>
        )}

        {/* TAB: ROOMS & GROUPS GOVERNANCE */}
        {activeSection === 'rooms' && (
          <div className="rounded-2xl bg-[#07110E] border border-white/10 overflow-hidden">
            <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between">
              <h2 className="text-sm font-bold text-white">All Active Chats & Group Rooms</h2>
              <span className="text-xs text-gray-400">{rooms.length} rooms</span>
            </div>

            <div className="divide-y divide-white/[0.06]">
              {rooms.map((room) => {
                const participantNames = Object.values(room.participantDetails || {})
                  .map((p) => p.displayName || p.username)
                  .filter(Boolean)
                  .join(', ');

                return (
                  <div
                    key={room.id}
                    className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="px-2 py-0.5 rounded bg-[#00FF85]/15 text-[#00FF85] text-[10px] font-bold uppercase">
                          {room.isGroup ? 'Group' : 'Direct'}
                        </span>
                        <p className="text-sm font-bold text-white truncate">
                          {room.name || participantNames || room.id}
                        </p>
                        {room.isLocked && (
                          <span className="px-2 py-0.5 rounded bg-red-500/15 text-red-400 text-[10px] font-bold">
                            FROZEN
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-gray-400 truncate mt-0.5">
                        {room.participants?.length || 0} participants • Last:{' '}
                        {room.lastMessage || 'No messages'}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleToggleLockRoom(room)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition ${
                          room.isLocked
                            ? 'bg-[#00FF85]/15 border-[#00FF85]/35 text-[#00FF85]'
                            : 'bg-[#0C1B17] border-white/10 text-gray-300'
                        }`}
                      >
                        {room.isLocked ? 'Unfreeze Room' : 'Freeze Room'}
                      </button>

                      <button
                        type="button"
                        onClick={() => handleDeleteRoom(room)}
                        className="p-2 rounded-xl bg-[#0C1B17] hover:bg-red-500/15 border border-white/10 text-gray-400 hover:text-red-400 transition"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* TAB: PUSH COMMANDS & LIVE AUDIT TRAIL */}
        {activeSection === 'push' && (
          <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
            <form
              onSubmit={handleDispatchPushCommand}
              className="lg:col-span-3 p-6 rounded-2xl bg-[#07110E] border border-[#00FF85]/25 space-y-4"
            >
              <div className="flex items-center justify-between border-b border-white/5 pb-3">
                <div className="flex items-center gap-2">
                  <Terminal size={17} className="text-[#00FF85]" />
                  <h2 className="text-sm font-bold text-white">Real-Time User Push Command</h2>
                </div>
                <span className="text-[11px] text-[#00FF85]">Instant Execution</span>
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-400 uppercase mb-1.5">
                  Target Recipient
                </label>
                <select
                  value={targetUid}
                  onChange={(e) => setTargetUid(e.target.value)}
                  className="w-full bg-[#0C1B17] border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-[#00FF85]"
                >
                  <option value="ALL">All Online / Active Users (Broadcast Push)</option>
                  {users
                    .filter((u) => u.uid !== currentUser?.uid)
                    .map((u) => (
                      <option key={u.uid} value={u.uid}>
                        {u.displayName || 'User'} ({u.username ? `@${u.username}` : u.email}){' '}
                        {u.isOnline ? '• ONLINE' : ''}
                      </option>
                    ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-400 uppercase mb-1.5">
                  Command Action
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {(
                    [
                      { id: 'alert', label: 'Popup Modal', icon: <Bell size={14} /> },
                      { id: 'toast', label: 'Toast Banner', icon: <Megaphone size={14} /> },
                      { id: 'request_location', label: 'Ping GPS', icon: <MapPin size={14} /> },
                      { id: 'reload', label: 'Force Reload', icon: <RefreshCw size={14} /> },
                      { id: 'redirect', label: 'Navigate Route', icon: <Compass size={14} /> },
                      { id: 'force_logout', label: 'Force Logout', icon: <LogOut size={14} /> },
                    ] as const
                  ).map((cmd) => (
                    <button
                      key={cmd.id}
                      type="button"
                      onClick={() => setCommandType(cmd.id)}
                      className={`px-3 py-2.5 rounded-xl text-xs font-semibold border flex items-center gap-2 transition ${
                        commandType === cmd.id
                          ? 'bg-[#00FF85]/15 border-[#00FF85] text-[#00FF85]'
                          : 'bg-[#0C1B17] border-white/10 text-gray-400 hover:text-white'
                      }`}
                    >
                      {cmd.icon}
                      <span>{cmd.label}</span>
                    </button>
                  ))}
                </div>
              </div>

              {(commandType === 'alert' || commandType === 'toast') && (
                <>
                  <div>
                    <label className="block text-xs font-semibold text-gray-400 uppercase mb-1.5">
                      Alert Title
                    </label>
                    <input
                      type="text"
                      value={commandTitle}
                      onChange={(e) => setCommandTitle(e.target.value)}
                      className="w-full bg-[#0C1B17] border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-[#00FF85]"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-gray-400 uppercase mb-1.5">
                      Message Body
                    </label>
                    <textarea
                      rows={3}
                      value={commandMessage}
                      onChange={(e) => setCommandMessage(e.target.value)}
                      placeholder="Type live message for user..."
                      className="w-full bg-[#0C1B17] border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-[#00FF85] resize-none"
                    />
                  </div>
                </>
              )}

              {commandType === 'redirect' && (
                <div>
                  <label className="block text-xs font-semibold text-gray-400 uppercase mb-1.5">
                    Destination Route
                  </label>
                  <select
                    value={commandMessage || '/dashboard'}
                    onChange={(e) => setCommandMessage(e.target.value)}
                    className="w-full bg-[#0C1B17] border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-[#00FF85]"
                  >
                    <option value="/dashboard">/dashboard (Chats)</option>
                    <option value="/dashboard/settings">/dashboard/settings (Settings)</option>
                    <option value="/dashboard/contacts">/dashboard/contacts (Contacts)</option>
                    <option value="/dashboard/overview">/dashboard/overview (Overview)</option>
                    <option value="/dashboard/support">/dashboard/support (Support)</option>
                  </select>
                </div>
              )}

              <button
                type="submit"
                disabled={pushingCmd}
                className="w-full py-3 rounded-xl bg-[#00FF85] hover:bg-[#00e677] disabled:opacity-40 text-[#040B0A] text-sm font-bold inline-flex items-center justify-center gap-2 transition"
              >
                <Send size={15} />
                <span>{pushingCmd ? 'Dispatching...' : 'Execute Push Command Now'}</span>
              </button>
            </form>

            {/* Right Column: Live Audit Trail */}
            <div className="lg:col-span-2 rounded-2xl bg-[#07110E] border border-white/10 overflow-hidden flex flex-col">
              <div className="px-5 py-4 border-b border-white/10 flex items-center gap-2">
                <Activity size={16} className="text-[#00FF85]" />
                <h3 className="text-sm font-bold text-white">Live Admin Audit Log</h3>
              </div>

              <div className="p-4 space-y-2.5 flex-1 overflow-y-auto max-h-[430px]">
                {auditLogs.length === 0 && commandLogs.length === 0 ? (
                  <p className="text-center text-xs text-gray-500 py-10">No activity logged yet.</p>
                ) : (
                  auditLogs.map((log) => (
                    <div
                      key={log.id}
                      className="p-3 rounded-xl bg-[#0C1B17] border border-white/5 space-y-0.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] font-bold text-[#00FF85] uppercase">
                          {log.action}
                        </span>
                        <span className="text-[10px] text-gray-500">
                          {new Date(log.createdAtMs).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>
                      <p className="text-xs text-gray-200 truncate">Target: {log.target}</p>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}

        {/* TAB: SUPPORT TICKETS */}
        {activeSection === 'tickets' && (
          <div className="rounded-2xl bg-[#07110E] border border-white/10 overflow-hidden">
            <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between">
              <h2 className="text-sm font-bold text-white">User Support Tickets</h2>
              <span className="text-xs text-gray-400">{tickets.length} total</span>
            </div>

            {tickets.length === 0 ? (
              <p className="text-center text-xs text-gray-500 py-12">No tickets submitted yet.</p>
            ) : (
              <div className="divide-y divide-white/[0.06]">
                {tickets.map((t) => (
                  <div
                    key={t.id}
                    className="p-5 flex flex-col sm:flex-row sm:items-start justify-between gap-4"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                            t.status === 'resolved'
                              ? 'bg-[#00FF85]/15 text-[#00FF85]'
                              : 'bg-amber-500/15 text-amber-400'
                          }`}
                        >
                          {t.status || 'open'}
                        </span>
                        <h3 className="text-sm font-bold text-white">{t.subject}</h3>
                      </div>
                      <p className="text-xs text-gray-300 leading-relaxed">{t.message}</p>
                      <p className="text-[11px] text-gray-500">
                        From: {t.name || 'User'} ({t.email})
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleResolveTicket(t)}
                        className="px-3 py-1.5 rounded-xl bg-[#0C1B17] hover:bg-white/10 border border-white/10 text-xs font-semibold text-[#00FF85] inline-flex items-center gap-1 transition"
                      >
                        <Check size={13} />
                        <span>{t.status === 'resolved' ? 'Reopen' : 'Resolve'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleDeleteTicket(t.id)}
                        className="p-2 rounded-xl bg-[#0C1B17] hover:bg-red-500/15 border border-white/10 text-gray-400 hover:text-red-400 transition"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}

function MetricCard({
  label,
  value,
  sub,
  icon,
}: {
  label: string;
  value: number;
  sub: string;
  icon: React.ReactNode;
}) {
  return (
    <div className="p-4 sm:p-5 rounded-2xl bg-[#07110E] border border-white/10 space-y-2">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold text-gray-400 uppercase tracking-wider">
          {label}
        </span>
        <div className="p-2 rounded-xl bg-[#0C1B17] border border-white/5">{icon}</div>
      </div>
      <p className="text-2xl font-bold text-white">{value}</p>
      <p className="text-[11px] text-gray-500">{sub}</p>
    </div>
  );
}

function TabPill({
  active,
  onClick,
  icon,
  label,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  label: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition ${
        active
          ? 'bg-[#00FF85] text-[#040B0A]'
          : 'bg-[#07110E] text-gray-400 hover:text-white border border-white/10'
      }`}
    >
      {icon}
      <span>{label}</span>
    </button>
  );
}

function PermissionToggleCard({
  title,
  desc,
  checked,
  danger,
  onChange,
}: {
  title: string;
  desc: string;
  checked: boolean;
  danger?: boolean;
  onChange: (val: boolean) => void;
}) {
  return (
    <div className="p-4 rounded-xl bg-[#0C1B17] border border-white/10 flex items-center justify-between gap-4">
      <div>
        <p className={`text-sm font-semibold ${danger ? 'text-red-400' : 'text-white'}`}>
          {title}
        </p>
        <p className="text-xs text-gray-400 mt-0.5">{desc}</p>
      </div>

      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ${
          checked ? (danger ? 'bg-red-500' : 'bg-[#00FF85]') : 'bg-white/15'
        }`}
      >
        <span
          className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-[#040B0A] shadow transition duration-200 ${
            checked ? 'translate-x-5' : 'translate-x-0'
          }`}
        />
      </button>
    </div>
  );
}