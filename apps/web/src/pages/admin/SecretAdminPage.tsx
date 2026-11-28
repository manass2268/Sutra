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
  Lock,
  KeyRound,
  Users,
  MessageSquare,
  Ban,
  CheckCircle2,
  Search,
  Bell,
  ArrowLeft,
  Radio,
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
} from 'lucide-react';
import { db } from '../../lib/firebase';
import { useAuth } from '../../contexts/AuthContext';
import { slimScrollbar } from '../../types/chat';

interface AdminUserRecord {
  uid: string;
  displayName?: string;
  username?: string;
  email?: string;
  phoneNumber?: string;
  photoURL?: string;
  isOnline?: boolean;
  isVerified?: boolean;
  isSuspended?: boolean;
  isAdmin?: boolean;
  role?: string;
}

type PushCommandType = 'alert' | 'toast' | 'reload' | 'force_logout' | 'redirect';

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

  // Live Firestore Data States
  const [users, setUsers] = useState<AdminUserRecord[]>([]);
  const [totalChats, setTotalChats] = useState(0);
  const [totalGroups, setTotalGroups] = useState(0);
  const [commandLogs, setCommandLogs] = useState<PushCommandLog[]>([]);
  const [tickets, setTickets] = useState<SupportTicketRecord[]>([]);

  // Section Tabs & Filters
  const [activeSection, setActiveSection] = useState<'users' | 'push' | 'tickets'>('users');
  const [searchQuery, setSearchQuery] = useState('');
  const [filterTab, setFilterTab] = useState<'all' | 'online' | 'verified' | 'suspended'>('all');

  // User Push Command Console States
  const [targetUid, setTargetUid] = useState<string>('ALL');
  const [commandType, setCommandType] = useState<PushCommandType>('alert');
  const [commandTitle, setCommandTitle] = useState('System Notice');
  const [commandMessage, setCommandMessage] = useState('');
  const [pushingCmd, setPushingCmd] = useState(false);

  // System Broadcast & Maintenance
  const [broadcastText, setBroadcastText] = useState('');
  const [broadcastActive, setBroadcastActive] = useState(false);
  const [maintenanceMode, setMaintenanceMode] = useState(false);
  const [savingBroadcast, setSavingBroadcast] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 2800);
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
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );

      sessionStorage.setItem('sutraa_vault_unlocked', 'true');
      setIsUnlocked(true);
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

  // Real-time Listeners (Attach once unlocked)
  useEffect(() => {
    if (!isUnlocked) return;

    const unsubUsers = onSnapshot(collection(db, 'users'), (snap) => {
      const list: AdminUserRecord[] = snap.docs.map((d) => ({
        uid: d.id,
        ...d.data(),
      }));
      setUsers(list);
    });

    const unsubChats = onSnapshot(collection(db, 'chats'), (snap) => {
      setTotalChats(snap.size);
      const groups = snap.docs.filter((d) => d.data().isGroup === true).length;
      setTotalGroups(groups);
    });

    const unsubSystem = onSnapshot(doc(db, 'system', 'config'), (snap) => {
      if (snap.exists()) {
        const data = snap.data();
        setBroadcastText(data.broadcastText || '');
        setBroadcastActive(Boolean(data.broadcastActive));
        setMaintenanceMode(Boolean(data.maintenanceMode));
      }
    });

    const unsubCommands = onSnapshot(
      query(collection(db, 'push_commands'), orderBy('createdAtMs', 'desc'), limit(12)),
      (snap) => {
        const logs = snap.docs.map((d) => ({
          id: d.id,
          ...d.data(),
        })) as PushCommandLog[];
        setCommandLogs(logs);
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

    return () => {
      unsubUsers();
      unsubChats();
      unsubSystem();
      unsubCommands();
      unsubTickets();
    };
  }, [isUnlocked]);

  const stats = useMemo(() => {
    return {
      totalUsers: users.length,
      online: users.filter((u) => u.isOnline).length,
      suspended: users.filter((u) => u.isSuspended).length,
      verified: users.filter((u) => u.isVerified).length,
      openTickets: tickets.filter((t) => t.status !== 'resolved').length,
    };
  }, [users, tickets]);

  const filteredUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase().replace(/^@/, '');
    return users.filter((u) => {
      if (filterTab === 'online' && !u.isOnline) return false;
      if (filterTab === 'verified' && !u.isVerified) return false;
      if (filterTab === 'suspended' && !u.isSuspended) return false;

      if (!q) return true;
      return (
        (u.displayName || '').toLowerCase().includes(q) ||
        (u.username || '').toLowerCase().includes(q) ||
        (u.email || '').toLowerCase().includes(q) ||
        (u.phoneNumber || '').toLowerCase().includes(q)
      );
    });
  }, [users, searchQuery, filterTab]);

  // Execute Real-Time Push Command to Target User(s)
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

      setCommandMessage('');
      showToast(`Push command (${commandType.toUpperCase()}) dispatched to ${targetLabel}!`);
    } catch {
      showToast('Failed to dispatch push command. Check Firestore permissions.');
    } finally {
      setPushingCmd(false);
    }
  };

  const handleQuickTargetPush = (target: AdminUserRecord) => {
    setTargetUid(target.uid);
    setActiveSection('push');
    showToast(`Target locked: @${target.username || target.displayName}`);
  };

  const handleClearCommandLogs = async () => {
    await Promise.all(commandLogs.map((log) => deleteDoc(doc(db, 'push_commands', log.id))));
    showToast('Push command history cleared.');
  };

  const handleToggleVerify = async (target: AdminUserRecord) => {
    const next = !target.isVerified;
    await updateDoc(doc(db, 'users', target.uid), { isVerified: next });
    showToast(
      next
        ? `Verified badge granted to @${target.username || target.displayName}`
        : `Verified badge removed from @${target.username || target.displayName}`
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
    showToast(
      next
        ? `Suspended & kicked @${target.username || target.displayName}`
        : `Restored @${target.username || target.displayName}`
    );
  };

  const handleDeleteUserRecord = async (target: AdminUserRecord) => {
    if (target.uid === currentUser?.uid) return;
    const confirmed = window.confirm(
      `Remove user profile "${target.displayName || target.email}" from SUTRAA directory?`
    );
    if (!confirmed) return;

    await deleteDoc(doc(db, 'users', target.uid));
    showToast(`Deleted profile record for ${target.displayName || 'user'}`);
  };

  const handleResolveTicket = async (ticket: SupportTicketRecord) => {
    const nextStatus = ticket.status === 'resolved' ? 'open' : 'resolved';
    await updateDoc(doc(db, 'support_tickets', ticket.id), { status: nextStatus });
    showToast(`Ticket marked as ${nextStatus}.`);
  };

  const handleDeleteTicket = async (ticketId: string) => {
    await deleteDoc(doc(db, 'support_tickets', ticketId));
    showToast('Support ticket removed.');
  };

  const handleSaveSystemConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingBroadcast(true);
    try {
      await setDoc(
        doc(db, 'system', 'config'),
        {
          broadcastText: broadcastText.trim(),
          broadcastActive,
          maintenanceMode,
          updatedBy: currentUser?.uid || '',
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      showToast('System controls updated live across all clients!');
    } finally {
      setSavingBroadcast(false);
    }
  };

  // SCREEN 1: STEALTH SECURITY TERMINAL LOCK SCREEN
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
              Enter your Master Secret Key to unlock administrative controls.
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

  // SCREEN 2: UNLOCKED REAL-TIME ADMIN COMMAND CENTER
  return (
    <div className={`h-[100dvh] w-full bg-[#040B0A] text-gray-100 overflow-y-auto font-sans ${slimScrollbar}`}>
      <header className="sticky top-0 z-20 bg-[#07110E]/95 backdrop-blur-md border-b border-white/10 px-4 sm:px-8 py-3.5 flex items-center justify-between">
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
                <h1 className="text-base font-bold text-white tracking-wide">SUTRAA CORE VAULT</h1>
                <span className="px-2 py-0.5 rounded-full bg-[#00FF85]/15 text-[#00FF85] text-[10px] font-bold uppercase tracking-wider">
                  Live Sync
                </span>
              </div>
              <p className="text-[11px] text-gray-400">Real-Time Governance & User Push Engine</p>
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={handleLockVault}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-red-500/12 hover:bg-red-500/20 border border-red-500/25 text-xs font-semibold text-red-400 transition"
        >
          <Lock size={13} />
          <span>Lock & Exit</span>
        </button>
      </header>

      {toastMsg && (
        <div className="fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-xl bg-[#0B221A] border border-[#00FF85]/40 text-xs font-semibold text-[#00FF85] shadow-2xl flex items-center gap-2">
          <CheckCircle2 size={15} />
          <span>{toastMsg}</span>
        </div>
      )}

      <main className="max-w-6xl mx-auto p-4 sm:p-6 md:p-8 space-y-6 pb-12">
        {/* Live Metrics */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <MetricCard
            label="Total Users"
            value={stats.totalUsers}
            sub={`${stats.verified} verified`}
            icon={<Users size={18} className="text-[#00FF85]" />}
          />
          <MetricCard
            label="Online Now"
            value={stats.online}
            sub="Active sessions"
            icon={<Radio size={18} className="text-[#00FF85]" />}
          />
          <MetricCard
            label="Active Rooms"
            value={totalChats}
            sub={`${totalGroups} group chats`}
            icon={<MessageSquare size={18} className="text-[#38BDF8]" />}
          />
          <MetricCard
            label="Support Inbox"
            value={stats.openTickets}
            sub={`${stats.suspended} suspended users`}
            icon={<LifeBuoy size={18} className="text-[#00FF85]" />}
          />
        </div>

        {/* Global Announcement & Maintenance Banner */}
        <form
          onSubmit={handleSaveSystemConfig}
          className="p-5 sm:p-6 rounded-2xl bg-[#07110E] border border-white/10 space-y-4"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-white/5 pb-3">
            <div className="flex items-center gap-2">
              <Megaphone size={17} className="text-[#00FF85]" />
              <h2 className="text-sm font-bold text-white">Global Broadcast & Maintenance Lock</h2>
            </div>

            <div className="flex items-center gap-4 text-xs">
              <label className="inline-flex items-center gap-2 cursor-pointer text-gray-300">
                <input
                  type="checkbox"
                  checked={broadcastActive}
                  onChange={(e) => setBroadcastActive(e.target.checked)}
                  className="accent-[#00FF85] w-4 h-4 rounded"
                />
                <span>Show Live Banner</span>
              </label>

              <label className="inline-flex items-center gap-2 cursor-pointer text-red-400">
                <input
                  type="checkbox"
                  checked={maintenanceMode}
                  onChange={(e) => setMaintenanceMode(e.target.checked)}
                  className="accent-red-500 w-4 h-4 rounded"
                />
                <span>Maintenance Lock</span>
              </label>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row gap-3">
            <input
              type="text"
              value={broadcastText}
              onChange={(e) => setBroadcastText(e.target.value)}
              placeholder="Write a live announcement strip for all active SUTRAA users..."
              className="flex-1 bg-[#0C1B17] border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white placeholder-gray-500 focus:outline-none focus:border-[#00FF85]"
            />
            <button
              type="submit"
              disabled={savingBroadcast}
              className="px-5 py-2.5 rounded-xl bg-[#00FF85] hover:bg-[#00e677] disabled:opacity-40 text-[#040B0A] text-xs font-bold transition shrink-0"
            >
              {savingBroadcast ? 'Publishing...' : 'Publish Live'}
            </button>
          </div>
        </form>

        {/* Primary Section Switcher */}
        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => setActiveSection('users')}
            className={`px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-2 transition ${
              activeSection === 'users'
                ? 'bg-[#00FF85] text-[#040B0A]'
                : 'bg-[#07110E] text-gray-400 hover:text-white border border-white/10'
            }`}
          >
            <Users size={15} />
            <span>Users Directory ({users.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveSection('push')}
            className={`px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-2 transition ${
              activeSection === 'push'
                ? 'bg-[#00FF85] text-[#040B0A]'
                : 'bg-[#07110E] text-gray-400 hover:text-white border border-white/10'
            }`}
          >
            <Terminal size={15} />
            <span>User Push Commands</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveSection('tickets')}
            className={`px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-2 transition ${
              activeSection === 'tickets'
                ? 'bg-[#00FF85] text-[#040B0A]'
                : 'bg-[#07110E] text-gray-400 hover:text-white border border-white/10'
            }`}
          >
            <LifeBuoy size={15} />
            <span>Support Tickets ({stats.openTickets})</span>
          </button>
        </div>

        {/* TAB 1: REAL-TIME USER PUSH COMMAND CONSOLE */}
        {activeSection === 'push' && (
          <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
            {/* Command Builder Form (3 cols) */}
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

              {/* Target Selector */}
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

              {/* Command Type Grid */}
              <div>
                <label className="block text-xs font-semibold text-gray-400 uppercase mb-1.5">
                  Command Action
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {(
                    [
                      { id: 'alert', label: 'Popup Modal', icon: <Bell size={14} /> },
                      { id: 'toast', label: 'Toast Banner', icon: <Megaphone size={14} /> },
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

              {/* Dynamic Inputs based on Command Type */}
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
                      placeholder="e.g., Security Update or Admin Message"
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
                      placeholder="Type the message that will pop up live on the user's screen..."
                      className="w-full bg-[#0C1B17] border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-[#00FF85] resize-none"
                    />
                  </div>
                </>
              )}

              {commandType === 'redirect' && (
                <div>
                  <label className="block text-xs font-semibold text-gray-400 uppercase mb-1.5">
                    Destination Dashboard Route
                  </label>
                  <select
                    value={commandMessage || '/dashboard'}
                    onChange={(e) => setCommandMessage(e.target.value)}
                    className="w-full bg-[#0C1B17] border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-[#00FF85]"
                  >
                    <option value="/dashboard">/dashboard (Chats)</option>
                    <option value="/dashboard/settings">/dashboard/settings (Profile & Settings)</option>
                    <option value="/dashboard/contacts">/dashboard/contacts (Contacts)</option>
                    <option value="/dashboard/overview">/dashboard/overview (Overview)</option>
                    <option value="/dashboard/support">/dashboard/support (Help & Support)</option>
                  </select>
                </div>
              )}

              {(commandType === 'reload' || commandType === 'force_logout') && (
                <div className="p-3.5 rounded-xl bg-[#0C1B17] border border-white/10 text-xs text-gray-300">
                  {commandType === 'reload'
                    ? 'Target user browser tab will immediately refresh to load latest updates.'
                    : 'Target user will be immediately signed out and redirected to /login.'}
                </div>
              )}

              <button
                type="submit"
                disabled={pushingCmd}
                className="w-full py-3 rounded-xl bg-[#00FF85] hover:bg-[#00e677] disabled:opacity-40 text-[#040B0A] text-sm font-bold inline-flex items-center justify-center gap-2 transition shadow-lg shadow-[#00FF85]/15"
              >
                <Send size={15} />
                <span>{pushingCmd ? 'Dispatching...' : 'Execute Push Command Now'}</span>
              </button>
            </form>

            {/* Recent Push Command Audit Log (2 cols) */}
            <div className="lg:col-span-2 rounded-2xl bg-[#07110E] border border-white/10 overflow-hidden flex flex-col">
              <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between">
                <h3 className="text-sm font-bold text-white">Live Command Feed</h3>
                {commandLogs.length > 0 && (
                  <button
                    type="button"
                    onClick={handleClearCommandLogs}
                    className="text-[11px] text-gray-400 hover:text-red-400 transition"
                  >
                    Clear
                  </button>
                )}
              </div>

              <div className="p-4 space-y-2.5 flex-1 overflow-y-auto max-h-[420px]">
                {commandLogs.length === 0 ? (
                  <p className="text-center text-xs text-gray-500 py-10">
                    No push commands dispatched yet.
                  </p>
                ) : (
                  commandLogs.map((log) => (
                    <div
                      key={log.id}
                      className="p-3 rounded-xl bg-[#0C1B17] border border-white/5 space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="px-2 py-0.5 rounded bg-[#00FF85]/15 text-[#00FF85] text-[10px] font-bold uppercase">
                          {log.type}
                        </span>
                        <span className="text-[10px] text-gray-500">
                          {log.createdAtMs
                            ? new Date(log.createdAtMs).toLocaleTimeString([], {
                                hour: '2-digit',
                                minute: '2-digit',
                                second: '2-digit',
                              })
                            : ''}
                        </span>
                      </div>
                      <p className="text-xs font-semibold text-white">To: {log.targetLabel}</p>
                      {log.message && (
                        <p className="text-[11px] text-gray-400 truncate">{log.message}</p>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: USER GOVERNANCE DIRECTORY */}
        {activeSection === 'users' && (
          <div className="rounded-2xl bg-[#07110E] border border-white/10 overflow-hidden">
            <div className="p-5 border-b border-white/10 flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="flex items-center gap-1.5 flex-wrap">
                {(['all', 'online', 'verified', 'suspended'] as const).map((tab) => (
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
                ))}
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
              {filteredUsers.length === 0 ? (
                <p className="text-center text-xs text-gray-500 py-10">No users matched filter.</p>
              ) : (
                filteredUsers.map((u) => {
                  const isSelf = u.uid === currentUser?.uid;
                  const isAdminAccount = u.isAdmin === true || u.role === 'admin';

                  return (
                    <div
                      key={u.uid}
                      className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-white/[0.02] transition"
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
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 flex-wrap shrink-0">
                        {!isSelf && (
                          <button
                            type="button"
                            onClick={() => handleQuickTargetPush(u)}
                            title="Send Push Command to User"
                            className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-[#0C1B17] hover:bg-[#00FF85]/15 border border-white/10 hover:border-[#00FF85]/40 text-[#00FF85] inline-flex items-center gap-1.5 transition"
                          >
                            <Terminal size={13} />
                            <span>Push</span>
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => handleToggleVerify(u)}
                          className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition inline-flex items-center gap-1.5 ${
                            u.isVerified
                              ? 'bg-[#00FF85]/15 border-[#00FF85]/30 text-[#00FF85]'
                              : 'bg-[#0C1B17] border-white/10 text-gray-300 hover:text-white'
                          }`}
                        >
                          <Award size={13} />
                          <span>{u.isVerified ? 'Verified' : 'Verify'}</span>
                        </button>

                        {!isSelf && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleToggleSuspend(u)}
                              className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition inline-flex items-center gap-1.5 ${
                                u.isSuspended
                                  ? 'bg-[#00FF85] border-[#00FF85] text-[#040B0A]'
                                  : 'bg-red-500/10 border-red-500/25 text-red-400 hover:bg-red-500/20'
                              }`}
                            >
                              <LogOut size={13} />
                              <span>{u.isSuspended ? 'Restore' : 'Suspend'}</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => handleDeleteUserRecord(u)}
                              title="Delete User Record"
                              className="p-2 rounded-xl bg-[#0C1B17] hover:bg-red-500/15 border border-white/10 text-gray-400 hover:text-red-400 transition"
                            >
                              <Trash2 size={14} />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}

        {/* TAB 3: LIVE SUPPORT TICKETS INBOX */}
        {activeSection === 'tickets' && (
          <div className="rounded-2xl bg-[#07110E] border border-white/10 overflow-hidden">
            <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between">
              <h2 className="text-sm font-bold text-white">User Support Requests</h2>
              <span className="text-xs text-gray-400">{tickets.length} total</span>
            </div>

            {tickets.length === 0 ? (
              <p className="text-center text-xs text-gray-500 py-12">
                No support tickets submitted yet.
              </p>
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
                        <span>{t.status === 'resolved' ? 'Reopen' : 'Mark Resolved'}</span>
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