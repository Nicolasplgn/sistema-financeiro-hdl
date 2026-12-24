import { useSyncExternalStore } from 'react';

const STORAGE_KEY = 'rc-theme';
const root = document.documentElement;
const listeners = new Set();

const subscribe = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
const read = () => root.getAttribute('data-theme') || 'light';

const setTheme = (theme) => {
  root.setAttribute('data-theme', theme);
  localStorage.setItem(STORAGE_KEY, theme);
  listeners.forEach((fn) => fn());
};

// Ao imprimir (botão ou Ctrl+P), a página passa para o tema claro e volta depois.
// O CSS já cuida disso; aqui é para os gráficos, que são desenhados com as cores.
let beforePrint = null;
export const isPrinting = () => beforePrint !== null;
window.addEventListener('beforeprint', () => {
  if (isPrinting()) return;
  beforePrint = read();
  root.setAttribute('data-theme', 'light');
  listeners.forEach((fn) => fn());
});
window.addEventListener('afterprint', () => {
  if (!isPrinting()) return;
  root.setAttribute('data-theme', beforePrint);
  beforePrint = null;
  listeners.forEach((fn) => fn());
});

/** Tema atual (o index.html aplica o salvo antes de desenhar a página). */
export function useTheme() {
  const theme = useSyncExternalStore(subscribe, read);
  return { theme, isDark: theme === 'dark', toggleTheme: () => setTheme(theme === 'dark' ? 'light' : 'dark') };
}
