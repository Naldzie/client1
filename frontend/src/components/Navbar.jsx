// 📁 frontend/src/components/Navbar.jsx
import { useState, useEffect } from 'react';
import { Menu, X } from 'lucide-react';
import '../styles/Navbar.css';
import useAuthStore from '../auth/useAuthStore';
import prmsuSeal from '../assets/prmsu-seal.png';

const MOBILE_BREAKPOINT = 860; // dapat kapareho ng max-width sa Navbar.css

// Mga section ng landing page na may katugmang anchor.
// hash: '' = itaas ng page (About).
const NAV_LINKS = [
  { label: 'About',        hash: '' },
  { label: 'Mission',      hash: 'mission' },
  { label: 'Access Model', hash: 'mac' },
  { label: 'Platform',     hash: 'platform' },
];

// "Reading line" ng scroll-spy — 40% mula sa itaas ng viewport.
// Kapag lumampas ang top ng section sa linyang ito, siya na ang aktibo.
const SPY_LINE = 0.4;

export default function Navbar() {
  const setAuthModal = useAuthStore((state) => state.setAuthModal);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(''); // '' = About (itaas ng page)

  // Isara ang menu kapag lumaki ang screen (rotate / desktop)
  useEffect(() => {
    const onResize = () => { if (window.innerWidth > MOBILE_BREAKPOINT) setOpen(false); };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Scroll-spy: sinusundan ng highlight ang section na kasalukuyang binabasa.
  // Ipinasaan din nito ang link kapag walang nakikitang section (itaas = About).
  useEffect(() => {
    const ids = NAV_LINKS.map((l) => l.hash).filter(Boolean);

    const update = () => {
      const line = window.scrollY + window.innerHeight * SPY_LINE;
      let current = '';
      for (const id of ids) {
        const el = document.getElementById(id);
        if (!el) continue;
        const top = el.getBoundingClientRect().top + window.scrollY;
        if (top <= line) current = id; // pinakahuling section na nalampasan
      }
      setActive(current);
    };

    update();
    window.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    return () => {
      window.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  }, []);

  const close = () => setOpen(false);

  const openAuth = (view) => {
    close();
    setAuthModal(true, view);
  };

  // Agad na i-highlight, tapos i-scroll nang may tama ang offset ng sticky navbar
  // (sinusunod ng scrollIntoView ang scroll-margin-top sa CSS).
  const goTo = (e, hash) => {
    e.preventDefault();
    setActive(hash);
    close();

    if (!hash) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    const el = document.getElementById(hash);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <nav className="navbar">
      <a href="#" className="nav-brand" onClick={(e) => goTo(e, '')}>
        <div className="nav-seal">
          <img
            src={prmsuSeal}
            alt="President Ramon Magsaysay State University seal"
          />
        </div>
        <div className="nav-wordmark">
          <span>EduAssess</span>
          <span>PRMSU · College of Teacher Education · College of Industrial Technology</span>
        </div>
      </a>

      {/* Hamburger — lalabas lang sa mobile */}
      <button
        type="button"
        className="nav-toggle"
        onClick={() => setOpen((o) => !o)}
        aria-label={open ? 'Close menu' : 'Open menu'}
        aria-expanded={open}
        aria-controls="nav-menu"
      >
        {open ? <X size={20} /> : <Menu size={20} />}
      </button>

      <ul id="nav-menu" className={`nav-links ${open ? 'open' : ''}`}>
        {NAV_LINKS.map(({ label, hash }) => (
          <li key={label}>
            <a
              href={hash ? `#${hash}` : '#'}
              className={active === hash ? 'active' : ''}
              aria-current={active === hash ? 'true' : undefined}
              onClick={(e) => goTo(e, hash)}
            >
              {label}
            </a>
          </li>
        ))}

        <li>
          <button onClick={() => openAuth('login')} className="nav-cta login-btn">
            Login
          </button>
        </li>

        <li>
          <button onClick={() => openAuth('register')} className="nav-cta register-btn">
            Register
          </button>
        </li>
      </ul>
    </nav>
  );
}
