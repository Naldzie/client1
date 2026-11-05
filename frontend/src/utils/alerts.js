// 📁 frontend/src/utils/alerts.js
// SweetAlert2 (v11) wrappers — pumapalit sa native alert() at confirm().
// Mobile friendly: malapad na button, sumasakto sa maliit na screen, at
// sinusundan ang dark theme ng app (data-theme="dark").
import Swal from 'sweetalert2';
import 'sweetalert2/dist/sweetalert2.min.css';
import '../styles/sweetalert2-mobile.css';

const DEFAULT_TITLES = {
  error: 'Something went wrong',
  success: 'Done',
  warning: 'Warning',
  info: 'Notice',
  question: 'Are you sure?',
};

// SweetAlert2 applies `width` as an inline style, kaya dito na natin
// binabago kapag maliit ang screen (hindi kayang i-override ng CSS nang walang !important).
const MOBILE_BREAKPOINT = 640;
const popup = (options = {}) => {
  if (typeof window !== 'undefined' && window.innerWidth < MOBILE_BREAKPOINT) {
    return { ...options, width: '94%' };
  }
  return options;
};

const asText = (message) => (message === undefined || message === null ? '' : String(message));

// SweetAlert2 renders `text` as plain text kaya nawawala ang newline —
// kaya kapag may line break, ie-escape at gagawing <br> ang mensahe.
const escapeHtml = (value) =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const bodyOf = (message) => {
  const text = asText(message);
  if (!text) return { text: '' };
  return /\r?\n/.test(text) ? { html: escapeHtml(text).replace(/\r?\n/g, '<br>') } : { text };
};

/**
 * Generic alert (pumapalit sa window.alert).
 * showAlert(message, icon?, options?)
 */
export function showAlert(message, icon = 'error', options = {}) {
  const { title, text: textOpt, html: htmlOpt, ...rest } = options;
  const body = htmlOpt
    ? { html: htmlOpt }
    : textOpt !== undefined
      ? { text: asText(textOpt) }
      : bodyOf(message);

  return Swal.fire(
    popup({
      icon,
      title: title ?? DEFAULT_TITLES[icon] ?? 'Notice',
      ...body,
      confirmButtonText: 'Got it',
      allowOutsideClick: true,
      ...rest,
    })
  );
}

/** Success dialog. */
export function showSuccess(message, options = {}) {
  return showAlert(message, 'success', options);
}

/** Warning dialog. */
export function showWarning(message, options = {}) {
  return showAlert(message, 'warning', options);
}

/** Info dialog. */
export function showInfo(message, options = {}) {
  return showAlert(message, 'info', options);
}

/**
 * Confirmation dialog (pumapalit sa window.confirm).
 * Nagbabalik ng Promise<boolean> — laging i-await:
 *   if (!(await askConfirm('Delete this?'))) return;
 */
export function askConfirm(message, options = {}) {
  const {
    title,
    confirmText = 'Yes, continue',
    cancelText = 'Cancel',
    danger = false,
    text: textOpt,
    html: htmlOpt,
    ...rest
  } = options;

  const body = htmlOpt
    ? { html: htmlOpt }
    : textOpt !== undefined
      ? { text: asText(textOpt) }
      : bodyOf(message);

  return Swal.fire(
    popup({
      icon: danger ? 'warning' : 'question',
      title: title ?? DEFAULT_TITLES.question,
      ...body,
      showCancelButton: true,
      confirmButtonText: confirmText,
      cancelButtonText: cancelText,
      reverseButtons: true,
      allowOutsideClick: true,
      ...(danger ? { customClass: { confirmButton: 'swal2-confirm-danger' } } : {}),
      ...rest,
    })
  ).then((result) => !!result.isConfirmed);
}

export { Swal };
export default { showAlert, showSuccess, showWarning, showInfo, askConfirm, Swal };
