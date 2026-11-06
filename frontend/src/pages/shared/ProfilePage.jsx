// frontend/src/pages/shared/ProfilePage.jsx
// Iisang Profile page para sa lahat ng role. `area` = 'user' | 'inst' | 'admin'
// para gamitin ang topbar/card classes at CSS variables ng bawat panel.
import { useEffect, useRef, useState } from 'react';
import { Camera, Trash2, Eye, EyeOff, Save, Lock } from 'lucide-react';
import useAuthStore from '../../auth/useAuthStore';
import authApi from '../../api/authApi';
import UserAvatar from '../../components/UserAvatar';
import PasswordStrength from '../../components/PasswordStrength';
import { majorsFor } from '../../utils/majors';
import './profile.css';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_PHOTO_BYTES = 2 * 1024 * 1024; // dapat tugma sa PROFILE_PHOTO_MAX_BYTES sa backend
const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];

const AREA = {
  user:  { topbar: 'user-topbar', left: 'user-topbar-left', content: 'user-content', card: 'user-card' },
  inst:  { topbar: 'inst-topbar', left: 'inst-topbar-left', content: 'inst-content', card: 'inst-card' },
  admin: { topbar: 'admin-topbar', left: 'topbar-left', content: 'admin-content', card: 'admin-card' },
};

function roleLabel(user) {
  if (!user) return '';
  if (user.role === 'admin') return user.department ? `${user.department} Admin` : 'Super Admin';
  if (user.role === 'instructor') return `${user.department || ''} Instructor`.trim();
  return `${user.department || ''} Student`.trim();
}

