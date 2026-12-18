import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, errorMessage, fieldError } from '../../api/client';
import type { EmploymentType, Job, JobInput, RemoteType } from '../../api/types';
import { useConsoleContext } from './ConsoleLayout';
import { JobStatusBadge } from '../../components/JobCard';
import {
  Alert,
  Button,
  Field,
  Input,
  LinkButton,
  PageHeader,
  Select,
  Spinner,
  Textarea,
  useToast,
} from '../../components/ui';

interface JobFormState {
  title: string;
  description: string;
  remote_type: RemoteType;
  employment_type: EmploymentType;
  location_restriction: string;
  salary_min: string;
  salary_max: string;
  salary_currency: string;
  salary_period: 'year' | 'month' | 'hour';
  seniority: string;
  tags: string;
  apply_url: string;
  apply_email: string;
  accepts_applications: boolean;
  expires_at: string;
}

const EMPTY_FORM: JobFormState = {
  title: '',
  description: '',
  remote_type: 'fully_remote',
  employment_type: 'full_time',
  location_restriction: 'worldwide',
  salary_min: '',
  salary_max: '',
  salary_currency: 'USD',
  salary_period: 'year',
  seniority: '',
  tags: '',
  apply_url: '',
  apply_email: '',
  accepts_applications: false,
  expires_at: '',
};

function isoToLocalInput(iso: string | null): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function localInputToIso(value: string): string | undefined {
  if (!value) return undefined;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return undefined;
  return date.toISOString();
}

function fromJob(job: Job): JobFormState {
  return {
    title: job.title,
    description: job.description,
    remote_type: job.remote_type,
    employment_type: job.employment_type,
    location_restriction: job.location_restriction,
    salary_min: job.salary?.min !== null && job.salary?.min !== undefined ? String(job.salary.min) : '',
    salary_max: job.salary?.max !== null && job.salary?.max !== undefined ? String(job.salary.max) : '',
    salary_currency: job.salary?.currency ?? 'USD',
    salary_period: job.salary?.period ?? 'year',
    seniority: job.seniority ?? '',
    tags: job.tags.join(', '),
    apply_url: job.apply_url ?? '',
    apply_email: job.apply_email ?? '',
    accepts_applications: job.accepts_applications,
    expires_at: isoToLocalInput(job.expires_at),
  };
}

