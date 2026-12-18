import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Briefcase, ChevronDown, Menu, X } from 'lucide-react';
import { useAuth } from '../auth';
import { cn } from './ui';

function navClass({ isActive }: { isActive: boolean }): string {
  return cn(
    'rounded-md px-3 py-2 text-sm font-medium no-underline transition-colors',
    isActive ? 'bg-emerald-50 text-emerald-800' : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900',
  );
}

function AccountMenu() {
  const { user, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  if (!user) return null;

  const itemClass =
    'block w-full px-3 py-2 text-left text-sm text-slate-700 no-underline hover:bg-slate-50';
  const go = (path: string) => {
    setOpen(false);
    navigate(path);
  };

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex max-w-[220px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-800 hover:bg-slate-50"
      >
        <span className="truncate">{user.email}</span>
        <ChevronDown className="h-4 w-4 shrink-0" aria-hidden="true" />
      </button>
      {open && (
        <div
          role="menu"
          className="absolute right-0 z-40 mt-1 w-56 overflow-hidden rounded-lg border border-slate-200 bg-white py-1 shadow-lg"
        >
          <div className="truncate border-b border-slate-100 px-3 py-2 text-xs text-slate-500">{user.email}</div>
          <button type="button" role="menuitem" className={itemClass} onClick={() => go('/account')}>
            Account
          </button>
          <button type="button" role="menuitem" className={itemClass} onClick={() => go('/account/profile')}>
            Candidate profile
          </button>
          <button type="button" role="menuitem" className={itemClass} onClick={() => go('/account/applications')}>
            My applications
          </button>
          <button type="button" role="menuitem" className={itemClass} onClick={() => go('/console')}>
            Company console
          </button>
          <button
            type="button"
            role="menuitem"
            className={cn(itemClass, 'border-t border-slate-100 text-rose-700')}
            onClick={async () => {
              setOpen(false);
              await logout();
              queryClient.clear();
            }}
          >
            Sign out
          </button>
        </div>
      )}
    </div>
  );
}

export function Layout() {
  const { user, status } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="container-page flex h-16 items-center gap-3">
          <Link to="/" className="flex items-center gap-2 font-bold tracking-tight text-slate-900 no-underline">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-600 text-white">
              <Briefcase className="h-4 w-4" aria-hidden="true" />
            </span>
            <span className="text-lg">openremote</span>
          </Link>
          <nav aria-label="Primary" className="ml-4 hidden items-center gap-1 md:flex">
            <NavLink to="/" end className={navClass}>
              Jobs
            </NavLink>
            <NavLink to="/companies" className={navClass}>
              Companies
            </NavLink>
            <NavLink to="/saved-jobs" className={navClass}>
              Saved jobs
            </NavLink>
            {user?.is_admin && (
              <NavLink to="/admin/reports" className={navClass}>
                Admin
              </NavLink>
            )}
          </nav>
          <div className="ml-auto flex items-center gap-2">
            {status === 'loading' ? (
              <span className="text-sm text-slate-400">…</span>
            ) : user ? (
              <AccountMenu />
            ) : (
              <>
                <Link to="/login" className="rounded-lg px-3 py-1.5 text-sm font-medium text-slate-700 no-underline hover:bg-slate-100">
                  Sign in
                </Link>
                <Link
                  to="/register"
                  className="rounded-lg bg-emerald-600 px-3 py-1.5 text-sm font-medium text-white no-underline hover:bg-emerald-700"
                >
                  Sign up
                </Link>
              </>
            )}
            <button
              type="button"
              className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 md:hidden"
              aria-label={mobileOpen ? 'Close navigation' : 'Open navigation'}
              aria-expanded={mobileOpen}
              onClick={() => setMobileOpen((v) => !v)}
            >
              {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>
        {mobileOpen && (
          <nav aria-label="Mobile" className="container-page flex flex-col gap-1 border-t border-slate-100 py-3 md:hidden">
            {[
              { to: '/', label: 'Jobs', end: true },
              { to: '/companies', label: 'Companies' },
              { to: '/saved-jobs', label: 'Saved jobs' },
              ...(user?.is_admin ? [{ to: '/admin/reports', label: 'Admin' }] : []),
            ].map((item) => (
              <NavLink key={item.to} to={item.to} end={item.end} className={navClass} onClick={() => setMobileOpen(false)}>
                {item.label}
              </NavLink>
            ))}
          </nav>
        )}
      </header>
      <main className="container-page flex-1 py-8">
        <Outlet />
      </main>
      <footer className="border-t border-slate-200 bg-white py-6 text-sm text-slate-500">
        <div className="container-page flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <span>openremote — an open-source, self-hostable job board for remote jobs.</span>
          <div className="flex gap-4">
            <a href="/v1/jobs/feed" className="hover:text-slate-800">
              RSS feed
            </a>
            <a href="/docs" className="hover:text-slate-800">
              API docs
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
