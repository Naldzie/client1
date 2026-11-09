// frontend/src/utils/formatDate.js
// Petsa ng exam na may araw: "Mon, Nov 9, 2026" (o "Mon, Nov 9" kapag year: false).
export function formatExamDate(value, { year = true } = {}) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    ...(year ? { year: 'numeric' } : {}),
  });
}

export default formatExamDate;