export function JobFormPage() {
  const { companyId = '', jobId } = useParams();
  const isEdit = Boolean(jobId);
  const { company } = useConsoleContext();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const [form, setForm] = useState<JobFormState>(EMPTY_FORM);
  const [initialExpiresAt, setInitialExpiresAt] = useState('');
  const [initialized, setInitialized] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [saving, setSaving] = useState<'draft' | 'published' | 'save' | null>(null);

  const jobQuery = useQuery({
    queryKey: ['job', jobId],
    queryFn: () => api<Job>(`/v1/jobs/${jobId}`),
    enabled: isEdit,
  });

  useEffect(() => {
    if (isEdit && jobQuery.data && !initialized) {
      const next = fromJob(jobQuery.data);
      setForm(next);
      setInitialExpiresAt(next.expires_at);
      setInitialized(true);
    }
  }, [isEdit, jobQuery.data, initialized]);

  if (isEdit && jobQuery.isLoading) return <Spinner label="Loading job" />;
  if (isEdit && jobQuery.isError) return <Alert>{errorMessage(jobQuery.error)}</Alert>;
  const existing = isEdit ? jobQuery.data! : null;
  if (existing && existing.company_id !== companyId) {
    return <Alert>This Job does not belong to this Company.</Alert>;
  }
  const readOnly = existing?.status === 'hidden' || existing?.status === 'closed';
  const canSave = !readOnly && existing?.status !== 'closed';

  const salaryPayload = () => {
    if (form.salary_min.trim() === '' && form.salary_max.trim() === '') return null;
    return {
      min: form.salary_min.trim() === '' ? null : Number(form.salary_min),
      max: form.salary_max.trim() === '' ? null : Number(form.salary_max),
      currency: form.salary_currency.trim().toUpperCase(),
      period: form.salary_period,
    };
  };

  const basePayload = () => {
    const tags = form.tags
      .split(',')
      .map((tag) => tag.trim().toLowerCase())
      .filter((tag, index, all) => tag.length > 0 && all.indexOf(tag) === index);
    return {
      title: form.title.trim(),
      description: form.description.trim(),
      remote_type: form.remote_type,
      employment_type: form.employment_type,
      location_restriction: form.location_restriction.trim() || 'worldwide',
      salary: salaryPayload(),
      seniority: form.seniority.trim() || null,
      tags,
      accepts_applications: form.accepts_applications,
    };
  };

  const submitNew = async (status: 'draft' | 'published') => {
    setError(null);
    setSaving(status);
    try {
      const payload: JobInput = {
        ...basePayload(),
        apply_url: form.apply_url.trim() || undefined,
        apply_email: form.apply_email.trim() || undefined,
        status,
      };
      const expiresIso = localInputToIso(form.expires_at);
      if (expiresIso) payload.expires_at = expiresIso;
      const created = await api<Job>(`/v1/companies/${companyId}/jobs`, { method: 'POST', body: payload });
      await queryClient.invalidateQueries({ queryKey: ['manage-jobs', companyId] });
      notify(status === 'published' ? 'Job published' : 'Draft saved');
      navigate(`/console/${companyId}/jobs`, { state: { highlight: created.id } });
    } catch (err) {
      setError(err);
    } finally {
      setSaving(null);
    }
  };

  const submitEdit = async () => {
    if (!existing) return;
    setError(null);
    setSaving('save');
    try {
      const payload: Record<string, unknown> = {
        ...basePayload(),
        apply_url: form.apply_url.trim() || null,
        apply_email: form.apply_email.trim() || null,
      };
      if (form.expires_at !== initialExpiresAt && form.expires_at.trim() !== '') {
        const iso = localInputToIso(form.expires_at);
        if (iso) payload.expires_at = iso;
      }
      await api<Job>(`/v1/jobs/${existing.id}`, { method: 'PATCH', body: payload });
      await queryClient.invalidateQueries({ queryKey: ['manage-jobs', companyId] });
      await queryClient.invalidateQueries({ queryKey: ['job', existing.id] });
      notify('Job updated');
      navigate(`/console/${companyId}/jobs`);
    } catch (err) {
      setError(err);
    } finally {
      setSaving(null);
    }
  };

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (isEdit) void submitEdit();
    else void submitNew('published');
  };

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        title={isEdit ? 'Edit Job' : 'New Job'}
        description={isEdit ? `Editing for ${company.name}` : `Create a Job for ${company.name}.`}
        actions={existing ? <JobStatusBadge status={existing.status} /> : undefined}
      />

      {existing?.status === 'hidden' && (
        <Alert tone="warning" className="mb-4">
          This Job was hidden by an Admin and is read-only.
        </Alert>
      )}
      {existing?.status === 'closed' && (
        <Alert tone="warning" className="mb-4">
          Closed Jobs can be edited but cannot be published again.
        </Alert>
      )}

      <form onSubmit={onSubmit} className="card space-y-5 p-6">
        {error !== null && <Alert>{errorMessage(error)}</Alert>}

        <Field label="Title" htmlFor="job-title" error={fieldError(error, 'title')}>
          <Input
            id="job-title"
            value={form.title}
            onChange={(e) => setForm({ ...form, title: e.target.value })}
            maxLength={200}
            required
            disabled={existing?.status === 'hidden'}
          />
        </Field>

        <Field label="Description" htmlFor="job-description" error={fieldError(error, 'description')}>
          <Textarea
            id="job-description"
            rows={8}
            value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
            maxLength={20000}
            required
            disabled={existing?.status === 'hidden'}
          />
        </Field>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Remote type" htmlFor="job-remote-type" error={fieldError(error, 'remote_type')}>
            <Select
              id="job-remote-type"
              value={form.remote_type}
              onChange={(e) => setForm({ ...form, remote_type: e.target.value as RemoteType })}
              disabled={existing?.status === 'hidden'}
            >
              <option value="fully_remote">Fully remote</option>
              <option value="hybrid">Hybrid</option>
            </Select>
          </Field>
          <Field label="Employment type" htmlFor="job-employment-type" error={fieldError(error, 'employment_type')}>
            <Select
              id="job-employment-type"
              value={form.employment_type}
              onChange={(e) => setForm({ ...form, employment_type: e.target.value as EmploymentType })}
              disabled={existing?.status === 'hidden'}
            >
              <option value="full_time">Full-time</option>
              <option value="part_time">Part-time</option>
              <option value="contract">Contract</option>
            </Select>
          </Field>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Location restriction" htmlFor="job-location" error={fieldError(error, 'location_restriction')}>
            <Input
              id="job-location"
              value={form.location_restriction}
              onChange={(e) => setForm({ ...form, location_restriction: e.target.value })}
              maxLength={120}
              placeholder="worldwide"
              disabled={existing?.status === 'hidden'}
            />
          </Field>
          <Field label="Seniority (optional)" htmlFor="job-seniority" error={fieldError(error, 'seniority')}>
            <Input
              id="job-seniority"
              value={form.seniority}
              onChange={(e) => setForm({ ...form, seniority: e.target.value })}
              maxLength={80}
              placeholder="e.g. Senior"
              disabled={existing?.status === 'hidden'}
            />
          </Field>
        </div>

        <fieldset className="rounded-lg border border-slate-200 p-4">
          <legend className="px-1 text-sm font-medium text-slate-800">Salary (optional)</legend>
          <div className="grid gap-4 sm:grid-cols-4">
            <Field label="Minimum" htmlFor="job-salary-min" error={fieldError(error, 'salary.min')}>
              <Input
                id="job-salary-min"
                type="number"
                min={0}
                value={form.salary_min}
                onChange={(e) => setForm({ ...form, salary_min: e.target.value })}
                disabled={existing?.status === 'hidden'}
              />
            </Field>
            <Field label="Maximum" htmlFor="job-salary-max" error={fieldError(error, 'salary.max')}>
              <Input
                id="job-salary-max"
                type="number"
                min={0}
                value={form.salary_max}
                onChange={(e) => setForm({ ...form, salary_max: e.target.value })}
                disabled={existing?.status === 'hidden'}
              />
            </Field>
            <Field label="Currency" htmlFor="job-salary-currency" error={fieldError(error, 'salary.currency')}>
              <Input
                id="job-salary-currency"
                value={form.salary_currency}
                onChange={(e) => setForm({ ...form, salary_currency: e.target.value })}
                maxLength={3}
                disabled={existing?.status === 'hidden'}
              />
            </Field>
            <Field label="Period" htmlFor="job-salary-period" error={fieldError(error, 'salary.period')}>
              <Select
                id="job-salary-period"
                value={form.salary_period}
                onChange={(e) =>
                  setForm({ ...form, salary_period: e.target.value as 'year' | 'month' | 'hour' })
                }
                disabled={existing?.status === 'hidden'}
              >
                <option value="year">Per year</option>
                <option value="month">Per month</option>
                <option value="hour">Per hour</option>
              </Select>
            </Field>
          </div>
        </fieldset>

        <Field label="Tags" htmlFor="job-tags" hint="Comma-separated; stored lowercase" error={fieldError(error, 'tags')}>
          <Input
            id="job-tags"
            value={form.tags}
            onChange={(e) => setForm({ ...form, tags: e.target.value })}
            placeholder="typescript, postgresql"
            disabled={existing?.status === 'hidden'}
          />
        </Field>

        {isEdit && (
          <Field
            label="Expires at (optional)"
            htmlFor="job-expires"
            hint="Leave unchanged to keep the current expiry. Sent only when changed."
            error={fieldError(error, 'expires_at')}
          >
            <Input
              id="job-expires"
              type="datetime-local"
              value={form.expires_at}
              onChange={(e) => setForm({ ...form, expires_at: e.target.value })}
              disabled={existing?.status === 'hidden'}
            />
          </Field>
        )}

        <fieldset className="rounded-lg border border-slate-200 p-4">
          <legend className="px-1 text-sm font-medium text-slate-800">Apply target</legend>
          <div className="space-y-4">
            <label className="flex items-start gap-2 text-sm text-slate-800">
              <input
                id="job-accepts-applications"
                type="checkbox"
                className="mt-0.5 h-4 w-4 rounded border-slate-300"
                checked={form.accepts_applications}
                onChange={(e) => setForm({ ...form, accepts_applications: e.target.checked })}
                disabled={existing?.status === 'hidden'}
              />
              <span>
                Accept applications on openremote
                <span className="block text-xs text-slate-500">Candidates apply with their Candidate profile.</span>
              </span>
            </label>
            <Field label="Apply URL (optional)" htmlFor="job-apply-url" error={fieldError(error, 'apply_url')}>
              <Input
                id="job-apply-url"
                type="url"
                value={form.apply_url}
                onChange={(e) => setForm({ ...form, apply_url: e.target.value })}
                placeholder="https://"
                disabled={existing?.status === 'hidden'}
              />
            </Field>
            <Field label="Apply email (optional)" htmlFor="job-apply-email" error={fieldError(error, 'apply_email')}>
              <Input
                id="job-apply-email"
                type="email"
                value={form.apply_email}
                onChange={(e) => setForm({ ...form, apply_email: e.target.value })}
                placeholder="jobs@company.com"
                disabled={existing?.status === 'hidden'}
              />
            </Field>
            <p className="text-xs text-slate-500">
              At least one of accepts applications, apply URL or apply email is required.
            </p>
          </div>
        </fieldset>

        <div className="flex flex-wrap items-center gap-2">
          {isEdit ? (
            <Button type="submit" loading={saving === 'save'} disabled={!canSave && existing?.status === 'hidden'}>
              Save changes
            </Button>
          ) : (
            <>
              <Button type="button" variant="secondary" loading={saving === 'draft'} onClick={() => void submitNew('draft')}>
                Save as draft
              </Button>
              <Button type="submit" loading={saving === 'published'}>
                Publish
              </Button>
            </>
          )}
          <LinkButton href={`/console/${companyId}/jobs`} variant="ghost">
            Cancel
          </LinkButton>
        </div>
        {existing?.status === 'closed' && (
          <p className="text-xs text-slate-500">
            This Job is closed; saving changes keeps it closed. <Link to={`/console/${companyId}/jobs`}>Back to jobs</Link>
          </p>
        )}
      </form>
    </div>
  );
}
