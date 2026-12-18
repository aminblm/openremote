import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../auth';
import { EmptyState, Spinner } from './ui';

export function NotFound() {
  return (
    <EmptyState title="Page not found">
      <p>The page you were looking for does not exist.</p>
    </EmptyState>
  );
}

export function RequireAuth({ children }: { children: ReactNode }) {
  const { status } = useAuth();
  const location = useLocation();
  if (status === 'loading') return <Spinner />;
  if (status === 'anonymous') {
    return <Navigate to="/login" replace state={{ returnTo: location.pathname + location.search }} />;
  }
  return <>{children}</>;
}

export function RequireAdmin({ children }: { children: ReactNode }) {
  const { user, status } = useAuth();
  const location = useLocation();
  if (status === 'loading') return <Spinner />;
  if (status === 'anonymous') {
    return <Navigate to="/login" replace state={{ returnTo: location.pathname + location.search }} />;
  }
  if (!user?.is_admin) return <NotFound />;
  return <>{children}</>;
}
