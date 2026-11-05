import { useState, useEffect } from 'react';
import { Outlet, NavLink, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard, BookOpen, ClipboardList,
  Users, Megaphone, LogOut, FolderOpen, UserCircle, Menu, X
} from 'lucide-react';
import useAuthStore from '../../auth/useAuthStore';
import authApi from '../../api/authApi';
import UserAvatar from '../../components/UserAvatar';
import BrandLogo from '../../components/BrandLogo';
import ThemeToggle from '../../components/ThemeToggle';
import useMobileDrawer from '../../hooks/useMobileDrawer';
import './instructor.css';
import '../../styles/dept-theme.css'; 


const NAV_ITEMS = [
  { to: '/instructor',               label: 'Dashboard',       icon: LayoutDashboard, end: true, permKey: 'viewDashboard' },
  { to: '/instructor/questions',     label: 'Question Bank',   icon: BookOpen,        permKey: 'configureExams' },
  { to: '/instructor/exams',         label: 'Exam Builder',    icon: ClipboardList,   permKey: 'configureExams' },
  { to: '/instructor/modules',       label: 'Review Modules',  icon: FolderOpen,      permKey: 'viewReviewModules' },
  { to: '/instructor/monitor',       label: 'Student Monitor', icon: Users,           permKey: 'viewReports' },
  { to: '/instructor/announcements', label: 'Announcements',   icon: Megaphone,       permKey: null },
  { to: '/instructor/profile',       label: 'My Profile',      icon: UserCircle,      permKey: null },
];

export default function InstructorLayout() {
  const { user, logout } = useAuthStore();
  const navigate = useNavigate();
  const [perms, setPerms] = useState(null); // null = loading pa
  const [menuOpen, setMenuOpen] = useMobileDrawer();
  const dept = user?.department === 'CIT' ? 'CIT' : 'CTE';

  useEffect(() => {
    async function loadPerms() {
      try {
        const data = await authApi.getMyPermissions();
        setPerms(data || {});
      } catch (err) {
        console.error('Failed to load permissions:', err);
        setPerms({});
      }
    }
    loadPerms();
  }, []);

  const handleLogout = async () => {
    try { await authApi.logout(); } catch { /* still logout client-side */ }
    finally { logout(); navigate('/', { replace: true }); }
  };

  const visibleNavItems = NAV_ITEMS.filter(({ permKey }) => {
    if (!permKey) return true;
    if (perms === null) return true;
    return perms[permKey] !== false;
  });

  return (
    <div className="inst-shell dept-shell" data-dept={dept}>
      {/* Hamburger — lalabas lang sa mobile/tablet */}
      <button
        type="button"
        className="shell-menu-btn"
        onClick={() => setMenuOpen(true)}
        aria-label="Open menu"
        aria-expanded={menuOpen}
      >
        <Menu size={20} />
      </button>
      <div className={`shell-backdrop ${menuOpen ? 'show' : ''}`} onClick={() => setMenuOpen(false)} aria-hidden="true" />

      <aside className={`inst-sidebar ${menuOpen ? 'open' : ''}`}>
        <div className="inst-brand">
          <BrandLogo className="inst-brand-icon" />
          <div className="inst-brand-text">
            <span>EduAssess</span>
            <span>{dept} Instructor Panel</span>
          </div>
          <ThemeToggle />
          <button type="button" className="shell-sidebar-close" onClick={() => setMenuOpen(false)} aria-label="Close menu">
            <X size={18} />
          </button>
        </div>

        <div className="inst-sidebar-section">
          <div className="inst-sidebar-label">Main Menu</div>
          <ul className="inst-nav">
            {visibleNavItems.map(({ to, label, icon: Icon, end }) => (
              <li key={to}>
                <NavLink
                  to={to}
                  end={end}
                  className={({ isActive }) => `inst-nav-item ${isActive ? 'active' : ''}`}
                >
                  <Icon size={16} />
                  {label}
                </NavLink>
              </li>
            ))}
          </ul>
        </div>

        <div className="inst-sidebar-footer">
          <div className="inst-sidebar-user">
            <UserAvatar user={user} className="inst-avatar" fallback="IN" />
            <button type="button" className="inst-user-info" onClick={() => navigate('/instructor/profile')} title="My profile">
              <span className="inst-user-name">{user?.name || 'Instructor'}</span>
              <span className="inst-user-role">{user?.role || 'instructor'}</span>
            </button>
            <button type="button" className="inst-logout-btn" onClick={handleLogout} title="Logout" aria-label="Logout">
              <LogOut size={15} />
            </button>
          </div>
        </div>
      </aside>

      <main className="inst-main">
        <Outlet />
      </main>

    </div>
  );
}
