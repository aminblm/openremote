import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronLeft, ExternalLink } from 'lucide-react';
import { api, errorMessage } from '../../api/client';
import type { Application } from '../../api/types';
import { useConsoleContext } from './ConsoleLayout';
import {
  Alert,
  Badge,
  Button,
  ConfirmDialog,
  LinkButton,
  PageHeader,
  Spinner,
  useToast,
} from '../../components/ui';
import {
  APPLICATION_STATUS_TONE,
  applicationStatusLabel,
  formatDateTime,
} from '../../lib/format';

type Action = 'rejected' | 'hired';

function ProfileLink({ label, url }: { label: string; url: string | null }) {
  if (!url) return null;
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-1 text-sm text-emerald-700"
    >
      {label}
      <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
    </a>
  );
}

export function ApplicationDetailPage() {
  const { companyId } = useConsoleContext();
  const { jobId = '', applicationId = '' } = useParams();
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const [pending, setPending] = useState<Action | null>(null);
  const [busy, setBusy] = useState(false);

  const query = useQuery({
    queryKey: ['application', applicationId],
    queryFn: () => api<Application>(`/v1/applications/${applicationId}`),
  });

  const run = async () => {
    if (!pending) return;
    setBusy(true);
    try {
      await api<Application>(`/v1/applications/${applicationId}`, {
        method: 'PATCH',
        body: { status: pending },
      });
      await queryClient.invalidateQueries({ queryKey: ['application', applicationId] });
      await queryClient.invalidateQueries({ queryKey: ['job-applications', jobId] });
      notify(pending === 'hired' ? 'Marked as hired' : 'Application rejected');
      setPending(null);
    } catch (error) {
      notify(errorMessage(error), 'error');
    } finally {
      setBusy(false);
    }
  };

  if (query.isLoading) return <Spinner label="Loading application" />;
  if (query.isError) return <Alert>{errorMessage(query.error)}</Alert>;
  const application = query.data!;
  const profile = application.profile;
  const links = [
    { label: 'Website', url: profile.website_url },
    { label: 'LinkedIn', url: profile.linkedin_url },
    { label: 'GitHub', url: profile.github_url },
  ].filter((link) => Boolean(link.url));

  return (
    <div className="mx-auto max-w-3xl">
      <Link
        to={`/console/${companyId}/jobs/${jobId}/applications`}
        className="mb-3 inline-flex items-center gap-1 text-sm text-slate-600 hover:text-slate-900"
      >
        <ChevronLeft className="h-4 w-4" aria-hidden="true" />
        Back to applicants
      </Link>
      <PageHeader
        title={profile.display_name}
        description={
          <>
            Applied to <strong>{application.job.title}</strong> on {formatDateTime(application.created_at)}
          </>
        }
        actions={
          <Badge tone={APPLICATION_STATUS_TONE[application.status]}>
            {applicationStatusLabel(application.status)}
          </Badge>
        }
      />

      <div className="card space-y-5 p-6">
        <section>
          <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Applicant</h2>
          <p className="mt-1 text-sm font-medium text-slate-900">{application.applicant_email}</p>
          {profile.headline && <p className="text-sm text-slate-600">{profile.headline}</p>}
          {links.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-3">
              {links.map((link) => (
                <ProfileLink key={link.label} label={link.label} url={link.url} />
              ))}
            </div>
          )}
        </section>

        {profile.summary && (
          <section className="border-t border-slate-100 pt-4">
            <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Summary</h2>
            <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-slate-700">{profile.summary}</p>
          </section>
        )}

        {profile.skills.length > 0 && (
          <section className="border-t border-slate-100 pt-4">
            <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Skills</h2>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {profile.skills.map((skill) => (
                <span key={skill} className="rounded-md bg-slate-100 px-2 py-0.5 text-xs text-slate-700">
                  {skill}
                </span>
              ))}
            </div>
          </section>
        )}

        <section className="border-t border-slate-100 pt-4">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Cover letter</h2>
          {application.cover_letter ? (
            <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-slate-700">{application.cover_letter}</p>
          ) : (
            <p className="mt-2 text-sm text-slate-500">No cover letter provided.</p>
          )}
        </section>

        <section className="border-t border-slate-100 pt-4 text-xs text-slate-500">
          Profile snapshot from {formatDateTime(application.created_at)} · Last updated{' '}
          {formatDateTime(application.updated_at)}
        </section>

        <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-4">
          {application.status === 'submitted' ? (
            <>
              <Button onClick={() => setPending('hired')}>Mark as hired</Button>
              <Button variant="secondary" onClick={() => setPending('rejected')}>
                Reject
              </Button>
              <span className="text-xs text-slate-500">Both decisions are final.</span>
            </>
          ) : (
            <p className="text-sm text-slate-600">
              This application is {applicationStatusLabel(application.status).toLowerCase()} and can no longer be changed.
            </p>
          )}
          <LinkButton href={`/jobs/${application.job.id}`} variant="ghost" size="sm" className="ml-auto">
            View Job
          </LinkButton>
        </div>
      </div>

      <ConfirmDialog
        open={pending !== null}
        onClose={() => setPending(null)}
        onConfirm={() => void run()}
        title={pending === 'hired' ? 'Mark applicant as hired?' : 'Reject this application?'}
        confirmLabel={pending === 'hired' ? 'Mark as hired' : 'Reject application'}
        danger={pending === 'rejected'}
        loading={busy}
      >
        {pending === 'hired' ? (
          <p>This marks {profile.display_name} as hired. The decision is final and cannot be changed later.</p>
        ) : (
          <p>This rejects {profile.display_name}'s application. The decision is final and cannot be changed later.</p>
        )}
      </ConfirmDialog>
    </div>
  );
}
