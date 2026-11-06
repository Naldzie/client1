// 📁 frontend/src/components/AuthModal.jsx
import { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Mail, KeyRound, ArrowRight, X, User, Eye, EyeOff, ShieldCheck, Check, AlertCircle, CheckCircle2 } from 'lucide-react';
import prmsuSeal from '../assets/prmsu-seal.png';
import { useNavigate } from 'react-router-dom';
import useAuthStore from '../auth/useAuthStore';
import authApi from '../api/authApi';
import axiosInstance from '../api/axiosInstance';
import { showAlert } from '../utils/alerts';
import { majorsFor } from '../utils/majors';
import PasswordStrength from './PasswordStrength';
import '../styles/AuthModal.css';

const ROLE_REDIRECT = {
  admin:      '/admin',
  instructor: '/instructor',
  user:       '/dashboard',
};

const DEPARTMENTS = [
  { value: 'CIT', label: 'CIT', full: 'College of Industrial Technology' },
  { value: 'CTE', label: 'CTE', full: 'College of Teacher Education' },
];

const RESEND_SECONDS = 60;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function extractErrorMessage(err, fallback) {
  const data = err.response?.data;
  if (!data) return fallback;
  if (typeof data.detail === 'string') return data.detail;
  if (typeof data.message === 'string') return data.message;
  const firstKey = Object.keys(data)[0];
  if (firstKey && Array.isArray(data[firstKey]) && data[firstKey].length) {
    return data[firstKey][0];
  }
  return fallback;
}

const InputField = ({ id, label, icon: Icon, type, placeholder, value, onChange, hint, ...rest }) => (
  <div className="auth-field">
    {label && <label className="auth-label" htmlFor={id}>{label}</label>}
    <div className="enhanced-input-group">
      <Icon className="enhanced-field-icon" size={18} aria-hidden="true" />
      <input
        id={id}
        type={type}
        placeholder={placeholder}
        className="sans-input"
        value={value}
        onChange={onChange}
        required
        {...rest}
      />
    </div>
    {hint && <p className="auth-hint">{hint}</p>}
  </div>
);

// Password na may eye toggle (show/hide) + Caps Lock warning
const PasswordField = ({ id, label, placeholder, value, onChange, show, onToggle, autoComplete, hint }) => {
  const [capsOn, setCapsOn] = useState(false);
  const checkCaps = (e) => {
    if (typeof e.getModifierState === 'function') setCapsOn(e.getModifierState('CapsLock'));
  };
  return (
    <div className="auth-field">
      {label && <label className="auth-label" htmlFor={id}>{label}</label>}
      <div className="enhanced-input-group">
        <KeyRound className="enhanced-field-icon" size={18} aria-hidden="true" />
        <input
          id={id}
          type={show ? 'text' : 'password'}
          placeholder={placeholder}
          className="sans-input"
          value={value}
          onChange={onChange}
          onKeyUp={checkCaps}
          onKeyDown={checkCaps}
          onBlur={() => setCapsOn(false)}
          autoComplete={autoComplete}
          required
        />
        <button
          type="button"
          className="password-toggle-btn"
          onClick={onToggle}
          aria-label={show ? 'Hide password' : 'Show password'}
          aria-pressed={show}
          aria-controls={id}
          title={show ? 'Hide password' : 'Show password'}
        >
          {show ? <EyeOff size={17} /> : <Eye size={17} />}
        </button>
      </div>
      {capsOn && <p className="auth-hint warn" role="status">Caps Lock is on</p>}
      {!capsOn && hint && <p className="auth-hint">{hint}</p>}
    </div>
  );
};

const DepartmentField = ({ value, onChange }) => (
  <div className="auth-field">
    <span className="auth-label" id="auth-dept-label">Which college are you under?</span>
    <div className="auth-choice-row" role="group" aria-labelledby="auth-dept-label">
      {DEPARTMENTS.map((d) => (
        <button
          key={d.value}
          type="button"
          onClick={() => onChange(d.value)}
          title={d.full}
          aria-pressed={value === d.value}
          className={`auth-choice dept ${value === d.value ? 'active' : ''}`}
        >
          <strong>{d.label}</strong>
          <span>{d.full}</span>
        </button>
      ))}
    </div>
  </div>
);

