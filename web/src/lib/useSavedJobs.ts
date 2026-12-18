import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api/client';
import type { Job } from '../api/types';
import { useAuth } from '../auth';

export function useSavedJobs() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ['saved-jobs'],
    queryFn: () => api<{ data: Job[] }>('/v1/me/saved-jobs'),
    enabled: Boolean(user),
  });
  const savedIds = new Set((query.data?.data ?? []).map((job) => job.id));

  const save = useMutation({
    mutationFn: (jobId: string) => api<void>(`/v1/me/saved-jobs/${jobId}`, { method: 'PUT' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['saved-jobs'] }),
  });
  const unsave = useMutation({
    mutationFn: (jobId: string) => api<void>(`/v1/me/saved-jobs/${jobId}`, { method: 'DELETE' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['saved-jobs'] }),
  });

  const toggle = async (jobId: string) => {
    if (savedIds.has(jobId)) await unsave.mutateAsync(jobId);
    else await save.mutateAsync(jobId);
  };

  return { savedIds, toggle, isPending: save.isPending || unsave.isPending, query };
}
