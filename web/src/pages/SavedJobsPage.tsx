import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api, errorMessage } from '../api/client';
import type { Job } from '../api/types';
import { JobCard } from '../components/JobCard';
import { useSavedJobs } from '../lib/useSavedJobs';
import { Alert, EmptyState, PageHeader, Spinner, useToast } from '../components/ui';

export function SavedJobsPage() {
  const { savedIds, toggle } = useSavedJobs();
  const { notify } = useToast();
  const query = useQuery({
    queryKey: ['saved-jobs'],
    queryFn: () => api<{ data: Job[] }>('/v1/me/saved-jobs'),
  });

  return (
    <div>
      <PageHeader title="Saved jobs" description="Jobs you bookmarked to revisit later." />
      {query.isLoading && <Spinner label="Loading saved jobs" />}
      {query.isError && <Alert>{errorMessage(query.error)}</Alert>}
      {query.data && query.data.data.length === 0 && (
        <EmptyState title="No saved jobs yet">
          <p>
            Browse <Link to="/">remote jobs</Link> and save the ones you like.
          </p>
        </EmptyState>
      )}
      {query.data && query.data.data.length > 0 && (
        <div className="space-y-4">
          {query.data.data.map((job) => (
            <JobCard
              key={job.id}
              job={job}
              saved={savedIds.has(job.id)}
              showStatus
              onToggleSave={() => {
                void toggle(job.id).catch((error) => notify(errorMessage(error), 'error'));
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
}
