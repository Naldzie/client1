// frontend/src/components/UserAvatar.jsx
import { useEffect, useState } from 'react';

export const initialsOf = (name, fallback = '?') =>
  name
    ? name.trim().split(/\s+/).map((n) => n[0]).join('').toUpperCase().slice(0, 2)
    : fallback;

/**
 * Profile photo na may initials fallback (kapag walang photo o nag-fail mag-load).
 * `className` = existing avatar class ng layout (user-avatar / inst-avatar / sidebar-avatar).
 */
export default function UserAvatar({ user, src, className = '', fallback = '?', size, style }) {
  const url = src !== undefined ? src : user?.photo_url;
  const [failed, setFailed] = useState(false);

  useEffect(() => { setFailed(false); }, [url]);

  const sizeStyle = size ? { width: size, height: size, fontSize: Math.round(size * 0.36) } : null;
  const showImg = url && !failed;

  return (
    <div className={className} style={{ overflow: 'hidden', ...sizeStyle, ...style }}>
      {showImg ? (
        <img
          src={url}
          alt={user?.name ? `${user.name}'s profile photo` : 'Profile photo'}
          onError={() => setFailed(true)}
          style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
        />
      ) : (
        initialsOf(user?.name, fallback)
      )}
    </div>
  );
}
