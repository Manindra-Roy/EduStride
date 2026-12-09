import { useEffect } from 'react';

/**
 * Invokes `onEscape` when the Escape key is pressed while `isActive` is true.
 */
export const useEscapeKey = (isActive, onEscape) => {
  useEffect(() => {
    if (!isActive) return;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        onEscape();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isActive, onEscape]);
};
