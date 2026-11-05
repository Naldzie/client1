import { Outlet, NavLink, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard, BookOpen, ClipboardList,
  BarChart2, LogOut, UserCircle, Menu, X
} from 'lucide-react';
import useAuthStore from '../../auth/useAuthStore';
import authApi from '../../api/authApi';
import UserAvatar from '../../components/UserAvatar';
import BrandLogo from '../../components/BrandLogo';
import ThemeToggle from '../../components/ThemeToggle';
import useMobileDrawer from '../../hooks/useMobileDrawer';
import './user.css';
import './cit.css'; // ← bago — mga override na naka-scope sa .cit-user-shell
import './user-responsive.css'; // mobile drawer (dapat pagkatapos ng user.css)
import './user-ui.css';

const NAV_ITEMS = [
  { to: '/dashboard',           label: 'Dashboard',       icon: LayoutDashboard, end: true },
  { to: '/dashboard/review',    label: 'Review Modules',  icon: BookOpen },
  { to: '/dashboard/selection', label: 'Take Exam',       icon: ClipboardList },
  { to: '/dashboard/scores',    label: 'My Scores',       icon: BarChart2 },
  { to: '/dashboard/profile',   label: 'My Profile',      icon: UserCircle },
];

export default function CitUserLayout() {
  const { user, logout } = useAuthStore();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useMobileDrawer();

  const handleLogout = async () => {
    try { await authApi.logout(); } catch { /* still logout client-side */ }
    finally { logout(); navigate('/', { replace: true }); }
  };

  return (
    <div className="user-shell cit-user-shell" data-department="CIT">
      {/* Hamburger — lalabas lang sa mobile/tablet */}
      <button
        type="button"
        className="user-menu-btn"
        onClick={() => setMenuOpen(true)}
        aria-label="Open menu"
        aria-expanded={menuOpen}
      >
        <Menu size={20} />
      </button>
      <div className={`user-sidebar-backdrop ${menuOpen ? 'show' : ''}`} onClick={() => setMenuOpen(false)} aria-hidden="true" />

      <aside className={`user-sidebar ${menuOpen ? 'open' : ''}`}>
        <div className="user-brand">
          <BrandLogo className="user-brand-icon" />
          <div className="user-brand-text">
            <span>EduAssess</span>
            <span>CIT Student Portal</span>
          </div>
          <ThemeToggle />
          <button type="button" className="user-sidebar-close" onClick={() => setMenuOpen(false)} aria-label="Close menu">
            <X size={18} />
          </button>
        </div>

        <div className="user-sidebar-section">
          <div className="user-sidebar-label">Navigation</div>
          <ul className="user-nav">
            {NAV_ITEMS.map(({ to, label, icon: Icon, end }) => (
              <li key={to}>
                <NavLink
                  to={to}
                  end={end}
                  className={({ isActive }) =>
                    `user-nav-item ${isActive ? 'active' : ''}`
                  }
                >
                  <Icon size={16} />
                  {label}
                </NavLink>
              </li>
            ))}
          </ul>
        </div>

        <div className="user-sidebar-footer">
          <div className="user-sidebar-user">
            <UserAvatar user={user} className="user-avatar" fallback="ST" />
            <button type="button" className="user-info" onClick={() => navigate('/dashboard/profile')} title="My profile">
              <span className="user-name">{user?.name || 'Student'}</span>
              <span className="user-role-label">CIT Student</span>
            </button>
            <button type="button" className="user-logout-btn" onClick={handleLogout} title="Logout" aria-label="Logout">
              <LogOut size={15} />
            </button>
          </div>
        </div>
      </aside>

      <main className="user-main">
        <Outlet />
      </main>
    </div>
  );
}