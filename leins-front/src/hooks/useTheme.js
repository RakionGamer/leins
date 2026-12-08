import { useLayoutEffect } from 'react';
import { updateUserTheme } from '../services/userApi';
import { useAuth } from '../context/AuthContext';

// scope: 'light' (forzar claro) | 'system' (seguir navegador) | 'user' (preferencia user.theme)
export function useTheme(scope = 'user') {
   const { user } = useAuth();

   useLayoutEffect(() => {
      const getSystemDark = () =>
         typeof window !== 'undefined' &&
         window.matchMedia &&
         window.matchMedia('(prefers-color-scheme: dark)').matches;

      const stored = typeof window !== 'undefined' ? localStorage.getItem('theme') : null;

      // Si scope es 'light' o 'system', se respeta; de lo contrario usa la preferencia del usuario
      const mode =
         scope === 'light'
            ? 'light'
            : scope === 'system'
            ? 'system'
            : user?.theme || stored || 'system';

      const apply = () => {
         const isDark = mode === 'system' ? getSystemDark() : mode === 'dark';
         document.documentElement.classList.toggle('dark', !!isDark);
      };

      apply();

      const mq = window.matchMedia('(prefers-color-scheme: dark)');
      const handler = () => {
         if (mode === 'system') apply();
      };

      mq.addEventListener('change', handler);
      return () => mq.removeEventListener('change', handler);
   }, [scope, user?.theme]);

   const setTheme = (newTheme) => {
      const getSystemDark = () =>
         typeof window !== 'undefined' &&
         window.matchMedia &&
         window.matchMedia('(prefers-color-scheme: dark)').matches;
      const isDark = newTheme === 'system' ? getSystemDark() : newTheme === 'dark';
      document.documentElement.classList.toggle('dark', !!isDark);
      try {
         localStorage.setItem('theme', newTheme);
      } catch {}
      updateUserTheme?.({ theme: newTheme }).catch(() => {});
   };

   return { setTheme };
}