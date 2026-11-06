// frontend/src/components/PasswordStrength.jsx
// Iisang strength meter para sa LAHAT ng password/change-password form:
// register, forgot-password, profile, at admin user creation.
import { passwordStrength } from '../utils/passwordStrength';
import '../styles/passwordStrength.css';

const BARS = [1, 2, 3];

export default function PasswordStrength({ value, hint }) {
  const { level, label, bars } = passwordStrength(value);

  return (
    <div
      className={`pw-strength ${level ? `is-${level}` : 'is-empty'}`}
      role="status"
      aria-live="polite"
    >
      <div className="pw-strength-bars" aria-hidden="true">
        {BARS.map((i) => (
          <span key={i} className={i <= bars ? 'on' : ''} />
        ))}
      </div>
      <span className="pw-strength-label">
        {level ? (
          <>
            Password strength: <strong>{label}</strong>
          </>
        ) : (
          (hint || 'At least 8 characters. Mix letters, numbers and symbols for a stronger password.')
        )}
      </span>
    </div>
  );
}
