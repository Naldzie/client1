// frontend/src/components/NotificationBell.jsx
// Bell + dropdown para sa admin. Nire-refresh bawat minuto habang bukas ang app.
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { Bell, CheckCheck } from 'lucide-react';
import notificationsApi from '../api/notificationsApi';
import { formatExamDate } from '../utils/formatDate';

const POLL_MS = 60 * 1000;

export default function NotificationBell() {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [data, setData] = useState({ unread: 0, notifications: [] });
  const [pos, setPos] = useState({ top: 0, left: 0 });
  const wrapRef = useRef(null);
  const panelRef = useRef(null);

  // Naka-portal ang panel sa <body> (para hindi maputol ng sidebar); ilagay sa ilalim ng bell
  const place = useCallback(() => {
    const rect = wrapRef.current?.getBoundingClientRect();
    if (!rect) return;
    const width = Math.min(340, window.innerWidth - 24);
    const left = Math.max(12, Math.min(rect.left, window.innerWidth - width - 12));
    setPos({ top: rect.bottom + 8, left });
  }, []);

  const load = useCallback(() => {
    notificationsApi.list().then(setData).catch(() => {});
  }, []);

  useEffect(() => {
    load();
    const id = setInterval(load, POLL_MS);
    return () => clearInterval(id);
  }, [load]);

  // Isara kapag nag-click sa labas o pinindot ang Escape
  useEffect(() => {
    if (!open) return undefined;
    place();
    const onDown = (e) => {
      if (wrapRef.current?.contains(e.target) || panelRef.current?.contains(e.target)) return;
      setOpen(false);
    };
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    window.addEventListener('resize', place);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', place);
    };
  }, [open, place]);

  const markAll = async () => {
    try {
      await notificationsApi.markRead();
      setData((d) => ({ unread: 0, notifications: d.notifications.map((n) => ({ ...n, read: true })) }));
    } catch { /* ignore */ }
  };

  const openItem = async (n) => {
    if (!n.read) {
      notificationsApi.markRead([n.id]).catch(() => {});
      setData((d) => ({
        unread: Math.max(0, d.unread - 1),
        notifications: d.notifications.map((x) => (x.id === n.id ? { ...x, read: true } : x)),
      }));
    }
    setOpen(false);
    if (n.link) navigate(n.link);
  };

  return (
    <div className="notif-wrap" ref={wrapRef}>
      <button
        type="button"
        className="notif-bell"
        onClick={() => { setOpen((v) => !v); if (!open) load(); }}
        aria-label={data.unread ? `Notifications (${data.unread} unread)` : 'Notifications'}
        aria-expanded={open}
        title="Notifications"
      >
        <Bell size={16} />
        {data.unread > 0 && <span className="notif-count">{data.unread > 99 ? '99+' : data.unread}</span>}
      </button>

      {open && createPortal(
        <div className="notif-panel" role="dialog" aria-label="Notifications" ref={panelRef} style={{ top: pos.top, left: pos.left }}>
          <div className="notif-panel-head">
            <strong>Notifications</strong>
            {data.unread > 0 && (
              <button type="button" className="notif-mark" onClick={markAll}>
                <CheckCheck size={13} /> Mark all read
              </button>
            )}
          </div>
          {data.notifications.length === 0 ? (
            <div className="notif-empty">No notifications yet. You&apos;ll be notified when instructors upload review modules.</div>
          ) : (
            <ul className="notif-list">
              {data.notifications.map((n) => (
                <li key={n.id}>
                  <button type="button" className={`notif-item ${n.read ? '' : 'unread'}`} onClick={() => openItem(n)}>
                    <span className="notif-title">{n.title}</span>
                    {n.message && <span className="notif-msg">{n.message}</span>}
                    <span className="notif-time">
                      {formatExamDate(n.created_at)} · {new Date(n.created_at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>,
        document.body,
      )}
    </div>
  );
}