export default function ProfilePage({ area = 'user' }) {
  const cls = AREA[area] || AREA.user;
  const { user, updateUser } = useAuthStore();
  const isStudent = user?.role === 'user';
  const majors = majorsFor(user?.department);

  const [form, setForm] = useState({
    name: user?.name || '',
    email: user?.email || '',
    major: user?.major || '',
    current_password: '',
    new_password: '',
    confirm: '',
  });
  const [photoFile, setPhotoFile] = useState(null);
  const [photoPreview, setPhotoPreview] = useState(null);
  const [removePhoto, setRemovePhoto] = useState(false);
  const [showPw, setShowPw] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const fileRef = useRef(null);

  // Kunin ang pinakabagong profile (hal. bagong signed photo URL)
  useEffect(() => {
    authApi.me()
      .then((fresh) => {
        updateUser(fresh);
        setForm((p) => ({ ...p, name: fresh.name || '', email: fresh.email || '', major: fresh.major || '' }));
      })
      .catch(() => {});
  }, [updateUser]);

  // Linisin ang object URL ng preview
  useEffect(() => () => { if (photoPreview) URL.revokeObjectURL(photoPreview); }, [photoPreview]);

  const clearStatus = () => { setDone(''); setError(''); };
  const set = (k) => (e) => { clearStatus(); setForm((p) => ({ ...p, [k]: e.target.value })); };

  const pickPhoto = (e) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // para mapili ulit ang parehong file
    if (!file) return;
    clearStatus();
    if (!PHOTO_TYPES.includes(file.type)) return setError('Photo must be a JPG, PNG, GIF or WEBP image.');
    if (file.size > MAX_PHOTO_BYTES) return setError('Photo must be 2 MB or smaller.');
    setPhotoFile(file);
    setPhotoPreview(URL.createObjectURL(file));
    setRemovePhoto(false);
  };

  const dropPhoto = () => {
    clearStatus();
    setPhotoFile(null);
    setPhotoPreview(null);
    setRemovePhoto(Boolean(user?.photo_url));
  };

  const handleSave = async (e) => {
    e.preventDefault();
    clearStatus();
    if (!form.name.trim()) return setError('Name is required.');
    if (!EMAIL_RE.test(form.email.trim())) return setError('Enter a valid email address.');
    if (isStudent && majors.length > 0 && !form.major) return setError('Please select your major.');
    // Password change lang kapag may tinype na bagong password. Ang current password lang
    // (hal. autofill ng browser) ay hindi pumipigil sa pag-save ng ibang changes.
    if (form.new_password || form.confirm) {
      if (!form.current_password) return setError('Enter your current password to set a new one.');
      if (form.new_password.length < 8) return setError('New password must be at least 8 characters.');
      if (form.new_password !== form.confirm) return setError('New passwords do not match.');
    }

    setSaving(true);
    try {
      const payload = { name: form.name.trim(), email: form.email.trim() };
      if (isStudent && form.major) payload.major = form.major;
      if (form.new_password) {
        payload.current_password = form.current_password;
        payload.new_password = form.new_password;
      }
      if (photoFile) payload.photo = photoFile;
      else if (removePhoto) payload.remove_photo = true;

      const updated = await authApi.updateProfile(payload);
      updateUser(updated);
      setForm((p) => ({ ...p, current_password: '', new_password: '', confirm: '' }));
      setPhotoFile(null);
      setPhotoPreview(null);
      setRemovePhoto(false);
      setDone('Profile updated.');
    } catch (err) {
      const data = err.response?.data;
      setError(data?.message || data?.detail || 'Failed to update profile.');
    } finally {
      setSaving(false);
    }
  };

  const shownPhoto = photoPreview || (removePhoto ? null : user?.photo_url);
  const hasPhoto = Boolean(shownPhoto);

  return (
    <div className="pf" data-area={area}>
      <div className={cls.topbar}>
        <div className={cls.left}>
          <h1>My Profile</h1>
          <p>Update your personal information and profile photo</p>
        </div>
      </div>

      <div className={cls.content}>
        <form className="pf-grid" onSubmit={handleSave} noValidate>
          {/* ── Photo ── */}
          <section className={`${cls.card} pf-card`}>
            <div className="pf-card-head">
              <h3>Profile Photo</h3>
              <p>JPG, PNG, GIF or WEBP · max 2 MB</p>
            </div>
            <div className="pf-card-body pf-photo">
              <UserAvatar user={user} src={shownPhoto || null} className="pf-avatar" fallback="?" />
              <div className="pf-photo-actions">
                <input ref={fileRef} type="file" accept={PHOTO_TYPES.join(',')} onChange={pickPhoto} hidden />
                <button type="button" className="pf-btn pf-btn-secondary" onClick={() => fileRef.current?.click()}>
                  <Camera size={14} /> {hasPhoto ? 'Change photo' : 'Upload photo'}
                </button>
                {hasPhoto && (
                  <button type="button" className="pf-btn pf-btn-ghost-danger" onClick={dropPhoto}>
                    <Trash2 size={14} /> Remove
                  </button>
                )}
              </div>
              {(photoFile || removePhoto) && (
                <p className="pf-hint">Click <strong>Save Changes</strong> to apply the new photo.</p>
              )}

              <dl className="pf-meta">
                <div><dt>Role</dt><dd>{roleLabel(user)}</dd></div>
                {user?.department && <div><dt>Department</dt><dd>{user.department}</dd></div>}
                {!isStudent && user?.major && <div><dt>Major</dt><dd>{user.major}</dd></div>}
                {user?.joined && <div><dt>Joined</dt><dd>{user.joined}</dd></div>}
              </dl>
              <p className="pf-note"><Lock size={12} /> Role and department can only be changed by an administrator.</p>
            </div>
          </section>

          {/* ── Info ── */}
          <section className={`${cls.card} pf-card`}>
            <div className="pf-card-head">
              <h3>Personal Information</h3>
              <p>This is how your name appears across EduAssess</p>
            </div>
            <div className="pf-card-body">
              {error && <div className="pf-alert pf-alert-error" role="alert">{error}</div>}
              {done && <div className="pf-alert pf-alert-success" role="status">{done}</div>}

              <div className="pf-field">
                <label htmlFor="pf-name">Full Name</label>
                <input id="pf-name" className="pf-input" value={form.name} onChange={set('name')} maxLength={255} autoComplete="name" />
              </div>
              <div className="pf-field">
                <label htmlFor="pf-email">Email</label>
                <input id="pf-email" className="pf-input" type="email" value={form.email} onChange={set('email')} autoComplete="email" />
              </div>

              {isStudent && (
                <div className="pf-field">
                  <label>Major <span className="pf-sub">· {user?.department || 'no department'} majors</span></label>
                  {majors.length === 0 ? (
                    <div className="pf-sub">No majors available for your department.</div>
                  ) : (
                    <div className="pf-chips">
                      {majors.map((m) => (
                        <button
                          key={m}
                          type="button"
                          className={`pf-chip ${form.major === m ? 'active' : ''}`}
                          onClick={() => { clearStatus(); setForm((p) => ({ ...p, major: m })); }}
                        >
                          {m}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <div className="pf-divider" />

              <div className="pf-field">
                <label>Change Password <span className="pf-sub">· optional</span></label>
                <div className="pf-pw">
                  <input
                    className="pf-input"
                    type={showPw ? 'text' : 'password'}
                    placeholder="Current password"
                    value={form.current_password}
                    onChange={set('current_password')}
                    autoComplete="current-password"
                  />
                  <button type="button" className="pf-pw-toggle" onClick={() => setShowPw((v) => !v)} aria-label={showPw ? 'Hide passwords' : 'Show passwords'}>
                    {showPw ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </div>
              </div>
              <div className="pf-two">
                <input className="pf-input" type={showPw ? 'text' : 'password'} placeholder="New password (min 8)" value={form.new_password} onChange={set('new_password')} autoComplete="new-password" />
                <input className="pf-input" type={showPw ? 'text' : 'password'} placeholder="Confirm new password" value={form.confirm} onChange={set('confirm')} autoComplete="new-password" />
              </div>
              <PasswordStrength value={form.new_password} />

              <div className="pf-actions">
                <button type="submit" className="pf-btn pf-btn-primary" disabled={saving}>
                  <Save size={14} /> {saving ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </div>
          </section>
        </form>
      </div>
    </div>
  );
}
