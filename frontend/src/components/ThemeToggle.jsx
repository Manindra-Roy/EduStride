import React from 'react';
import { Sun, Moon } from 'lucide-react';
import { useTheme } from '../context/ThemeContext';

/**
 * Tactile Dark / Light theme switcher.
 * - variant="pill"   : Segmented Dark / Light switcher (Sidebar, Profile Settings)
 * - variant="icon"   : Compact glass button (Mobile Header, Chat Header)
 * - variant="corner" : Floating labeled pill (Login & Register pages)
 */
const ThemeToggle = ({ variant = 'icon', className = '' }) => {
  const { mode, isLight, setThemeMode, toggleThemeMode } = useTheme();

  if (variant === 'pill') {
    return (
      <div
        role="group"
        aria-label="Color theme mode"
        className={`grid grid-cols-2 p-1 rounded-xl bg-dark-950/90 border border-dark-800/90 shadow-inner ${className}`}
      >
        <button
          type="button"
          onClick={() => setThemeMode('light')}
          aria-pressed={isLight}
          className={`flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-lg text-[11px] font-bold transition-all duration-200 cursor-pointer ${
            isLight
              ? 'bg-primary-600 text-white shadow-sm'
              : 'text-slate-400 hover:text-white'
          }`}
        >
          <Sun size={13} className={`transition-transform duration-300 ease-out ${isLight ? 'text-amber-200 rotate-0 scale-105' : '-rotate-12 scale-95'}`} />
          <span>Light</span>
        </button>
        <button
          type="button"
          onClick={() => setThemeMode('dark')}
          aria-pressed={!isLight}
          className={`flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-lg text-[11px] font-bold transition-all duration-200 cursor-pointer ${
            !isLight
              ? 'bg-primary-600 text-white shadow-sm'
              : 'text-slate-400 hover:text-white'
          }`}
        >
          <Moon size={13} className={`transition-transform duration-300 ease-out ${!isLight ? 'text-primary-200 rotate-0 scale-105' : 'rotate-12 scale-95'}`} />
          <span>Dark</span>
        </button>
      </div>
    );
  }

  if (variant === 'corner') {
    return (
      <button
        type="button"
        onClick={toggleThemeMode}
        aria-label={isLight ? 'Switch to dark theme' : 'Switch to light theme'}
        title={isLight ? 'Switch to Dark Mode' : 'Switch to Light Mode'}
        className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-full glass-panel border border-dark-800/90 text-xs font-bold text-slate-200 hover:text-white hover:border-primary-500/40 hover:scale-[1.02] shadow-lg transition-all duration-200 active:scale-95 cursor-pointer ${className}`}
      >
        <span className={`w-5 h-5 rounded-full flex items-center justify-center transition-all duration-300 ${
          isLight ? 'bg-amber-500/15 text-amber-600' : 'bg-primary-500/15 text-primary-400'
        }`}>
          {isLight ? <Moon size={12} className="transition-transform duration-300 ease-out" /> : <Sun size={12} className="transition-transform duration-300 ease-out" />}
        </span>
        <span>{isLight ? 'Dark Mode' : 'Light Mode'}</span>
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={toggleThemeMode}
      aria-label={isLight ? 'Switch to dark theme' : 'Switch to light theme'}
      title={isLight ? 'Switch to Dark Mode' : 'Switch to Light Mode'}
      data-theme-mode={mode}
      className={`p-2 rounded-lg bg-dark-950 border border-dark-800/80 text-slate-350 hover:text-white hover:border-primary-500/40 transition-all duration-200 active:scale-95 cursor-pointer ${className}`}
    >
      {isLight ? <Moon size={17} className="transition-transform duration-300 ease-out" /> : <Sun size={17} className="text-amber-400 transition-transform duration-300 ease-out" />}
    </button>
  );
};

export default ThemeToggle;
