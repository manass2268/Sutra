import { Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';

export default function AdminRoute() {
  const { user, loading } = useAuth() as { user: any; loading?: boolean };
  const navigate = useNavigate();

  if (loading) {
    return (
      <div className="h-[100dvh] w-full bg-[#040B0A] flex items-center justify-center">
        <div className="w-7 h-7 border-2 border-[#00FF85] border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  const allowedEmail = (import.meta.env.VITE_ADMIN_EMAIL || '').trim().toLowerCase();
  const currentEmail = (user?.email || '').trim().toLowerCase();

  // Agar user logged-in nahi hai ya allowed admin email match nahi karta, toh Fake 404 dikhao
  if (!user || (allowedEmail && currentEmail !== allowedEmail)) {
    return (
      <div className="h-[100dvh] w-full bg-[#040B0A] text-white flex flex-col items-center justify-center p-6 text-center font-sans">
        <h1 className="text-6xl font-extrabold text-white/15 tracking-widest">404</h1>
        <p className="text-base font-semibold text-gray-300 mt-2">Page Not Found</p>
        <p className="text-xs text-gray-500 max-w-xs mt-1">
          The page you are looking for does not exist or has been moved.
        </p>
        <button
          type="button"
          onClick={() => navigate('/dashboard', { replace: true })}
          className="mt-6 px-5 py-2 rounded-full bg-white/10 hover:bg-white/15 text-xs font-semibold text-gray-200 transition"
        >
          Back to Home
        </button>
      </div>
    );
  }

  return <Outlet />;
}