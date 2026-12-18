import type { ReactElement } from 'react';
import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import { AppRoutes } from '../App';
import { AuthProvider } from '../auth';
import { ToastProvider } from '../components/ui';
import type { User } from '../api/types';
import { authResponse, baseUser } from './fixtures';
import { api } from './handlers';
import { server } from './server';

export function renderWithProviders(ui: ReactElement, route = '/') {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0, staleTime: 0 },
      mutations: { retry: false },
    },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[route]}>
        <AuthProvider>
          <ToastProvider>{ui}</ToastProvider>
        </AuthProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

export function renderApp(route = '/', currentUser: User | null = null) {
  if (currentUser) {
    localStorage.setItem('openremote.refresh_token', 'refresh-token');
    server.use(
      http.post(api('/v1/auth/refresh'), () => HttpResponse.json(authResponse(currentUser))),
      http.get(api('/v1/me'), () => HttpResponse.json(currentUser)),
    );
  }
  return renderWithProviders(<AppRoutes />, route);
}

export function renderAnonymous(route = '/') {
  return renderWithProviders(<AppRoutes />, route);
}

export { baseUser };
