import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ApiError, api, errorMessage } from '../api/client';
import type { Application, CandidateProfile, Job } from '../api/types';
import { useAuth } from '../auth';
import { formatDate, formatSalary } from '../lib/format';
import { Alert, Button, Field, LinkButton, PageHeader, Spinner, Textarea, useToast } from '../components/ui';

export function ApplyPage() {
  const { id = '' } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const { notify } = useToast();
  const [coverLetter, setCoverLetter] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [profileMissing, setProfileMissing] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const jobQuery = useQuery({
    queryKey: ['job', id],
    queryFn: () => api<Job>(`/v1/jobs/${id}`),
  });
  const profileQuery = useQuery({
    queryKey: ['candidate-profile'],
    queryFn: async () => {
      try {
        return await api<CandidateProfile>('/v1/me/candidate-profile');
      } catch (err) {
        if (err instanceof ApiError && err.status === 404) return null;
        throw err;
      }
    },
  });

  if (jobQuery.isLoading || profileQuery.isLoading) return <Spinner />;
  if (jobQuery.isError) return <Alert>{errorMessage(jobQuery.error)}</Alert>;
  if (profileQuery.isError) return <Alert>{errorMessage(profileQuery.error)}</Alert>;
  const job = jobQuery.data!;
  const profile = profileQuery.data ?? null;

  if (job.status !== 'published') {
    return (
      <div className="mx-auto max-w-2xl">
        <PageHeader title={`Apply — ${job.title}`} />
        <Alert tone="warning">
          This job is {job.status} and is no longer accepting applications.{' '}
          <Link to={`/jobs/${job.id}`}>Back to job</Link>
        </Alert>
      </div>
    );
  }
  if (!job.accepts_applications) {
    return (
      <div className="mx-auto max-w-2xl">
        <PageHeader title={`Apply — ${job.title}`} />
        <Alert tone="info">
          This job does not accept applications through openremote. <Link to={`/jobs/${job.id}`}>See how to apply</Link>.
        </Alert>
      </div>
    );
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setProfileMissing(false);
    setSubmitting(true);
    try {
      const application = await api<Application>(`/v1/jobs/${job.id}/applications`, {
        method: 'POST',
        body: { cover_letter: coverLetter.trim() ? coverLetter : undefined },
      });
      notify('Application submitted');
      navigate('/account/applications', { state: { highlight: application.id } });
    } catch (err) {
      if (err instanceof ApiError && err.status === 422 && err.problem.errors?.some((e) => e.path === 'profile')) {
        setProfileMissing(true);
      }
      setError(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader
        title={`Apply for ${job.title}`}
        description={
          <>
            {job.company.name} · {formatSalary(job.salary) ?? 'Salary not disclosed'} · posted{' '}
            {formatDate(job.published_at ?? job.created_at)}
          </>
        }
      />
      <form onSubmit={submit} className="card space-y-5 p-6">
        {error && (
          <Alert>
            {error}
            {profileMissing && (
              <>
                {' '}
                <Link to={`/account/profile?returnTo=${encodeURIComponent(`/jobs/${job.id}/apply`)}`}>
                  Complete your candidate profile
                </Link>
              </>
            )}
          </Alert>
        )}

        {profile ? (
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm">
            <h2 className="font-semibold text-slate-900">Your candidate profile</h2>
            <p className="mt-1 font-medium text-slate-800">{profile.display_name}</p>
            {profile.headline && <p className="text-slate-600">{profile.headline}</p>}
            {profile.skills.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {profile.skills.map((skill) => (
                  <span key={skill} className="rounded bg-white px-2 py-0.5 text-xs text-slate-700">
                    {skill}
                  </span>
                ))}
              </div>
            )}
            <p className="mt-3 text-xs text-slate-500">
              A snapshot of this profile is shared with the company with your application.{' '}
              <Link to={`/account/profile?returnTo=${encodeURIComponent(`/jobs/${job.id}/apply`)}`}>
                Edit profile
              </Link>
            </p>
          </div>
        ) : (
          <Alert tone="warning">
            You need a candidate profile before applying.{' '}
            <Link to={`/account/profile?returnTo=${encodeURIComponent(`/jobs/${job.id}/apply`)}`}>
              Create your candidate profile
            </Link>
          </Alert>
        )}

        <Field label="Cover letter (optional)" htmlFor="cover-letter" hint="Up to 5000 characters">
          <Textarea
            id="cover-letter"
            rows={8}
            maxLength={5000}
            value={coverLetter}
            onChange={(e) => setCoverLetter(e.target.value)}
            placeholder="Tell the company why you're a great fit"
          />
        </Field>

        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" loading={submitting} disabled={!profile}>
            Submit application
          </Button>
          <LinkButton href={`/jobs/${job.id}`} variant="secondary">
            Back to job
          </LinkButton>
        </div>
        {!user && <p className="text-xs text-slate-500">Sign in required.</p>}
      </form>
    </div>
  );
}
