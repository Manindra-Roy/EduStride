import React, { createContext, useContext, useState, useEffect, useCallback, useMemo } from 'react';
import { applyThemeMode, getSavedThemeMode } from '../config/theme';

const ThemeContext = createContext({
  mode: 'dark',
  isLight: false,
  isDark: true,
  setThemeMode: () => {},
  toggleThemeMode: () => {}
});

export const ThemeProvider = ({ children }) => {
  const [mode, setMode] = useState(() => getSavedThemeMode());

  useEffect(() => {
    applyThemeMode(mode);
  }, [mode]);

  const setThemeMode = useCallback((nextMode) => {
    const resolved = nextMode === 'light' ? 'light' : 'dark';
    applyThemeMode(resolved);
    setMode(resolved);
  }, []);

  const toggleThemeMode = useCallback(() => {
    setMode((prev) => {
      const next = prev === 'light' ? 'dark' : 'light';
      applyThemeMode(next);
      return next;
    });
  }, []);

  const value = useMemo(() => ({
    mode,
    isLight: mode === 'light',
    isDark: mode !== 'light',
    setThemeMode,
    toggleThemeMode
  }), [mode, setThemeMode, toggleThemeMode]);

  return (
    <ThemeContext.Provider value={value}>
      {children}
    </ThemeContext.Provider>
  );
};

export const useTheme = () => useContext(ThemeContext);
export default ThemeContext;
