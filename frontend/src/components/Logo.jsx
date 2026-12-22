import React, { useId } from 'react';
import { useTheme } from '../context/ThemeContext';

const PATHS = {
  icon: {
    e: 'M 20.7,31.28 Q 20.7,29.62 22.35,29.62 L 54.57,29.62 Q 55.4,29.62 54.81,30.21 L 47.29,37.73 Q 46.94,38.09 46.44,38.09 L 29.16,38.09 L 29.16,45.26 L 38.16,45.26 Q 38.82,45.26 38.35,45.73 L 30.71,53.37 Q 30.36,53.73 29.86,53.73 L 29.16,53.73 L 29.16,57.65 Q 29.16,58.14 28.81,58.49 L 21.17,66.14 Q 20.7,66.61 20.7,65.94 Z',
    s: 'M 37.54,75.15 Q 37.07,75.62 37.74,75.62 L 68.72,75.62 Q 70.38,75.62 70.38,73.97 L 70.38,58.38 Q 70.38,57.22 69.56,56.4 L 63.51,50.36 Q 62.93,49.77 62.34,50.36 L 57.29,55.4 Q 56.94,55.75 57.29,56.11 L 61.91,60.73 L 61.91,67.16 L 46.03,67.16 Q 45.54,67.16 45.19,67.51 Z',
    a: 'M 20.83,73.92 Q 20.42,73.51 20.83,73.1 L 63.66,30.27 L 59,25.61 Q 58.42,25.02 59.23,24.85 L 79.01,20.55 Q 79.58,20.42 79.45,20.99 L 75.15,40.77 Q 74.98,41.58 74.39,41 L 69.73,36.34 L 26.9,79.17 Q 26.49,79.58 26.08,79.17 Z',
    aUpper: 'M 20.83,73.92 Q 20.42,73.51 20.83,73.1 L 63.66,30.27 L 59,25.61 Q 58.42,25.02 59.23,24.85 L 79.01,20.55 Q 79.58,20.42 79.17,20.83 L 23.46,76.54 Z',
  },
  mark: {
    e: 'M 15.6,28.02 Q 15.6,26.08 17.55,26.08 L 55.37,26.08 Q 56.34,26.08 55.65,26.77 L 46.82,35.6 Q 46.4,36.01 45.82,36.01 L 25.54,36.01 L 25.54,44.44 L 36.1,44.44 Q 36.88,44.44 36.33,44.99 L 27.36,53.96 Q 26.94,54.37 26.35,54.37 L 25.54,54.37 L 25.54,58.97 Q 25.54,59.56 25.13,59.97 L 16.15,68.94 Q 15.6,69.49 15.6,68.72 Z',
    s: 'M 35.38,79.53 Q 34.83,80.08 35.6,80.08 L 71.98,80.08 Q 73.92,80.08 73.92,78.13 L 73.92,59.84 Q 73.92,58.48 72.96,57.52 L 65.86,50.42 Q 65.17,49.73 64.49,50.42 L 58.56,56.34 Q 58.15,56.76 58.56,57.17 L 63.99,62.59 L 63.99,70.14 L 45.35,70.14 Q 44.76,70.14 44.35,70.55 Z',
    a: 'M 15.76,78.08 Q 15.28,77.59 15.76,77.11 L 66.04,26.83 L 60.57,21.37 Q 59.88,20.68 60.83,20.47 L 84.06,15.42 Q 84.72,15.28 84.58,15.94 L 79.53,39.17 Q 79.32,40.12 78.63,39.43 L 73.17,33.96 L 22.89,84.24 Q 22.41,84.72 21.92,84.24 Z',
    aUpper: 'M 15.76,78.08 Q 15.28,77.59 15.76,77.11 L 66.04,26.83 L 60.57,21.37 Q 59.88,20.68 60.83,20.47 L 84.06,15.42 Q 84.72,15.28 84.24,15.76 L 18.84,81.16 Z',
  },
};

