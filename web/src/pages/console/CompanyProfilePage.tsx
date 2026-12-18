import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { api, errorMessage, fieldError } from '../../api/client';
import type { Company } from '../../api/types';
import { useConsoleContext } from './ConsoleLayout';
import {
  Alert,
  Button,
  ConfirmDialog,
  Field,
  Input,
  PageHeader,
  useToast,
} from '../../components/ui';

export function CompanyProfilePage() {
  const { company, role, companyId } = useConsoleContext();
  const isOwner = role === 'owner';
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const [name, setName] = useState(company.name);
  const [website, setWebsite] = useState(company.website ?? '');
  const [logoUrl, setLogoUrl] = useState(company.logo_url ?? '');
  const [error, setError] = useState<unknown>(null);
  const [saving, setSaving] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  useEffect(() => {
    setName(company.name);
    setWebsite(company.website ?? '');
    setLogoUrl(company.logo_url ?? '');
  }, [company]);

  const save = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setSaving(true);
    try {
      const updated = await api<Company>(`/v1/companies/${companyId}`, {
        method: 'PATCH',
        body: {
          name: name.trim(),
          website: website.trim() || null,
          logo_url: logoUrl.trim() || null,
        },
      });
      queryClient.setQueryData(['company', companyId], updated);
      await queryClient.invalidateQueries({ queryKey: ['my-companies'] });
      await queryClient.invalidateQueries({ queryKey: ['companies'] });
      notify('Company profile updated');
    } catch (err) {
      setError(err);
    } finally {
      setSaving(false);
    }
  };

  const deleteCompany = async () => {
    setDeleteError(null);
    setDeleting(true);
    try {
      await api<void>(`/v1/companies/${companyId}`, { method: 'DELETE' });
      await queryClient.invalidateQueries({ queryKey: ['my-companies'] });
      await queryClient.invalidateQueries({ queryKey: ['companies'] });
      queryClient.removeQueries({ queryKey: ['company', companyId] });
      notify('Company deleted');
      navigate('/console');
    } catch (err) {
      setDeleteError(errorMessage(err));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title="Company profile" description="How this Company appears to seekers." />
      {!isOwner && (
        <Alert tone="info" className="mb-4">
          Only Company owners can edit this profile.
        </Alert>
      )}
      <form onSubmit={save} className="card space-y-4 p-6">
        {error !== null && <Alert>{errorMessage(error)}</Alert>}
        <Field label="Company name" htmlFor="console-company-name" error={fieldError(error, 'name')}>
          <Input
            id="console-company-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={200}
            required
            disabled={!isOwner}
          />
        </Field>
        <Field label="Website" htmlFor="console-company-website" error={fieldError(error, 'website')}>
          <Input
            id="console-company-website"
            type="url"
            value={website}
            onChange={(e) => setWebsite(e.target.value)}
            placeholder="https://"
            disabled={!isOwner}
          />
        </Field>
        <Field label="Logo URL" htmlFor="console-company-logo" error={fieldError(error, 'logo_url')}>
          <Input
            id="console-company-logo"
            type="url"
            value={logoUrl}
            onChange={(e) => setLogoUrl(e.target.value)}
            placeholder="https://"
            disabled={!isOwner}
          />
        </Field>
        {isOwner && (
          <Button type="submit" loading={saving}>
            Save changes
          </Button>
        )}
      </form>

      {isOwner && (
        <section className="card mt-6 border-rose-200 p-6">
          <h2 className="text-base font-semibold text-rose-800">Delete Company</h2>
          <p className="mt-1 text-sm text-slate-600">
            Deleting this Company permanently removes its Jobs, applications and analytics.
          </p>
          <Button variant="danger" className="mt-4" onClick={() => setDeleteOpen(true)}>
            Delete Company
          </Button>
        </section>
      )}

      <ConfirmDialog
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        onConfirm={() => void deleteCompany()}
        title="Delete this Company?"
        confirmLabel="Delete Company"
        loading={deleting}
      >
        <p>
          This permanently deletes “{company.name}”, all of its Jobs, applications and analytics. This action cannot be
          undone.
        </p>
        {deleteError && <Alert className="mt-3">{deleteError}</Alert>}
      </ConfirmDialog>
    </div>
  );
}
