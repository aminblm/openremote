import { http, HttpResponse } from 'msw';
import {
  analytics,
  authResponse,
  baseCompany,
  baseUser,
  candidateProfile,
  directoryEntry,
  makeJob,
  members,
  myCompany,
} from './fixtures';

export const api = (path: string) => `http://localhost${path}`;

export const handlers = [
  // Auth
  http.post(api('/v1/auth/refresh'), () => HttpResponse.json(authResponse())),
  http.post(api('/v1/auth/logout'), () => new HttpResponse(null, { status: 204 })),
  http.get(api('/v1/me'), () => HttpResponse.json(baseUser)),
  http.get(api('/v1/me/saved-jobs'), () => HttpResponse.json({ data: [] })),
  http.get(api('/v1/me/api-tokens'), () => HttpResponse.json({ data: [] })),
  http.get(api('/v1/me/companies'), () => HttpResponse.json({ data: [myCompany] })),
  http.get(api('/v1/me/applications'), () => HttpResponse.json({ data: [] })),
  http.get(api('/v1/me/candidate-profile'), () =>
    HttpResponse.json({ title: 'Not Found', status: 404, detail: 'Candidate profile not found' }, { status: 404 }),
  ),

  // Public discovery & directory
  http.get(api('/v1/jobs'), () =>
    HttpResponse.json({ data: [makeJob()], pagination: { total: 1, limit: 20, offset: 0 } }),
  ),
  http.get(api('/v1/jobs/:jobId/view'), () => new HttpResponse(null, { status: 204 })),
  http.get(api('/v1/jobs/:jobId/apply-click'), () => new HttpResponse(null, { status: 204 })),
  http.post(api('/v1/jobs/:jobId/view'), () => new HttpResponse(null, { status: 204 })),
  http.post(api('/v1/jobs/:jobId/apply-click'), () => new HttpResponse(null, { status: 204 })),
  http.get(api('/v1/jobs/:jobId/applications'), () => HttpResponse.json({ data: [] })),
  http.get(api('/v1/jobs/:jobId'), () => HttpResponse.json(makeJob())),
  http.get(api('/v1/companies/:companyId/manage/jobs'), () => HttpResponse.json({ data: [makeJob()] })),
  http.get(api('/v1/companies/:companyId/members'), () => HttpResponse.json({ data: members })),
  http.get(api('/v1/companies/:companyId/analytics'), () => HttpResponse.json(analytics)),
  http.get(api('/v1/companies/:companyId/jobs'), () => HttpResponse.json({ data: [makeJob()] })),
  http.get(api('/v1/companies/:companyId'), () => HttpResponse.json(baseCompany)),
  http.get(api('/v1/companies'), () =>
    HttpResponse.json({ data: [directoryEntry], pagination: { total: 1, limit: 20, offset: 0 } }),
  ),

  // Admin
  http.get(api('/v1/admin/reports'), () => HttpResponse.json({ data: [] })),
  http.get(api('/v1/admin/users'), () =>
    HttpResponse.json({ data: [], pagination: { total: 0, limit: 20, offset: 0 } }),
  ),

  // Candidate profile default helper for apply page tests
  http.put(api('/v1/me/candidate-profile'), async ({ request }) =>
    HttpResponse.json({ ...candidateProfile, ...((await request.json()) as object) }),
  ),
];
