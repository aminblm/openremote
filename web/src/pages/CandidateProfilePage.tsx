import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, api, errorMessage, fieldError } from '../api/client';
import type { CandidateProfile, CandidateProfileInput } from '../api/types';
import { safeReturnTo } from '../lib/format';
import { Alert, Button, Field, Input, PageHeader, Spinner, Textarea, useToast } from '../components/ui';

interface ProfileForm {
  display_name: string;
  headline: string;
  summary: string;
  skills: string;
  website_url: string;
  linkedin_url: string;
  github_url: string;
}

const EMPTY: ProfileForm = {
  display_name: '',
  headline: '',
  summary: '',
  skills: '',
  website_url: '',
  linkedin_url: '',
  github_url: '',
};

function toForm(profile: CandidateProfile): ProfileForm {
  return {
    display_name: profile.display_name,
    headline: profile.headline ?? '',
    summary: profile.summary ?? '',
    skills: profile.skills.join(', '),
    website_url: profile.website_url ?? '',
    linkedin_url: profile.linkedin_url ?? '',
    github_url: profile.github_url ?? '',
  };
}

export function CandidateProfilePage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const [form, setForm] = useState<ProfileForm>(EMPTY);
  const [initialized, setInitialized] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [saving, setSaving] = useState(false);

  const query = useQuery({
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

  useEffect(() => {
    if (query.data && !initialized) {
      setForm(toForm(query.data));
      setInitialized(true);
    } else if (query.isSuccess && !query.data && !initialized) {
      setInitialized(true);
    }
  }, [query.data, query.isSuccess, initialized]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setSaving(true);
    const skills = form.skills
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .filter((skill, index, all) => all.findIndex((s) => s.toLowerCase() === skill.toLowerCase()) === index);
    const body: CandidateProfileInput = {
      display_name: form.display_name.trim(),
      headline: form.headline.trim() || null,
      summary: form.summary.trim() || null,
      skills,
      website_url: form.website_url.trim() || null,
      linkedin_url: form.linkedin_url.trim() || null,
      github_url: form.github_url.trim() || null,
    };
    try {
      const saved = await api<CandidateProfile>('/v1/me/candidate-profile', { method: 'PUT', body });
      queryClient.setQueryData(['candidate-profile'], saved);
      notify('Candidate profile saved');
      const returnTo = searchParams.get('returnTo');
      if (returnTo) navigate(safeReturnTo(returnTo));
    } catch (err) {
      setError(err);
    } finally {
      setSaving(false);
    }
  };

  if (query.isLoading || !initialized) return <Spinner label="Loading profile" />;
  if (query.isError) return <Alert>{errorMessage(query.error)}</Alert>;
  const exists = Boolean(query.data);

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader
        title={exists ? 'Candidate profile' : 'Create your candidate profile'}
        description="Shared as a snapshot with companies when you apply through openremote."
      />
      <form onSubmit={submit} className="card space-y-4 p-6">
        {error !== null && <Alert>{errorMessage(error)}</Alert>}
        <Field label="Display name" htmlFor="profile-display-name" error={fieldError(error, 'display_name')}>
          <Input
            id="profile-display-name"
            value={form.display_name}
            onChange={(e) => setForm({ ...form, display_name: e.target.value })}
            maxLength={120}
            required
          />
        </Field>
        <Field label="Headline" htmlFor="profile-headline" error={fieldError(error, 'headline')} hint="Up to 160 characters">
          <Input
            id="profile-headline"
            value={form.headline}
            onChange={(e) => setForm({ ...form, headline: e.target.value })}
            maxLength={160}
            placeholder="e.g. Senior backend engineer"
          />
        </Field>
        <Field label="Summary" htmlFor="profile-summary" error={fieldError(error, 'summary')} hint="Up to 5000 characters">
          <Textarea
            id="profile-summary"
            rows={5}
            value={form.summary}
            onChange={(e) => setForm({ ...form, summary: e.target.value })}
            maxLength={5000}
          />
        </Field>
        <Field
          label="Skills"
          htmlFor="profile-skills"
          error={fieldError(error, 'skills')}
          hint="Comma-separated, up to 50 skills"
        >
          <Input
            id="profile-skills"
            value={form.skills}
            onChange={(e) => setForm({ ...form, skills: e.target.value })}
            placeholder="TypeScript, PostgreSQL, React"
          />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Website" htmlFor="profile-website" error={fieldError(error, 'website_url')}>
            <Input
              id="profile-website"
              type="url"
              value={form.website_url}
              onChange={(e) => setForm({ ...form, website_url: e.target.value })}
              placeholder="https://"
            />
          </Field>
          <Field label="LinkedIn" htmlFor="profile-linkedin" error={fieldError(error, 'linkedin_url')}>
            <Input
              id="profile-linkedin"
              type="url"
              value={form.linkedin_url}
              onChange={(e) => setForm({ ...form, linkedin_url: e.target.value })}
              placeholder="https://linkedin.com/in/…"
            />
          </Field>
          <Field label="GitHub" htmlFor="profile-github" error={fieldError(error, 'github_url')}>
            <Input
              id="profile-github"
              type="url"
              value={form.github_url}
              onChange={(e) => setForm({ ...form, github_url: e.target.value })}
              placeholder="https://github.com/…"
            />
          </Field>
        </div>
        <div className="flex gap-2">
          <Button type="submit" loading={saving}>
            Save profile
          </Button>
        </div>
      </form>
    </div>
  );
}
