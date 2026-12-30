"use client"
import { useSyncExternalStore } from 'react';
import { MoonIcon, SunIcon } from '@heroicons/react/24/outline';

/** Follows the class on <html>, so every toggle on the page stays in step. */
const subscribe = (changed: () => void) => {
  const watcher = new MutationObserver(changed);
  watcher.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  return () => watcher.disconnect();
};
const isDark = () => document.documentElement.classList.contains('dark');

/**
 * Light / dark switch. The store header carries it; the floating button bottom-left covers the pages without that header
 * (admin, seller, sign-in) and phones, where the header icons are hidden. The choice is remembered in this browser; with
 * none, the system setting wins.
 */
export default function ThemeToggle({ header = false }: { header?: boolean }) {
  const dark = useSyncExternalStore<boolean | null>(subscribe, isDark, () => null);
  if (dark === null) return null;
  const flip = () => {
    document.documentElement.classList.toggle('dark', !dark);
    try { localStorage.setItem('theme', dark ? 'light' : 'dark'); } catch { /* the choice just is not remembered */ }
  };
  const Icon = dark ? SunIcon : MoonIcon;
  return (
    <button type="button" onClick={flip} aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'} title={dark ? 'Light mode' : 'Dark mode'}
      {...(header ? { 'data-header-theme': true } : {})}
      className={header ? '' : 'fixed bottom-[9rem] left-4 z-40 lg:bottom-20 flex h-10 w-10 items-center justify-center rounded-full border border-gray-300 bg-white text-gray-800 shadow-md hover:bg-gray-50 sm:[body:has([data-header-theme])_&]:hidden'}>
      <Icon aria-hidden className={header ? 'w-10' : 'w-5'} />
    </button>
  );
}