const MajorField = ({ department, value, onChange }) => {
  const majors = majorsFor(department);
  if (!department) return null;

  return (
    <div className="auth-field">
      <span className="auth-label" id="auth-major-label">What is your major?</span>
      <div className="auth-choice-grid" role="group" aria-labelledby="auth-major-label">
        {majors.map((m) => (
          <button
            key={m}
            type="button"
            onClick={() => onChange(m)}
            aria-pressed={value === m}
            className={`auth-choice ${value === m ? 'active' : ''}`}
          >
            {value === m && <Check size={14} aria-hidden="true" />}
            {m}
          </button>
        ))}
      </div>
    </div>
  );
};

const SubmitButton = ({ text, loadingText, loading, disabled }) => (
  <button className="enhanced-submit-btn" type="submit" disabled={disabled} aria-busy={loading || undefined}>
    {loading ? <><span className="auth-spinner" aria-hidden="true" /> {loadingText}</> : <>{text} <ArrowRight size={16} /></>}
  </button>
);

const AuthModal = () => {
  const navigate = useNavigate();
  const { isModalOpen, activeView, setAuthModal, login } = useAuthStore();

  const [formData, setFormData] = useState({
    fullName: '', email: '', password: '', confirmPassword: '', department: '', major: '',
  });

  const [isLoading, setIsLoading] = useState(false);
  const [error, setError]         = useState('');
  const [notice, setNotice]       = useState('');

  const [showPw, setShowPw]               = useState(false);
  const [showConfirmPw, setShowConfirmPw] = useState(false);

  // ── Email verification step ──
  const [verifyEmail, setVerifyEmail] = useState(null); // string = naka-verify step
  const [code, setCode]               = useState('');
  const [cooldown, setCooldown]       = useState(0);

  // ── Forgot password step ──
  // forgotStep: null = nasa login | 'request' = email lang | 'reset' = code + bagong password
  const [forgotStep, setForgotStep]        = useState(null);
  const [forgotEmail, setForgotEmail]      = useState('');
  const [resetCode, setResetCode]          = useState('');
  const [resetPw, setResetPw]              = useState('');
  const [resetPwConfirm, setResetPwConfirm] = useState('');
  const [showResetPw, setShowResetPw]          = useState(false);
  const [showResetPwConfirm, setShowResetPwConfirm] = useState(false);

  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const id = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(id);
  }, [cooldown]);

  // Isara gamit ang Escape key
  useEffect(() => {
    if (!isModalOpen) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') closeModal(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isModalOpen]);

  const resetForm = () => {
    setFormData({ fullName: '', email: '', password: '', confirmPassword: '', department: '', major: '' });
    setError('');
    setShowPw(false);
    setShowConfirmPw(false);
  };

  const closeModal = () => {
    resetForm();
    setNotice('');
    setVerifyEmail(null);
    setCode('');
    setForgotStep(null);
    setForgotEmail('');
    setResetCode('');
    setResetPw('');
    setResetPwConfirm('');
    setShowResetPw(false);
    setShowResetPwConfirm(false);
    setCooldown(0);
    setAuthModal(false);
  };

  const handleInputChange = (e, field) => {
    setFormData((prev) => ({ ...prev, [field]: e.target.value }));
    if (error) setError('');
  };

  const startVerify = (email, sent) => {
    setVerifyEmail(email);
    setCode('');
    setError('');
    if (sent) {
      setNotice(`We sent a 6-digit code to ${email}. It expires in 10 minutes.`);
      setCooldown(RESEND_SECONDS);
    } else {
      setNotice('We could not send the email right now. Tap "Resend code" to try again.');
      setCooldown(0);
    }
  };

  // ── Login ──
  const handleLogin = async (e) => {
    e.preventDefault();
    const { email, password } = formData;

    if (!email || !password) {
      setError('Please fill in all fields.');
      return;
    }

    try {
      setIsLoading(true);
      setError('');

      const userData = await authApi.login({ email, password });
      login(userData.access, userData.user);
      closeModal();
      navigate(ROLE_REDIRECT[userData.user.role] || '/', { replace: true });
    } catch (err) {
      const data = err.response?.data;

      if (data?.code === 'email_unverified') {
        const target = email.trim().toLowerCase();
        try { await axiosInstance.post('/auth/resend-code', { email: target }); } catch { /* ignore */ }
        startVerify(target, true);
      } else if (data?.code === 'banned') {
        // 3rd warning = 1-day ban
        setError(data.message || 'Too many failed login attempts. You are banned for 1 day.');
        showAlert(data.message || 'Too many failed login attempts. You are banned for 1 day.', 'error', {
          title: 'Banned for 1 Day',
          confirmButtonText: 'OK',
        });
      } else if (data?.code === 'warning_1' || data?.code === 'warning_2') {
        // 1st / 2nd warning — 5 attempts kada warning
        const title = data.code === 'warning_1' ? '1st Warning' : '2nd Warning';
        const message = data.message || 'Wrong password.';
        setError(message);
        showAlert(message, 'warning', {
          title,
          confirmButtonText: 'Try again',
        });
      } else {
        const remaining = data?.attempts_remaining;
        const base = extractErrorMessage(err, 'Invalid email or password.');
        const hint = data?.code === 'invalid_credentials' && typeof remaining === 'number'
          ? `${remaining} attempt(s) left before your 1st warning.`
          : '';
        setError(hint ? `${base} ${hint}` : base);
      }
    } finally {
      setIsLoading(false);
    }
  };

  // ── Register ──
  const handleRegister = async (e) => {
    e.preventDefault();
    const { fullName, email, password, confirmPassword, department, major } = formData;

    if (!fullName || !email || !password || !confirmPassword || !department) {
      setError('Please complete all fields, including your college.');
      return;
    }
    if (!major) {
      setError('Please select your major.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    if (password.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }

    try {
      setIsLoading(true);
      setError('');

      const res = await axiosInstance.post('/auth/register', {
        name: fullName.trim(),
        email: email.trim(),
        password,
        department,
        major,
      });

      const target = (res.data?.email || email).trim().toLowerCase();
      resetForm();
      startVerify(target, res.data?.email_sent !== false);
    } catch (err) {
      setError(extractErrorMessage(err, 'Registration failed. Please try again.'));
    } finally {
      setIsLoading(false);
    }
  };

  // ── Verify code ──
  const handleVerify = async (e) => {
    e.preventDefault();
    if (code.length !== 6) {
      setError('Enter the 6-digit code.');
      return;
    }
    try {
      setIsLoading(true);
      setError('');
      const res = await axiosInstance.post('/auth/verify-email', { email: verifyEmail, code });
      login(res.data.access, res.data.user);
      closeModal();
      navigate(ROLE_REDIRECT[res.data.user.role] || '/', { replace: true });
    } catch (err) {
      setError(extractErrorMessage(err, 'Invalid or expired code.'));
    } finally {
      setIsLoading(false);
    }
  };

  const handleResend = async () => {
    if (cooldown > 0 || !verifyEmail) return;
    try {
      await axiosInstance.post('/auth/resend-code', { email: verifyEmail, purpose: 'email' });
      setNotice(`A new code was sent to ${verifyEmail}.`);
      setError('');
      setCooldown(RESEND_SECONDS);
    } catch (err) {
      setError(extractErrorMessage(err, 'Could not resend the code.'));
    }
  };

  // ── Forgot password ──
  const startForgot = () => {
    setForgotStep('request');
    setForgotEmail(formData.email || '');   // i-pre-fill kung may tinype na sa login
    setError('');
    setNotice('');
    setCooldown(0);
  };

  const backToLogin = () => {
    setForgotStep(null);
    setForgotEmail('');
    setResetCode('');
    setResetPw('');
    setResetPwConfirm('');
    setError('');
    setNotice('');
    setCooldown(0);
    setAuthModal(true, 'login');
  };

  const handleForgotRequest = async (e) => {
    e.preventDefault();
    const target = forgotEmail.trim().toLowerCase();
    if (!EMAIL_RE.test(target)) {
      setError('Enter a valid email address.');
      return;
    }

    try {
      setIsLoading(true);
      setError('');
      const res = await authApi.forgotPassword({ email: target });
      setForgotStep('reset');
      setResetCode('');
      setResetPw('');
      setResetPwConfirm('');
      if (res.email_sent) {
        setNotice(`We sent a 6-digit reset code to ${target}. It expires in 10 minutes.`);
        setCooldown(RESEND_SECONDS);
      } else {
        setNotice('We could not send the email right now. Tap "Resend code" to try again.');
        setCooldown(0);
      }
    } catch (err) {
      setError(extractErrorMessage(err, 'Could not send the reset code.'));
    } finally {
      setIsLoading(false);
    }
  };

  const handleForgotReset = async (e) => {
    e.preventDefault();
    const target = forgotEmail.trim().toLowerCase();

    if (resetCode.length !== 6) {
      setError('Enter the 6-digit code.');
      return;
    }
    if (resetPw.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }
    if (resetPw !== resetPwConfirm) {
      setError('Passwords do not match.');
      return;
    }

    try {
      setIsLoading(true);
      setError('');
      await authApi.resetPassword({ email: target, code: resetCode, password: resetPw });

      showAlert('Your password has been updated. Sign in with your new password.', 'success', {
        title: 'Password Reset',
        confirmButtonText: 'Sign In',
      });

      // Balik sa login, may email na pero walang password
      setFormData((p) => ({ ...p, email: target, password: '', confirmPassword: '' }));
      setForgotStep(null);
      setForgotEmail('');
      setResetCode('');
      setResetPw('');
      setResetPwConfirm('');
      setShowResetPw(false);
      setShowResetPwConfirm(false);
      setNotice('');
      setAuthModal(true, 'login');
    } catch (err) {
      setError(extractErrorMessage(err, 'Invalid or expired code.'));
    } finally {
      setIsLoading(false);
    }
  };

  const handleForgotResend = async () => {
    if (cooldown > 0 || !forgotEmail) return;
    try {
      await authApi.resendCode({ email: forgotEmail.trim().toLowerCase(), purpose: 'reset' });
      setNotice(`A new reset code was sent to ${forgotEmail}.`);
      setError('');
      setCooldown(RESEND_SECONDS);
    } catch (err) {
      setError(extractErrorMessage(err, 'Could not resend the code.'));
    }
  };

  if (!isModalOpen) return null;

  const title = verifyEmail
    ? 'Verify Your Email'
    : forgotStep === 'request' ? 'Forgot Password'
    : forgotStep === 'reset' ? 'Reset Password'
    : activeView === 'login' ? 'Institutional Login' : 'Student Registration';
  const subtitle = verifyEmail
    ? 'Enter the 6-digit code we emailed you'
    : forgotStep === 'request'
      ? "Enter your email and we'll send you a 6-digit code"
    : forgotStep === 'reset'
      ? 'Enter the code and choose a new password'
    : activeView === 'login'
      ? 'Sign in with your EduAssess account'
      : 'Create your EduAssess student account';

  return (
    <AnimatePresence>
      <motion.div
        className="auth-enhanced-backdrop"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={closeModal}
      >
        <motion.div
          className="auth-enhanced-container"
          role="dialog"
          aria-modal="true"
          aria-labelledby="auth-title"
          style={{ maxHeight: '92vh', overflowY: 'auto' }}
          initial={{ opacity: 0, scale: 0.98, y: 10 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.98, y: 10 }}
          onClick={(e) => e.stopPropagation()}
        >
          <button type="button" className="enhanced-close-btn" onClick={closeModal} aria-label="Close">
            <X size={20} />
          </button>

          <div className="modal-header centered">
            <div className="auth-brand-marks" aria-hidden="true">
              <img src={prmsuSeal} alt="" className="auth-mark seal" />
              <span className="auth-mark-divider" />
              <img src="/eduassess-logo.svg" alt="" className="auth-mark logo" />
            </div>
            <h3 className="serif-title" id="auth-title">{title}</h3>
            <p className="sans-subtitle">{subtitle}</p>
          </div>

          {notice && !error && (
            <div className="auth-alert success" role="status">
              <CheckCircle2 size={16} aria-hidden="true" />
              <span>{notice}</span>
            </div>
          )}

          {error && (
            <div className="auth-alert error" role="alert">
              <AlertCircle size={16} aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          {verifyEmail ? (
            <form onSubmit={handleVerify}>
              <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="form-step-wrapper">
                <InputField
                  id="auth-code"
                  label="Verification code"
                  icon={ShieldCheck}
                  type="text"
                  placeholder="6-digit code"
                  value={code}
                  onChange={(e) => {
                    setCode(e.target.value.replace(/\D/g, '').slice(0, 6));
                    if (error) setError('');
                  }}
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  className="sans-input auth-code-input"
                  autoFocus
                />
                <SubmitButton text="Verify & Continue" loadingText="Verifying..." loading={isLoading} disabled={isLoading} />
                <button
                  type="button"
                  className="auth-text-btn"
                  onClick={handleResend}
                  disabled={cooldown > 0}
                >
                  {cooldown > 0 ? `Resend code in ${cooldown}s` : 'Resend code'}
                </button>
              </motion.div>
            </form>
          ) : forgotStep ? (
            forgotStep === 'request' ? (
              <form onSubmit={handleForgotRequest}>
                <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="form-step-wrapper">
                  <InputField
                    id="auth-forgot-email"
                    label="Email address"
                    icon={Mail}
                    type="email"
                    placeholder="you@example.com"
                    value={forgotEmail}
                    onChange={(e) => { setForgotEmail(e.target.value); if (error) setError(''); }}
                    autoComplete="email"
                    autoFocus
                  />
                  <SubmitButton text="Send Reset Code" loadingText="Sending..." loading={isLoading} disabled={isLoading} />
                </motion.div>
              </form>
            ) : (
              <form onSubmit={handleForgotReset}>
                <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="form-step-wrapper">
                  <InputField
                    id="auth-reset-code"
                    label="Verification code"
                    icon={ShieldCheck}
                    type="text"
                    placeholder="6-digit code"
                    value={resetCode}
                    onChange={(e) => {
                      setResetCode(e.target.value.replace(/\D/g, '').slice(0, 6));
                      if (error) setError('');
                    }}
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    className="sans-input auth-code-input"
                    autoFocus
                  />
                  <PasswordField
                    id="auth-reset-password"
                    label="New password"
                    placeholder="Enter a new password"
                    value={resetPw}
                    onChange={(e) => { setResetPw(e.target.value); if (error) setError(''); }}
                    show={showResetPw}
                    onToggle={() => setShowResetPw((v) => !v)}
                    autoComplete="new-password"
                  />
                  <PasswordStrength value={resetPw} />
                  <PasswordField
                    id="auth-reset-confirm"
                    label="Confirm new password"
                    placeholder="Re-enter the new password"
                    value={resetPwConfirm}
                    onChange={(e) => { setResetPwConfirm(e.target.value); if (error) setError(''); }}
                    show={showResetPwConfirm}
                    onToggle={() => setShowResetPwConfirm((v) => !v)}
                    autoComplete="new-password"
                    hint={resetPwConfirm && resetPwConfirm !== resetPw ? 'Passwords do not match yet.' : undefined}
                  />
                  <SubmitButton text="Reset Password" loadingText="Resetting..." loading={isLoading} disabled={isLoading} />
                  <button
                    type="button"
                    className="auth-text-btn"
                    onClick={handleForgotResend}
                    disabled={cooldown > 0}
                  >
                    {cooldown > 0 ? `Resend code in ${cooldown}s` : 'Resend code'}
                  </button>
                </motion.div>
              </form>
            )
          ) : (
            <form onSubmit={activeView === 'login' ? handleLogin : handleRegister}>
              <motion.div
                key={activeView}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                className="form-step-wrapper"
              >
                {activeView === 'login' ? (
                  <>
                    <InputField
                      id="auth-login-email"
                      label="Email address"
                      icon={Mail}
                      type="email"
                      placeholder="you@example.com"
                      value={formData.email}
                      onChange={(e) => handleInputChange(e, 'email')}
                      autoComplete="email"
                      autoFocus
                    />
                    <PasswordField
                      id="auth-login-password"
                      label="Password"
                      placeholder="Enter your password"
                      value={formData.password}
                      onChange={(e) => handleInputChange(e, 'password')}
                      show={showPw}
                      onToggle={() => setShowPw((v) => !v)}
                      autoComplete="current-password"
                    />
                    <button type="button" className="auth-text-btn auth-forgot-link" onClick={startForgot}>
                      Forgot password?
                    </button>
                    <SubmitButton text="Sign In" loadingText="Signing in..." loading={isLoading} disabled={isLoading} />
                  </>
                ) : (
                  <>
                    <InputField
                      id="auth-reg-name"
                      label="Full name"
                      icon={User}
                      type="text"
                      placeholder="Juan Dela Cruz"
                      value={formData.fullName}
                      onChange={(e) => handleInputChange(e, 'fullName')}
                      autoComplete="name"
                      autoFocus
                    />
                    <InputField
                      id="auth-reg-email"
                      label="Email address"
                      icon={Mail}
                      type="email"
                      placeholder="you@example.com"
                      value={formData.email}
                      onChange={(e) => handleInputChange(e, 'email')}
                      autoComplete="email"
                      hint="Use a real address — we'll send a verification code."
                    />
                    <DepartmentField
                      value={formData.department}
                      onChange={(val) => {
                        setFormData((p) => ({ ...p, department: val, major: val === p.department ? p.major : '' }));
                        if (error) setError('');
                      }}
                    />
                    <MajorField
                      department={formData.department}
                      value={formData.major}
                      onChange={(val) => {
                        setFormData((p) => ({ ...p, major: val }));
                        if (error) setError('');
                      }}
                    />
                    <PasswordField
                      id="auth-reg-password"
                      label="Password"
                      placeholder="Create a password"
                      value={formData.password}
                      onChange={(e) => handleInputChange(e, 'password')}
                      show={showPw}
                      onToggle={() => setShowPw((v) => !v)}
                      autoComplete="new-password"
                      hint="At least 8 characters."
                    />
                    <PasswordStrength value={formData.password} />
                    <PasswordField
                      id="auth-reg-confirm"
                      label="Confirm password"
                      placeholder="Re-enter your password"
                      value={formData.confirmPassword}
                      onChange={(e) => handleInputChange(e, 'confirmPassword')}
                      show={showConfirmPw}
                      onToggle={() => setShowConfirmPw((v) => !v)}
                      autoComplete="new-password"
                      hint={formData.confirmPassword && formData.confirmPassword !== formData.password ? 'Passwords do not match yet.' : undefined}
                    />
                    <SubmitButton text="Create Account" loadingText="Creating account..." loading={isLoading} disabled={isLoading} />
                  </>
                )}
              </motion.div>
            </form>
          )}

          <div className="modal-footer">
            <span className="auth-footer-text">
              {verifyEmail
                ? 'Wrong email?'
                : forgotStep
                  ? 'Remember your password?'
                  : activeView === 'login' ? 'New to EduAssess?' : 'Already have an account?'}
            </span>{' '}
            <button
              className="toggle-view-link gold"
              type="button"
              onClick={() => {
                resetForm();
                setNotice('');
                if (verifyEmail) {
                  setVerifyEmail(null);
                  setCode('');
                  setAuthModal(true, 'login');
                } else if (forgotStep) {
                  backToLogin();
                } else {
                  setAuthModal(true, activeView === 'login' ? 'register' : 'login');
                }
              }}
            >
              {verifyEmail
                ? 'Back to sign in'
                : forgotStep
                  ? 'Back to sign in'
                  : activeView === 'login'
                    ? 'Create a student account'
                    : 'Sign in'}
            </button>
          </div>
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
};

export default AuthModal;
