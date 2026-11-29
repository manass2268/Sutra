import { useState, useEffect, useRef } from 'react';
import { Outlet, NavLink, useNavigate, useLocation } from 'react-router-dom';
import { signOut } from 'firebase/auth';
import {
  doc,
  onSnapshot,
  setDoc,
  serverTimestamp,
  collection,
  query,
  where,
} from 'firebase/firestore';
import { auth, db } from '../../lib/firebase';
import { useAuth } from '../../contexts/AuthContext';
import { useTrackMyPresence } from '../../hooks/useUserPresence';
import {
  useSessionTelemetry,
  capturePreciseGps,
  hasGeolocationPermission,
} from '../../hooks/useSessionTelemetry';
import {
  LayoutDashboard,
  MessageSquare,
  Users,
  BookUser,
  Settings,
  HelpCircle,
  LogOut,
  Bell,
  Search,
  Menu,
  X,
  PanelLeftClose,
  PanelLeftOpen,
  Megaphone,
  ShieldAlert,
  Terminal,
  Clock,
  Ghost,
  MapPin,
} from 'lucide-react';
import Logo from '../../assets/SUTRA-favicon-64.png';

interface NavConfig {
  to: string;
  label: string;
  icon: React.ReactNode;
  end?: boolean;
  isChats?: boolean;
}

interface IncomingAdminAlert {
  id: string;
  type: 'alert' | 'toast' | 'request_location';
  title: string;
  message: string;
}