const Logo = ({
  className = 'w-10 h-10',
  size = 40,
  showGlow = true,
  variant = 'icon', // 'icon' | 'mark' | 'mono'
  mode, // optional explicit 'dark' | 'light' override
}) => {
  const { isLight } = useTheme();
  const resolvedLight = mode ? mode === 'light' : isLight;
  const uid = useId().replace(/:/g, '');
  const p = variant === 'icon' ? PATHS.icon : PATHS.mark;

  return (
    <div
      className={`relative flex items-center justify-center group ${className} overflow-hidden rounded-xl shrink-0`}
      style={{ width: size, height: size }}
    >
      {showGlow && variant === 'icon' && (
        <div
          className={`absolute inset-0 blur-md pointer-events-none transition-all duration-500 group-hover:scale-110 ${
            resolvedLight
              ? 'bg-gradient-to-tr from-indigo-500/10 to-amber-500/15 group-hover:from-indigo-500/20 group-hover:to-amber-500/25'
              : 'bg-gradient-to-tr from-primary-500/15 to-amber-400/20 group-hover:from-primary-500/25 group-hover:to-amber-400/30'
          }`}
        />
      )}

      {variant === 'mono' ? (
        <svg
          xmlns="http://www.w3.org/2000/svg"
          viewBox="0 0 100 100"
          role="img"
          aria-label="EduStride Logo"
          className="w-full h-full relative z-10 transition-transform duration-300 ease-out group-hover:scale-105"
          fill="none"
        >
          <path d={p.e} fill="currentColor" />
          <path d={p.s} fill="currentColor" />
          <path d={p.a} fill="currentColor" />
        </svg>
      ) : (
        <svg
          xmlns="http://www.w3.org/2000/svg"
          viewBox="0 0 100 100"
          role="img"
          aria-label="EduStride Logo"
          className="w-full h-full relative z-10 transition-transform duration-300 ease-out group-hover:scale-105"
          fill="none"
        >
          <defs>
            {variant === 'icon' && !resolvedLight && (
              <>
                <linearGradient id={`${uid}-bg`} x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#171C3A" />
                  <stop offset="55%" stopColor="#0E1226" />
                  <stop offset="100%" stopColor="#080A16" />
                </linearGradient>
                <radialGradient id={`${uid}-aura`} cx="68%" cy="30%" r="62%">
                  <stop offset="0%" stopColor="#6366F1" stopOpacity="0.30" />
                  <stop offset="55%" stopColor="#F59E0B" stopOpacity="0.10" />
                  <stop offset="100%" stopColor="#080A16" stopOpacity="0" />
                </radialGradient>
              </>
            )}
            {variant === 'icon' && resolvedLight && (
              <linearGradient id={`${uid}-bg`} x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#FFFFFF" />
                <stop offset="100%" stopColor="#EEF2FF" />
              </linearGradient>
            )}
            <linearGradient id={`${uid}-e`} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor={resolvedLight ? '#312E81' : '#A5B4FC'} />
              <stop offset="52%" stopColor={resolvedLight ? '#4338CA' : '#6366F1'} />
              <stop offset="100%" stopColor={resolvedLight ? '#6366F1' : '#818CF8'} />
            </linearGradient>
            <linearGradient id={`${uid}-s`} x1="10%" y1="90%" x2="90%" y2="15%">
              <stop offset="0%" stopColor={resolvedLight ? '#B45309' : '#F59E0B'} />
              <stop offset="50%" stopColor={resolvedLight ? '#D97706' : '#FBBF24'} />
              <stop offset="100%" stopColor={resolvedLight ? '#F59E0B' : '#FDE68A'} />
            </linearGradient>
            <linearGradient id={`${uid}-a`} x1="12%" y1="88%" x2="88%" y2="12%">
              <stop offset="0%" stopColor={resolvedLight ? '#312E81' : '#4F46E5'} />
              <stop offset="42%" stopColor={resolvedLight ? '#4F46E5' : '#6366F1'} />
              <stop offset="76%" stopColor={resolvedLight ? '#D97706' : '#F59E0B'} />
              <stop offset="100%" stopColor={resolvedLight ? '#F59E0B' : '#FEF08A'} />
            </linearGradient>
            <linearGradient id={`${uid}-f`} x1="12%" y1="88%" x2="88%" y2="12%">
              <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.16" />
              <stop offset="65%" stopColor="#FFFFFF" stopOpacity={resolvedLight ? '0.22' : '0.24'} />
              <stop offset="100%" stopColor="#FFFFFF" stopOpacity={resolvedLight ? '0.34' : '0.40'} />
            </linearGradient>
            <clipPath id={`${uid}-ac`}>
              <path d={p.a} />
            </clipPath>
          </defs>

          {variant === 'icon' && (
            <>
              <rect width="100" height="100" rx="22" fill={`url(#${uid}-bg)`} />
              {!resolvedLight && (
                <rect width="100" height="100" rx="22" fill={`url(#${uid}-aura)`} />
              )}
            </>
          )}

          <path d={p.e} fill={`url(#${uid}-e)`} />
          <path d={p.s} fill={`url(#${uid}-s)`} />
          <path d={p.a} fill={`url(#${uid}-a)`} />
          <path d={p.aUpper} fill={`url(#${uid}-f)`} clipPath={`url(#${uid}-ac)`} />
        </svg>
      )}
    </div>
  );
};

export default Logo;
