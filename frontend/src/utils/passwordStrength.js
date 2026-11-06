// frontend/src/utils/passwordStrength.js
// Ibabahagi sa Weak / Moderate / Strong ang password.
// Ginagamit sa LAHAT ng password/change-password form (register, profile, admin).

export const PASSWORD_LEVELS = {
  weak: { label: 'Weak', color: '#ef4444', bars: 1 },
  moderate: { label: 'Moderate', color: '#f59e0b', bars: 2 },
  strong: { label: 'Strong', color: '#22c55e', bars: 3 },
};

/**
 * @param {string} password
 * @returns {{ level: 'weak'|'moderate'|'strong'|null, label: string, bars: 0|1|2|3, score: number }}
 *   level === null kapag wala pang laman (hindi pa nagpapakita ng label).
 */
export function passwordStrength(password) {
  const value = String(password || '');
  if (!value) return { level: null, label: '', bars: 0, score: 0 };

  // 0–5 na score batay sa haba at pagkakaiba-iba ng mga karakter
  let score = 0;
  if (value.length >= 8) score += 1;                      // minimum ng app
  if (value.length >= 12) score += 1;                     // mahabang password
  if (/[a-z]/.test(value) && /[A-Z]/.test(value)) score += 1; // may maliit at malaking titik
  if (/\d/.test(value)) score += 1;                       // may numero
  if (/[^A-Za-z0-9]/.test(value)) score += 1;             // may simbolo

  let level;
  if (value.length < 8) level = 'weak';                   // kulang pa sa minimum
  else if (score >= 4) level = 'strong';
  else if (score >= 2) level = 'moderate';
  else level = 'weak';

  const meta = PASSWORD_LEVELS[level];
  return { level, label: meta.label, bars: meta.bars, score };
}
