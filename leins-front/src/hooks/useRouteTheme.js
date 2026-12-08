import { useLocation } from 'react-router-dom';
import { useTheme } from './useTheme';
import { routesConfig } from '../app/routes.config';

const publicPaths = new Set(
   routesConfig.filter((r) => r.public).map((r) => r.path)
);

export default function useRouteTheme() {
   const { pathname } = useLocation();
   const isPublic = publicPaths.has(pathname);

   useTheme(isPublic ? 'light' : 'user');
}