"use client"
import { useEffect, useState } from 'react';

/** Light / dark switch, bottom-right on every page (lifted above the phone menu bar so it never covers the cart button). The choice is remembered in this browser; with none, the system setting wins. */
export default function ThemeToggle() {
  const [dark, setDark] = useState<boolean | null>(null);
  useEffect(() => { setDark(document.documentElement.classList.contains('dark')); }, []);
  if (dark === null) return null;
  const flip = () => {
    const next = !dark;
    document.documentElement.classList.toggle('dark', next);
    try { localStorage.setItem('theme', next ? 'dark' : 'light'); } catch { /* the choice just is not remembered */ }
    setDark(next);
  };
  return (
    <button onClick={flip} aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'} aria-pressed={dark} title={dark ? 'Light mode' : 'Dark mode'}
      className="fixed bottom-[4.5rem] right-4 z-40 lg:bottom-4 flex h-10 w-10 items-center justify-center rounded-full border border-gray-300 bg-white text-gray-800 shadow-md hover:bg-gray-50">
      <i aria-hidden className={`fa-solid ${dark ? 'fa-sun' : 'fa-moon'}`} />
    </button>
  );
}
