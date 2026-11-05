// 📁 frontend/src/hooks/useMobileDrawer.js
// Open/close state ng sidebar drawer sa mobile/tablet (lahat ng layout).
// - nagsasara kapag lumipat ng page, pinindot ang Escape, o lumaki ang screen
// - nila-lock ang scroll ng page habang bukas
import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';

export const DRAWER_BREAKPOINT = 900; // dapat kapareho ng max-width sa user-responsive.css / app-ui.css

export default function useMobileDrawer(breakpoint = DRAWER_BREAKPOINT) {
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();

  useEffect(() => { setOpen(false); }, [pathname]);

  useEffect(() => {
    document.body.style.overflow = open ? 'hidden' : '';
    return () => { document.body.style.overflow = ''; };
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    const onResize = () => { if (window.innerWidth > breakpoint) setOpen(false); };
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onResize);
    };
  }, [open, breakpoint]);

  return [open, setOpen];
}
