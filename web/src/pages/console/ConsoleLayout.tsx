import { NavLink, Outlet, useOutletContext, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api, errorMessage } from '../../api/client';
import type { Company, MyCompany } from '../../api/types';
import { CompanyLogo } from '../CompaniesPage';
import { Alert, Badge, Spinner, cn } from '../../components/ui';

export interface ConsoleContext {
  company: Company;
  role: 'owner' | 'member';
  companyId: string;
}

export function useConsoleContext(): ConsoleContext {
  return useOutletContext<ConsoleContext>();
}

function tabClass({ isActive }: { isActive: boolean }): string {
  return cn(
    'rounded-md px-3 py-2 text-sm font-medium no-underline',
    isActive ? 'bg-emerald-50 text-emerald-800' : 'text-slate-700 hover:bg-slate-100',
  );
}

export function ConsoleLayout() {
  const { companyId = '' } = useParams();
  const companiesQuery = useQuery({
    queryKey: ['my-companies'],
    queryFn: () => api<{ data: MyCompany[] }>('/v1/me/companies'),
  });
  const companyQuery = useQuery({
    queryKey: ['company', companyId],
    queryFn: () => api<Company>(`/v1/companies/${companyId}`),
  });

  if (companiesQuery.isLoading || companyQuery.isLoading) return <Spinner label="Loading company console" />;
  if (companiesQuery.isError) return <Alert>{errorMessage(companiesQuery.error)}</Alert>;
  if (companyQuery.isError) return <Alert>{errorMessage(companyQuery.error)}</Alert>;

  const membership = companiesQuery.data?.data.find((c) => c.id === companyId);
  if (!membership) {
    return <Alert>You are not a member of this Company, so you cannot open its console.</Alert>;
  }
  const company = companyQuery.data!;
  const context: ConsoleContext = { company, role: membership.role, companyId };
  const base = `/console/${companyId}`;

  return (
    <div>
      <div className="card mb-6 p-5">
        <div className="flex flex-wrap items-center gap-3">
          <CompanyLogo name={company.name} logoUrl={company.logo_url} />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-bold tracking-tight text-slate-900">{company.name}</h1>
              <Badge tone={membership.role === 'owner' ? 'green' : 'slate'}>{membership.role}</Badge>
            </div>
            <p className="text-xs text-slate-500">Company console</p>
          </div>
          <NavLink to="/console" className="text-sm text-slate-600 hover:text-slate-900">
            All companies
          </NavLink>
        </div>
        <nav aria-label="Company console" className="mt-4 flex flex-wrap gap-1 border-t border-slate-100 pt-3">
          <NavLink to={`${base}/jobs`} className={tabClass}>
            Jobs
          </NavLink>
          <NavLink to={`${base}/profile`} className={tabClass}>
            Company profile
          </NavLink>
          <NavLink to={`${base}/members`} className={tabClass}>
            Members
          </NavLink>
          <NavLink to={`${base}/analytics`} className={tabClass}>
            Analytics
          </NavLink>
        </nav>
      </div>
      <Outlet context={context} />
    </div>
  );
}
