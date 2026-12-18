import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, errorMessage, fieldError } from '../../api/client';
import type { Company, MyCompany } from '../../api/types';
import { CompanyLogo } from '../CompaniesPage';
import { Alert, Badge, Button, Field, Input, PageHeader, Spinner, useToast } from '../../components/ui';

export function ConsolePage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const [name, setName] = useState('');
  const [website, setWebsite] = useState('');
  const [logoUrl, setLogoUrl] = useState('');
  const [error, setError] = useState<unknown>(null);
  const [creating, setCreating] = useState(false);

  const query = useQuery({
    queryKey: ['my-companies'],
    queryFn: () => api<{ data: MyCompany[] }>('/v1/me/companies'),
  });

  const create = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setCreating(true);
    try {
      const body: Record<string, string> = { name: name.trim() };
      if (website.trim()) body.website = website.trim();
      if (logoUrl.trim()) body.logo_url = logoUrl.trim();
      const company = await api<Company>('/v1/companies', { method: 'POST', body });
      await queryClient.invalidateQueries({ queryKey: ['my-companies'] });
      notify('Company created');
      navigate(`/console/${company.id}/jobs`);
    } catch (err) {
      setError(err);
    } finally {
      setCreating(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Company console"
        description="Manage your Companies, Jobs, members and analytics."
      />

      {query.isLoading && <Spinner label="Loading companies" />}
      {query.isError && <Alert>{errorMessage(query.error)}</Alert>}
      {query.data && (
        <div className="mb-8 grid gap-4">
          {query.data.data.length === 0 ? (
            <div className="card p-6 text-sm text-slate-600">
              You don't belong to any Company yet. Create one below to start posting Jobs.
            </div>
          ) : (
            query.data.data.map((company) => (
              <article key={company.id} className="card flex flex-wrap items-center gap-4 p-5" data-testid="my-company-card">
                <CompanyLogo name={company.name} logoUrl={company.logo_url} />
                <div className="min-w-0 flex-1">
                  <h2 className="text-lg font-semibold text-slate-900">{company.name}</h2>
                  <div className="mt-1 flex items-center gap-2">
                    <Badge tone={company.role === 'owner' ? 'green' : 'slate'}>{company.role}</Badge>
                    {company.website && <span className="truncate text-xs text-slate-500">{company.website}</span>}
                  </div>
                </div>
                <Link
                  to={`/console/${company.id}/jobs`}
                  className="rounded-lg bg-emerald-600 px-3 py-2 text-sm font-medium text-white no-underline hover:bg-emerald-700"
                >
                  Manage Jobs
                </Link>
              </article>
            ))
          )}
        </div>
      )}

      <section className="card max-w-xl p-6">
        <h2 className="text-base font-semibold text-slate-900">Create a Company</h2>
        <form onSubmit={create} className="mt-4 space-y-4">
          {error !== null && <Alert>{errorMessage(error)}</Alert>}
          <Field label="Company name" htmlFor="company-name" error={fieldError(error, 'name')}>
            <Input
              id="company-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={200}
              required
            />
          </Field>
          <Field label="Website (optional)" htmlFor="company-website" error={fieldError(error, 'website')}>
            <Input
              id="company-website"
              type="url"
              value={website}
              onChange={(e) => setWebsite(e.target.value)}
              placeholder="https://"
            />
          </Field>
          <Field label="Logo URL (optional)" htmlFor="company-logo" error={fieldError(error, 'logo_url')}>
            <Input
              id="company-logo"
              type="url"
              value={logoUrl}
              onChange={(e) => setLogoUrl(e.target.value)}
              placeholder="https://"
            />
          </Field>
          <Button type="submit" loading={creating}>
            Create Company
          </Button>
        </form>
      </section>
    </div>
  );
}
