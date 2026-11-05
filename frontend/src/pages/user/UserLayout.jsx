// 📁 frontend/src/pages/user/UserLayout.jsx
import { useState, useEffect } from 'react';
import { Outlet, NavLink, useNavigate, useLocation } from 'react-router-dom';
import {
  LayoutDashboard, BookOpen, ClipboardList,
  BarChart2, Megaphone, LogOut, Menu, X, UserCircle
} from 'lucide-react';
import useAuthStore from '../../auth/useAuthStore';
import authApi from '../../api/authApi';
import axiosInstance from '../../api/axiosInstance';
import usePermissions from '../../hooks/usePermissions';
import useMobileDrawer from '../../hooks/useMobileDrawer';
import UserAvatar from '../../components/UserAvatar';
import BrandLogo from '../../components/BrandLogo';
import ThemeToggle from '../../components/ThemeToggle';
import './user.css';
import '../../styles/dept-theme.css';
import './user-responsive.css'; // dapat PINAKAHULI para ma-override ang desktop styles
import './user-ui.css'; // student polish (dashboard, exam, selection)

// permKey = permission sa Access Control na nagpapakita/nagtatago ng item.
// null = walang toggle na naka-tie dito.
const NAV_ITEMS = [
  { to: '/dashboard',               label: 'Dashboard',      icon: LayoutDashboard, end: true, permKey: 'viewDashboard' },
  { to: '/dashboard/review',        label: 'Review Modules', icon: BookOpen,        permKey: 'viewReviewModules' },
  { to: '/dashboard/selection',     label: 'Take Exam',      icon: ClipboardList,   permKey: 'takeExams' },
  { to: '/dashboard/scores',        label: 'My Scores',      icon: BarChart2,       permKey: null },
  { to: '/dashboard/announcements', label: 'Announcements',  icon: Megaphone,       permKey: null, announcements: true },
  { to: '/dashboard/profile',       label: 'My Profile',     icon: UserCircle,      permKey: null },
];

export default function UserLayout() {
  const { user, logout } = useAuthStore();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { perms } = usePermissions(); // null habang naglo-load o kung nag-fail
  const [announcementsEnabled, setAnnouncementsEnabled] = useState(true);
  const [menuOpen, setMenuOpen] = useMobileDrawer(); // nagsasara sa route change / Escape / resize
  const dept = user?.department === 'CIT' ? 'CIT' : 'CTE'; // walang department = CTE

  // Kunin kung naka-on pa ang Announcements (Settings ng super admin)
  useEffect(() => {
    axiosInstance.get('/auth/session-config')
      .then((r) => setAnnouncementsEnabled(r.data?.announcementsEnabled !== false))
      .catch(() => {});
  }, [pathname]);

  const handleLogout = async () => {
    try { await authApi.logout(); } catch { /* still logout client-side */ }
    finally { logout(); navigate('/', { replace: true }); }
  };

  // Itago ang mga naka-off sa Access Control. Habang naglo-load pa, ipakita muna lahat.
  const visibleNavItems = NAV_ITEMS.filter(({ permKey, announcements }) => {
    if (announcements) return announcementsEnabled;
    if (!permKey) return true;
    if (!perms) return true;
    return perms[permKey] !== false;
  });

  return (
    <div className="user-shell dept-shell" data-dept={dept}>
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

      {/* Madilim na backdrop sa likod ng drawer */}
      <div
        className={`user-sidebar-backdrop ${menuOpen ? 'show' : ''}`}
        onClick={() => setMenuOpen(false)}
        aria-hidden="true"
      />

      <aside className={`user-sidebar ${menuOpen ? 'open' : ''}`}>
        <div className="user-brand">
          <BrandLogo className="user-brand-icon" />
          <div className="user-brand-text">
            <span>EduAssess</span>
            <span>{dept} Student Portal</span>
          </div>
          <ThemeToggle />
          <button
            type="button"
            className="user-sidebar-close"
            onClick={() => setMenuOpen(false)}
            aria-label="Close menu"
          >
            <X size={18} />
          </button>
        </div>

        <div className="user-sidebar-section">
          <div className="user-sidebar-label">Navigation</div>
          <ul className="user-nav">
            {visibleNavItems.map(({ to, label, icon: Icon, end }) => (
              <li key={to}>
                <NavLink
                  to={to}
                  end={end}
                  onClick={() => setMenuOpen(false)}
                  className={({ isActive }) => `user-nav-item ${isActive ? 'active' : ''}`}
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
            <button
              type="button"
              className="user-info"
              onClick={() => { navigate('/dashboard/profile'); setMenuOpen(false); }}
              title="My profile"
            >
              <span className="user-name">{user?.name || 'Student'}</span>
              <span className="user-role-label">{dept} Student</span>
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