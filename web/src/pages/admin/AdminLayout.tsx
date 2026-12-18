import { NavLink, Outlet } from 'react-router-dom';
import { PageHeader, cn } from '../../components/ui';

function tabClass({ isActive }: { isActive: boolean }): string {
  return cn(
    'rounded-md px-3 py-2 text-sm font-medium no-underline',
    isActive ? 'bg-emerald-50 text-emerald-800' : 'text-slate-700 hover:bg-slate-100',
  );
}

export function AdminLayout() {
  return (
    <div>
      <PageHeader title="Admin" description="Moderate reported Jobs and manage User accounts." />
      <nav aria-label="Admin sections" className="mb-6 flex flex-wrap gap-1 border-b border-slate-200 pb-2">
        <NavLink to="/admin/reports" className={tabClass}>
          Reports
        </NavLink>
        <NavLink to="/admin/users" className={tabClass}>
          Users
        </NavLink>
      </nav>
      <Outlet />
    </div>
  );
}