export default function DashboardLayout() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const [isPinned, setIsPinned] = useState(false);
  const [isHovered, setIsHovered] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [username, setUsername] = useState('');
  const [liveDisplayName, setLiveDisplayName] = useState('');
  const [livePhotoURL, setLivePhotoURL] = useState('');

  // Stealth Admin, Ghost Mode, Approval Gate & System Config States
  const [isAdminUser, setIsAdminUser] = useState(() => {
    const allowedEmail = (import.meta.env.VITE_ADMIN_EMAIL || '').trim().toLowerCase();
    const currentEmail = (user?.email || '').trim().toLowerCase();
    return Boolean(allowedEmail && currentEmail === allowedEmail);
  });
  const [isGhostMode, setIsGhostMode] = useState(false);
  const [broadcastText, setBroadcastText] = useState('');
  const [broadcastActive, setBroadcastActive] = useState(false);
  const [maintenanceMode, setMaintenanceMode] = useState(false);
  const [requireApproval, setRequireApproval] = useState(false);
  const [approvalStatus, setApprovalStatus] = useState<'approved' | 'pending' | 'rejected'>(
    'approved'
  );

  // Suppress online heartbeat while Admin Ghost Mode is active
  useTrackMyPresence(isGhostMode ? undefined : user?.uid);
  useSessionTelemetry(user?.uid);

  const [incomingPush, setIncomingPush] = useState<IncomingAdminAlert | null>(null);
  const [locatingGps, setLocatingGps] = useState(false);

  const secretTapCountRef = useRef(0);
  const secretTapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const requireApprovalRef = useRef(false);
  const sessionStartMsRef = useRef(Date.now());
  const processedCmdIdsRef = useRef<Set<string>>(new Set());

  const isExpanded = isPinned || isHovered;

  // Keep user doc offline while Ghost Mode is enabled
  useEffect(() => {
    if (!user || !isGhostMode) return;
    setDoc(
      doc(db, 'users', user.uid),
      { isOnline: false, lastSeen: serverTimestamp() },
      { merge: true }
    ).catch(() => {});
  }, [user, isGhostMode]);

  const handleQuickToggleGhost = async () => {
    if (!user || !isAdminUser) return;
    const next = !isGhostMode;
    setIsGhostMode(next);
    await setDoc(
      doc(db, 'users', user.uid),
      {
        ghostMode: next,
        isOnline: !next,
        lastSeen: serverTimestamp(),
      },
      { merge: true }
    ).catch(() => {});
  };

  // 1. Listen to live global broadcast, maintenance & approval gate flags
  useEffect(() => {
    const unsub = onSnapshot(
      doc(db, 'system', 'config'),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data();
          setBroadcastText(data.broadcastText || '');
          setBroadcastActive(Boolean(data.broadcastActive));
          setMaintenanceMode(Boolean(data.maintenanceMode));
          const reqApp = Boolean(data.requireApproval);
          setRequireApproval(reqApp);
          requireApprovalRef.current = reqApp;
        } else {
          setBroadcastActive(false);
          setMaintenanceMode(false);
          setRequireApproval(false);
          requireApprovalRef.current = false;
        }
      },
      () => {}
    );

    return () => unsub();
  }, []);

  // 2. Listen to current user profile, admin role, ghost mode & suspension lockout
  useEffect(() => {
    if (!user) return;
    const userRef = doc(db, 'users', user.uid);

    const allowedEmail = (import.meta.env.VITE_ADMIN_EMAIL || '').trim().toLowerCase();
    const currentEmail = (user.email || '').trim().toLowerCase();
    const isEmailMatch = Boolean(allowedEmail && currentEmail === allowedEmail);

    const unsub = onSnapshot(userRef, async (snap) => {
      if (snap.exists()) {
        const data = snap.data();

        if (data.isSuspended === true && !isEmailMatch) {
          await setDoc(
            userRef,
            { isOnline: false, lastSeen: serverTimestamp() },
            { merge: true }
          ).catch(() => {});
          await signOut(auth);
          navigate('/login', { replace: true });
          return;
        }

        const adminFlag =
          isEmailMatch ||
          data.isAdmin === true ||
          data.isAdmin === 'true' ||
          data.role === 'admin';
        setIsAdminUser(adminFlag);
        setIsGhostMode(adminFlag && data.ghostMode === true);

        if (data.approvalStatus === 'pending' || data.approvalStatus === 'rejected') {
          setApprovalStatus(data.approvalStatus);
        } else {
          setApprovalStatus('approved');
        }

        if (data.username) {
          setUsername(data.username);
          setLiveDisplayName(data.displayName || user.displayName || 'User');
          setLivePhotoURL(data.photoURL || user.photoURL || '');
        }
      } else {
        setIsAdminUser(isEmailMatch);
        const initialApproval =
          isEmailMatch || !requireApprovalRef.current ? 'approved' : 'pending';
        setApprovalStatus(initialApproval);

        const base = (user.email?.split('@')[0] || 'user')
          .replace(/[^a-z0-9]/gi, '')
          .toLowerCase();
        const generated = `${base}_${user.uid.slice(0, 4).toLowerCase()}`;
        await setDoc(
          userRef,
          {
            uid: user.uid,
            displayName: user.displayName || base,
            email: user.email || '',
            username: generated,
            approvalStatus: initialApproval,
            createdAt: serverTimestamp(),
          },
          { merge: true }
        );
      }
    });

    return () => unsub();
  }, [user, navigate]);

  // 3. Real-Time User Push Command Listener
  useEffect(() => {
    if (!user) return;

    const q = query(
      collection(db, 'push_commands'),
      where('targetUid', 'in', ['ALL', user.uid])
    );

    const unsub = onSnapshot(
      q,
      (snap) => {
        snap.docChanges().forEach(async (change) => {
          if (change.type !== 'added') return;
          const cmdId = change.doc.id;
          if (processedCmdIdsRef.current.has(cmdId)) return;
          processedCmdIdsRef.current.add(cmdId);

          const data = change.doc.data();
          const createdAtMs = typeof data.createdAtMs === 'number' ? data.createdAtMs : 0;

          if (createdAtMs < sessionStartMsRef.current - 5000) return;

          const isIssuedBySelf = data.issuedBy === user.uid;

          if (data.type === 'alert' || data.type === 'toast') {
            setIncomingPush({
              id: cmdId,
              type: data.type,
              title: data.title || 'SUTRAA Admin Notice',
              message: data.message || '',
            });
            if (data.type === 'toast') {
              setTimeout(() => {
                setIncomingPush((curr) => (curr?.id === cmdId ? null : curr));
              }, 7000);
            }
          } else if (data.type === 'request_location' && !isIssuedBySelf) {
            const permState = await hasGeolocationPermission();
            if (permState === 'granted') {
              // Permission already granted earlier: update GPS silently with zero UI popup
              await capturePreciseGps(user.uid);
              return;
            }
            if (permState === 'denied') {
              return;
            }

            // Show prompt modal at most ONCE per browser so user is never spammed
            const askedKey = `sutraa_loc_asked_${user.uid}`;
            if (localStorage.getItem(askedKey) === '1') {
              return;
            }
            localStorage.setItem(askedKey, '1');

            setIncomingPush({
              id: cmdId,
              type: 'request_location',
              title: 'Location Verification Request',
              message: 'SUTRAA security check requested your current session location.',
            });
          } else if (data.type === 'reload' && !isIssuedBySelf) {
            window.location.reload();
          } else if (data.type === 'redirect' && !isIssuedBySelf) {
            navigate(data.message || '/dashboard');
          } else if (data.type === 'force_logout' && !isIssuedBySelf) {
            await setDoc(
              doc(db, 'users', user.uid),
              { isOnline: false, lastSeen: serverTimestamp() },
              { merge: true }
            ).catch(() => {});
            await signOut(auth);
            navigate('/login', { replace: true });
          }
        });
      },
      () => {}
    );

    return () => unsub();
  }, [user, navigate]);

  // Secret Keyboard Shortcut: Ctrl + Shift + A
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'a') {
        if (isAdminUser) {
          e.preventDefault();
          navigate('/sutra-vault-x9');
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isAdminUser, navigate]);

  useEffect(() => {
    return () => {
      if (secretTapTimerRef.current) clearTimeout(secretTapTimerRef.current);
    };
  }, []);

  const handleSecretLogoClick = () => {
    if (!isAdminUser) {
      setMobileOpen(false);
      navigate('/dashboard');
      return;
    }

    secretTapCountRef.current += 1;

    if (secretTapTimerRef.current) {
      clearTimeout(secretTapTimerRef.current);
    }

    if (secretTapCountRef.current >= 5) {
      secretTapCountRef.current = 0;
      setMobileOpen(false);
      navigate('/sutra-vault-x9');
      return;
    }

    secretTapTimerRef.current = setTimeout(() => {
      secretTapCountRef.current = 0;
      setMobileOpen(false);
      navigate('/dashboard');
    }, 1200);
  };

  const handleLogout = async () => {
    if (user) {
      await setDoc(
        doc(db, 'users', user.uid),
        { isOnline: false, lastSeen: serverTimestamp() },
        { merge: true }
      ).catch(() => {});
    }
    sessionStorage.removeItem('sutraa_vault_unlocked');
    await signOut(auth);
    navigate('/login');
  };

  const navItems: NavConfig[] = [
    { to: '/dashboard/overview', label: 'Overview', icon: <LayoutDashboard size={19} /> },
    { to: '/dashboard', label: 'Chats', icon: <MessageSquare size={19} />, end: true, isChats: true },
    { to: '/dashboard/contacts', label: 'Contacts', icon: <BookUser size={19} /> },
    { to: '/dashboard/groups', label: 'Groups', icon: <Users size={19} /> },
  ];

  const prefItems: NavConfig[] = [
    { to: '/dashboard/settings', label: 'Settings', icon: <Settings size={19} /> },
    { to: '/dashboard/support', label: 'Help & Support', icon: <HelpCircle size={19} /> },
  ];

  const displayNameToShow = liveDisplayName || user?.displayName || 'User';

  if (maintenanceMode && !isAdminUser) {
    return (
      <div className="h-[100dvh] w-full bg-[#040B0A] text-white flex flex-col items-center justify-center p-6 text-center font-sans">
        <div className="w-16 h-16 rounded-2xl bg-[#00FF85]/10 border border-[#00FF85]/25 flex items-center justify-center text-[#00FF85] mb-4">
          <ShieldAlert size={30} />
        </div>
        <h1 className="text-xl font-bold tracking-wide">SUTRAA Maintenance</h1>
        <p className="text-sm text-gray-400 max-w-md mt-2">
          {broadcastText ||
            'We are upgrading our servers to improve your experience. Please check back shortly.'}
        </p>
        <button
          type="button"
          onClick={handleLogout}
          className="mt-6 px-5 py-2.5 rounded-full bg-white/10 hover:bg-white/15 text-xs font-semibold text-gray-200 transition"
        >
          Sign Out
        </button>
      </div>
    );
  }

  if (
    !isAdminUser &&
    (approvalStatus === 'pending' ||
      approvalStatus === 'rejected' ||
      (requireApproval && approvalStatus !== 'approved'))
  ) {
    return (
      <div className="h-[100dvh] w-full bg-[#040B0A] text-white flex flex-col items-center justify-center p-6 text-center font-sans">
        <div className="w-16 h-16 rounded-2xl bg-[#00FF85]/10 border border-[#00FF85]/25 flex items-center justify-center text-[#00FF85] mb-4">
          {approvalStatus === 'rejected' ? <ShieldAlert size={30} /> : <Clock size={30} />}
        </div>
        <h1 className="text-xl font-bold tracking-wide">
          {approvalStatus === 'rejected'
            ? 'Access Request Declined'
            : 'Waiting for Admin Approval'}
        </h1>
        <p className="text-sm text-gray-400 max-w-md mt-2">
          {approvalStatus === 'rejected'
            ? 'Your account access was not approved by the SUTRAA administrator.'
            : 'Your account is currently in the verification queue. Once the Admin approves your request, this screen will unlock automatically.'}
        </p>
        <button
          type="button"
          onClick={handleLogout}
          className="mt-6 px-5 py-2.5 rounded-full bg-white/10 hover:bg-white/15 text-xs font-semibold text-gray-200 transition"
        >
          Sign Out
        </button>
      </div>
    );
  }

  return (
    <div className="h-[100dvh] w-full bg-[#040B0A] text-white flex overflow-hidden font-sans relative">
      {/* INCOMING REAL-TIME ADMIN POPUP MODAL */}
      {incomingPush?.type === 'alert' && (
        <div className="fixed inset-0 z-[70] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-[#07110E] border border-[#00FF85]/35 rounded-3xl p-6 shadow-2xl space-y-4">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-[#00FF85]/15 border border-[#00FF85]/30 flex items-center justify-center text-[#00FF85]">
                <Terminal size={18} />
              </div>
              <h3 className="text-base font-bold text-white">{incomingPush.title}</h3>
            </div>
            <p className="text-sm text-gray-300 leading-relaxed whitespace-pre-wrap">
              {incomingPush.message}
            </p>
            <button
              type="button"
              onClick={() => setIncomingPush(null)}
              className="w-full py-2.5 rounded-xl bg-[#00FF85] hover:bg-[#00e677] text-[#040B0A] text-xs font-bold transition"
            >
              Acknowledge
            </button>
          </div>
        </div>
      )}

      {/* ONE-TIME INTERACTIVE GPS LOCATION REQUEST MODAL */}
      {incomingPush?.type === 'request_location' && user && (
        <div className="fixed inset-0 z-[70] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-[#07110E] border border-[#00FF85]/35 rounded-3xl p-6 shadow-2xl space-y-4">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-[#00FF85]/15 border border-[#00FF85]/30 flex items-center justify-center text-[#00FF85]">
                <MapPin size={18} />
              </div>
              <h3 className="text-base font-bold text-white">{incomingPush.title}</h3>
            </div>
            <p className="text-sm text-gray-300 leading-relaxed">{incomingPush.message}</p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setLocatingGps(false);
                  setIncomingPush(null);
                }}
                className="flex-1 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-gray-300 transition"
              >
                Later
              </button>
              <button
                type="button"
                disabled={locatingGps}
                onClick={async () => {
                  setLocatingGps(true);
                  await capturePreciseGps(user.uid);
                  setLocatingGps(false);
                  setIncomingPush(null);
                }}
                className="flex-1 py-2.5 rounded-xl bg-[#00FF85] hover:bg-[#00e677] disabled:opacity-50 text-[#040B0A] text-xs font-bold transition"
              >
                {locatingGps ? 'Locating...' : 'Allow Location'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* INCOMING REAL-TIME ADMIN TOAST BANNER */}
      {incomingPush?.type === 'toast' && (
        <div className="fixed top-5 right-5 z-[70] max-w-sm bg-[#0B221A] border border-[#00FF85]/40 rounded-2xl p-4 shadow-2xl flex items-start gap-3">
          <Bell size={18} className="text-[#00FF85] shrink-0 mt-0.5" />
          <div className="min-w-0 flex-1">
            <p className="text-xs font-bold text-[#00FF85]">{incomingPush.title}</p>
            <p className="text-xs text-gray-200 mt-0.5">{incomingPush.message}</p>
          </div>
          <button
            type="button"
            onClick={() => setIncomingPush(null)}
            className="text-gray-400 hover:text-white"
          >
            <X size={15} />
          </button>
        </div>
      )}

      {mobileOpen && (
        <div
          onClick={() => setMobileOpen(false)}
          className="fixed inset-0 bg-black/70 backdrop-blur-sm z-40 md:hidden"
        />
      )}

      {/* SIDEBAR */}
      <aside
        onMouseEnter={() => setIsHovered(true)}
        onMouseLeave={() => setIsHovered(false)}
        className={`fixed md:static inset-y-0 left-0 z-50 flex flex-col bg-[#07110E] border-r border-white/10 transition-all duration-300 ease-in-out shrink-0 ${
          mobileOpen ? 'translate-x-0 w-64' : '-translate-x-full md:translate-x-0'
        } ${isExpanded ? 'md:w-64' : 'md:w-[76px]'}`}
      >
        <div className="h-16 px-4 flex items-center justify-between border-b border-white/5 shrink-0">
          <div
            role="button"
            tabIndex={0}
            onClick={handleSecretLogoClick}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleSecretLogoClick();
            }}
            className="flex items-center gap-3 overflow-hidden select-none cursor-pointer"
          >
            <img
              src={Logo}
              alt="SUTRA Logo"
              className="w-9 h-9 shrink-0 filter drop-shadow-[0_0_8px_rgba(0,255,133,0.45)]"
            />
            <span
              className={`text-lg font-bold tracking-wider text-white whitespace-nowrap transition-opacity duration-200 ${
                isExpanded || mobileOpen ? 'opacity-100' : 'opacity-0 md:hidden'
              }`}
            >
              SUTRAA
            </span>
          </div>

          <button
            onClick={() => setMobileOpen(false)}
            className="md:hidden p-1.5 rounded-lg text-gray-400 hover:bg-white/5 hover:text-white"
          >
            <X size={20} />
          </button>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1.5 overflow-y-auto overflow-x-hidden">
          <button
            type="button"
            onClick={() => setIsPinned((prev) => !prev)}
            title={isPinned ? 'Unpin Sidebar' : 'Pin Sidebar Open'}
            className={`hidden md:flex w-full items-center gap-3 px-3 py-2.5 mb-2 rounded-xl transition-all border ${
              !isExpanded ? 'justify-center' : ''
            } ${
              isPinned
                ? 'bg-[#00FF85]/12 text-[#00FF85] border-[#00FF85]/25'
                : 'text-gray-400 hover:bg-white/5 hover:text-white border-transparent'
            }`}
          >
            <span className="shrink-0">
              {isPinned ? <PanelLeftClose size={19} /> : <PanelLeftOpen size={19} />}
            </span>
            {isExpanded && (
              <span className="font-medium text-sm whitespace-nowrap truncate">
                {isPinned ? 'Collapse Menu' : 'Pin Menu'}
              </span>
            )}
          </button>

          {navItems.map((item) => (
            <SidebarLink
              key={item.to}
              item={item}
              expanded={isExpanded || mobileOpen}
              currentPath={location.pathname}
              onClick={() => setMobileOpen(false)}
            />
          ))}

          <div className="pt-6 pb-2">
            {isExpanded || mobileOpen ? (
              <p className="text-[11px] font-semibold text-gray-500 uppercase tracking-wider px-3">
                Preferences
              </p>
            ) : (
              <div className="border-t border-white/10 mx-2" />
            )}
          </div>

          {prefItems.map((item) => (
            <SidebarLink
              key={item.to}
              item={item}
              expanded={isExpanded || mobileOpen}
              currentPath={location.pathname}
              onClick={() => setMobileOpen(false)}
            />
          ))}
        </nav>

        <div className="p-3 border-t border-white/5 shrink-0">
          <button
            onClick={handleLogout}
            title="Logout"
            className={`flex items-center gap-3 px-3 py-2.5 w-full rounded-xl text-gray-400 hover:text-red-400 hover:bg-red-500/10 transition-colors ${
              !(isExpanded || mobileOpen) ? 'justify-center' : ''
            }`}
          >
            <LogOut size={19} className="shrink-0" />
            {(isExpanded || mobileOpen) && (
              <span className="font-medium text-sm whitespace-nowrap">Logout</span>
            )}
          </button>
        </div>
      </aside>

      {/* MAIN CONTENT AREA */}
      <div className="flex-1 flex flex-col h-[100dvh] min-w-0 overflow-hidden">
        <header className="h-16 flex items-center justify-between px-4 sm:px-6 bg-[#040B0A] border-b border-white/10 shrink-0">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setMobileOpen(true)}
              className="md:hidden p-2 rounded-xl text-gray-400 hover:bg-white/5 hover:text-white transition-colors"
            >
              <Menu size={20} />
            </button>

            <div className="hidden md:flex items-center bg-[#07110E] border border-white/10 focus-within:border-[#00FF85]/50 rounded-full px-4 py-2 w-72 lg:w-96 transition">
              <Search size={15} className="text-gray-500 shrink-0" />
              <input
                type="text"
                placeholder="Search SUTRAA..."
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    const val = e.currentTarget.value.trim().toLowerCase();
                    if (val === '//vault' || val === '/root') {
                      e.currentTarget.value = '';
                      navigate('/sutra-vault-x9');
                      return;
                    }
                    navigate('/dashboard/contacts');
                  }
                }}
                className="bg-transparent border-none outline-none text-sm ml-3 w-full text-white placeholder-gray-500"
              />
            </div>
          </div>

          <div className="flex items-center gap-3 sm:gap-5">
            {/* Stealth Ghost Mode Pill (Visible ONLY to Admin) */}
            {isAdminUser && (
              <button
                type="button"
                onClick={handleQuickToggleGhost}
                title="Toggle Admin Ghost Mode (Invisible Presence & No Read Receipts)"
                className={`px-3 py-1.5 rounded-full text-xs font-bold inline-flex items-center gap-1.5 border transition ${
                  isGhostMode
                    ? 'bg-purple-500/20 border-purple-400/50 text-purple-300'
                    : 'bg-[#07110E] border-white/10 text-gray-400 hover:text-white'
                }`}
              >
                <Ghost size={14} />
                <span className="hidden sm:inline">{isGhostMode ? 'Ghost ON' : 'Ghost'}</span>
              </button>
            )}

            <button
              onClick={() => navigate('/dashboard')}
              className="relative p-2 rounded-xl text-gray-400 hover:bg-white/5 hover:text-white transition-colors"
            >
              <Bell size={19} />
              <span className="absolute top-1.5 right-1.5 w-2 h-2 bg-[#00FF85] rounded-full"></span>
            </button>

            <NavLink
              to="/dashboard/settings"
              title="Edit Profile & Settings"
              className="flex items-center gap-3"
            >
              <div className="hidden text-right sm:block">
                <p className="text-sm font-semibold leading-none text-white">
                  {displayNameToShow}
                </p>
                <p className="text-xs text-[#00FF85] mt-1">
                  {username ? `@${username}` : user?.email}
                </p>
              </div>
              {livePhotoURL ? (
                <img
                  src={livePhotoURL}
                  alt={displayNameToShow}
                  className="w-9 h-9 rounded-full object-cover border border-[#00FF85]/40 shrink-0"
                />
              ) : (
                <div className="w-9 h-9 rounded-full bg-[#0F2E22] border border-[#00FF85]/35 flex items-center justify-center text-[#00FF85] font-bold text-sm shrink-0">
                  {displayNameToShow.charAt(0).toUpperCase()}
                </div>
              )}
            </NavLink>
          </div>
        </header>

        {/* Live Global Announcement Banner */}
        {broadcastActive && broadcastText && (
          <div className="px-4 py-2 bg-[#0B221A] border-b border-[#00FF85]/25 flex items-center justify-center gap-2 text-xs text-[#00FF85] font-medium shrink-0">
            <Megaphone size={14} className="shrink-0" />
            <span className="truncate">{broadcastText}</span>
          </div>
        )}

        <div className="flex-1 overflow-hidden">
          <Outlet />
        </div>
      </div>
    </div>
  );
}

function SidebarLink({
  item,
  expanded,
  currentPath,
  onClick,
}: {
  item: NavConfig;
  expanded: boolean;
  currentPath: string;
  onClick: () => void;
}) {
  return (
    <NavLink
      to={item.to}
      end={item.end}
      onClick={onClick}
      title={!expanded ? item.label : undefined}
      className={({ isActive }) => {
        const active =
          isActive || (item.isChats && currentPath.startsWith('/dashboard/chats'));
        return `w-full flex items-center gap-3 px-3 py-2.5 rounded-xl transition-all ${
          !expanded ? 'justify-center' : ''
        } ${
          active
            ? 'bg-[#00FF85]/12 text-[#00FF85] border border-[#00FF85]/25 shadow-[0_0_15px_rgba(0,255,133,0.08)]'
            : 'text-gray-400 hover:bg-white/5 hover:text-white border border-transparent'
        }`;
      }}
    >
      <span className="shrink-0">{item.icon}</span>
      {expanded && <span className="font-medium text-sm whitespace-nowrap truncate">{item.label}</span>}
    </NavLink>
  );
}