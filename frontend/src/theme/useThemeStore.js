import { create } from 'zustand';

// Iisang theme setting para sa buong app. Ang inline script sa index.html ay
// naglalagay na ng data-theme bago mag-paint (walang flash); dito binabasa
// natin iyon para magkatugma ang state at ang <html>.
export const THEME_KEY = 'edassess_theme';

const systemTheme = () => {
  try {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  } catch {
    return 'light';
  }
};

const savedTheme = () => {
  try {
    const v = localStorage.getItem(THEME_KEY);
    return v === 'dark' || v === 'light' ? v : null;
  } catch {
    return null;
  }
};

const applyTheme = (theme) => {
  const root = document.documentElement;
  root.setAttribute('data-theme', theme);
};

const initialTheme = () => {
  const attr = document.documentElement.getAttribute('data-theme');
  if (attr === 'dark' || attr === 'light') return attr;
  return savedTheme() || systemTheme();
};

const useThemeStore = create((set, get) => ({
  theme: initialTheme(),

  setTheme: (theme) => {
    applyTheme(theme);
    try { localStorage.setItem(THEME_KEY, theme); } catch { /* storage blocked */ }
    set({ theme });
  },

  toggleTheme: () => get().setTheme(get().theme === 'dark' ? 'light' : 'dark'),
}));

applyTheme(useThemeStore.getState().theme);

// Sundan ang OS setting hangga't hindi pa pumipili ang user.
try {
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', (e) => {
    if (savedTheme()) return;
    const theme = e.matches ? 'dark' : 'light';
    applyTheme(theme);
    useThemeStore.setState({ theme });
  });
} catch { /* old browsers */ }

export default useThemeStore;
