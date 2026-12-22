import { useEffect, useRef, useState, type FormEvent, type MouseEvent } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Bookmark, Building2, Clock, ExternalLink, Flag, Mail, MapPin } from 'lucide-react';
import { ApiError, api, errorMessage } from '../api/client';
import type { Application, Job, Report, ReportReason } from '../api/types';
import { useAuth } from '../auth';
import { FeaturedBadge, JobStatusBadge } from '../components/JobCard';
import { useSavedJobs } from '../lib/useSavedJobs';
import {
  applicationStatusLabel,
  employmentTypeLabel,
  formatDate,
  formatSalary,
  jobStatusLabel,
  remoteTypeLabel,
} from '../lib/format';
import {
  Alert,
  Badge,
  Button,
  Dialog,
  Field,
  LinkButton,
  Select,
  Spinner,
  Textarea,
  useToast,
} from '../components/ui';

const REPORT_REASONS: Array<{ value: ReportReason; label: string }> = [
  { value: 'spam', label: 'Spam' },
  { value: 'fraud', label: 'Fraud or scam' },
  { value: 'offensive', label: 'Offensive content' },
  { value: 'misleading', label: 'Misleading' },
  { value: 'other', label: 'Other' },
];

export function JobDetailPage() {
  const { id = '' } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const { notify } = useToast();
  const { savedIds, toggle } = useSavedJobs();
  const trackedRef = useRef<string | null>(null);
  const [reportOpen, setReportOpen] = useState(false);
  const [reason, setReason] = useState<ReportReason>('spam');
  const [comment, setComment] = useState('');
  const [reportError, setReportError] = useState<string | null>(null);
  const [reporting, setReporting] = useState(false);
  const [reported, setReported] = useState(false);

  const jobQuery = useQuery({
    queryKey: ['job', id],
    queryFn: () => api<Job>(`/v1/jobs/${id}`),
  });

  const myAppsQuery = useQuery({
    queryKey: ['my-applications'],
    queryFn: () => api<{ data: Application[] }>('/v1/me/applications'),
    enabled: Boolean(user),
  });

  useEffect(() => {
    if (!jobQuery.data || trackedRef.current === jobQuery.data.id) return;
    trackedRef.current = jobQuery.data.id;
    void api(`/v1/jobs/${jobQuery.data.id}/view`, { method: 'POST', keepalive: true }).catch(() => undefined);
  }, [jobQuery.data]);

  const loginFor = (target: string) => {
    navigate('/login', { state: { returnTo: target } });
  };

  const requireSignIn = (event: MouseEvent<HTMLAnchorElement>, returnTo: string) => {
    if (user) return false;
    event.preventDefault();
    loginFor(returnTo);
    return true;
  };

  if (jobQuery.isLoading) return <Spinner label="Loading job" />;
  if (jobQuery.isError) {
    return (
      <Alert>
        {jobQuery.error instanceof ApiError && jobQuery.error.status === 404
          ? 'This job could not be found or is no longer available.'
          : errorMessage(jobQuery.error)}
      </Alert>
    );
  }
  const job = jobQuery.data!;
  const salary = formatSalary(job.salary);
  const myApplication = myAppsQuery.data?.data.find((app) => app.job_id === job.id);
  const isLive = job.status === 'published';

  const onToggleSave = async () => {
    if (!user) return loginFor(location.pathname);
    try {
      await toggle(job.id);
    } catch (error) {
      notify(errorMessage(error), 'error');
    }
  };

  const beaconApplyClick = () => {
    void api(`/v1/jobs/${job.id}/apply-click`, { method: 'POST', keepalive: true }).catch(() => undefined);
  };

  const submitReport = async (event: FormEvent) => {
    event.preventDefault();
    setReportError(null);
    setReporting(true);
    try {
      await api<Report>(`/v1/jobs/${job.id}/reports`, {
        method: 'POST',
        body: { reason, comment: comment.trim() || undefined },
      });
      setReportOpen(false);
      setComment('');
      setReason('spam');
      setReported(true);
      notify('Report submitted');
    } catch (error) {
      setReportError(errorMessage(error));
    } finally {
      setReporting(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl">
      <div className="card p-6 sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <JobStatusBadge status={job.status} />
              {job.featured && <FeaturedBadge />}
              <Badge tone="sky">{remoteTypeLabel(job.remote_type)}</Badge>
              <Badge>{employmentTypeLabel(job.employment_type)}</Badge>
              {job.seniority && <Badge>{job.seniority}</Badge>}
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">{job.title}</h1>
            <Link
              to={`/companies/${job.company.id}`}
              className="mt-1 inline-flex items-center gap-1.5 text-base font-medium text-emerald-700"
            >
              <Building2 className="h-4 w-4" aria-hidden="true" />
              {job.company.name}
            </Link>
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              aria-pressed={savedIds.has(job.id)}
              onClick={() => void onToggleSave()}
            >
              <Bookmark className="h-4 w-4" fill={savedIds.has(job.id) ? 'currentColor' : 'none'} aria-hidden="true" />
              {savedIds.has(job.id) ? 'Saved' : 'Save job'}
            </Button>
            <Button
              variant="ghost"
              onClick={() => {
                if (!user) return loginFor(location.pathname);
                setReportError(null);
                setReportOpen(true);
              }}
            >
              <Flag className="h-4 w-4" aria-hidden="true" />
              Report
            </Button>
          </div>
        </div>

        {reported && (
          <Alert tone="success" className="mt-4">
            Thanks — your report has been submitted for review.
          </Alert>
        )}

        <dl className="mt-6 grid gap-4 border-y border-slate-100 py-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">Salary</dt>
            <dd className="mt-0.5 font-medium text-slate-900">{salary ?? 'Not disclosed'}</dd>
          </div>
          <div>
            <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
              <MapPin className="mr-1 inline h-3.5 w-3.5" aria-hidden="true" />
              Location
            </dt>
            <dd className="mt-0.5 font-medium text-slate-900">{job.location_restriction}</dd>
          </div>
          <div>
            <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
              <Clock className="mr-1 inline h-3.5 w-3.5" aria-hidden="true" />
              Published
            </dt>
            <dd className="mt-0.5 font-medium text-slate-900">{formatDate(job.published_at ?? job.created_at)}</dd>
          </div>
          <div>
            <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">Expires</dt>
            <dd className="mt-0.5 font-medium text-slate-900">{formatDate(job.expires_at)}</dd>
          </div>
        </dl>

        {job.status === 'expired' && (
          <Alert tone="warning" className="mt-4">
            This job has expired and is no longer accepting applications.
          </Alert>
        )}
        {job.status === 'closed' && (
          <Alert tone="warning" className="mt-4">
            This job is closed and is no longer accepting applications.
          </Alert>
        )}
        {job.status === 'published' && !job.accepts_applications && !job.apply_url && !job.apply_email && (
          <Alert tone="info" className="mt-4">
            This job has no active apply target.
          </Alert>
        )}

        <div className="mt-6 whitespace-pre-wrap text-sm leading-6 text-slate-700">{job.description}</div>

        {job.tags.length > 0 && (
          <div className="mt-6 flex flex-wrap gap-1.5">
            {job.tags.map((tag) => (
              <span key={tag} className="rounded-md bg-slate-100 px-2 py-0.5 text-xs text-slate-600">
                {tag}
              </span>
            ))}
          </div>
        )}

        <div className="mt-8 flex flex-col gap-3 border-t border-slate-100 pt-6 sm:flex-row sm:items-center">
          {job.accepts_applications && isLive && !myApplication && (
            <LinkButton
              href={`/jobs/${job.id}/apply`}
              variant="primary"
              onClick={(event) => requireSignIn(event, `/jobs/${job.id}/apply`)}
            >
              Apply now
            </LinkButton>
          )}
          {myApplication && (
            <Alert tone="info" className="flex-1">
              You applied on {formatDate(myApplication.created_at)} — status:{' '}
              <strong>{applicationStatusLabel(myApplication.status)}</strong>.{' '}
              <Link to="/account/applications">View my applications</Link>
            </Alert>
          )}
          {job.apply_url && (
            <LinkButton
              href={job.apply_url}
              target="_blank"
              rel="noopener noreferrer"
              variant={job.accepts_applications && isLive ? 'secondary' : 'primary'}
              onClick={(event) => {
                if (requireSignIn(event, `/jobs/${job.id}`)) return;
                beaconApplyClick();
              }}
            >
              <ExternalLink className="h-4 w-4" aria-hidden="true" />
              Apply on company site
            </LinkButton>
          )}
          {job.apply_email && (
            <LinkButton
              href={`mailto:${job.apply_email}`}
              variant="secondary"
              onClick={(event) => {
                if (requireSignIn(event, `/jobs/${job.id}`)) return;
                beaconApplyClick();
              }}
            >
              <Mail className="h-4 w-4" aria-hidden="true" />
              Apply by email
            </LinkButton>
          )}
        </div>
        {!user && isLive && (job.accepts_applications || job.apply_url || job.apply_email) && (
          <p className="mt-3 text-xs text-slate-500">Sign in to apply.</p>
        )}
        {job.accepts_applications && isLive && !myApplication && (
          <p className="mt-3 text-xs text-slate-500">Applications are handled through openremote.</p>
        )}
        {job.status === 'published' && !job.accepts_applications && (
          <p className="mt-3 text-xs text-slate-500">
            {jobStatusLabel(job.status)} — applying happens on the company's side.
          </p>
        )}
      </div>

      <Dialog open={reportOpen} onClose={() => setReportOpen(false)} title="Report this job">
        <form onSubmit={submitReport} className="space-y-4">
          {reportError && <Alert>{reportError}</Alert>}
          <Field label="Reason" htmlFor="report-reason">
            <Select
              id="report-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value as ReportReason)}
            >
              {REPORT_REASONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Comment (optional)" htmlFor="report-comment" hint="Up to 1000 characters">
            <Textarea
              id="report-comment"
              rows={4}
              maxLength={1000}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
            />
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setReportOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={reporting}>
              Submit report
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
