import type {
  AdminUser,
  Analytics,
  Application,
  CandidateProfile,
  Company,
  CompanyDirectoryEntry,
  Job,
  Member,
  MyCompany,
  Report,
  User,
} from '../api/types';

export const ids = {
  user: '11111111-1111-4111-8111-111111111111',
  otherUser: '22222222-2222-4222-8222-222222222222',
  admin: '33333333-3333-4333-8333-333333333333',
  company: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  otherCompany: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  job: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
  otherJob: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
  application: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
  report: 'ffffffff-ffff-4fff-8fff-ffffffffffff',
  token: '99999999-9999-4999-8999-999999999999',
} as const;

export const baseUser: User = {
  id: ids.user,
  email: 'ada@example.com',
  is_admin: false,
  email_verified: true,
  created_at: '2026-01-10T12:00:00.000Z',
};

export const adminUser: User = {
  id: ids.admin,
  email: 'admin@example.com',
  is_admin: true,
  email_verified: true,
  created_at: '2026-01-01T12:00:00.000Z',
};

export function otpChallenge(token = 'challenge-token') {
  return {
    otp_required: true,
    challenge_token: token,
    expires_at: new Date(Date.now() + 10 * 60_000).toISOString(),
  };
}

export function authResponse(user: User = baseUser) {
  return {
    user,
    tokens: {
      access_token: 'access-token',
      refresh_token: 'refresh-token',
      token_type: 'Bearer',
      expires_in: 900,
    },
  };
}

export const baseCompany: Company = {
  id: ids.company,
  name: 'Acme Remote',
  website: 'https://acme.example.com',
  logo_url: null,
  created_at: '2026-02-01T10:00:00.000Z',
  updated_at: '2026-02-01T10:00:00.000Z',
};

export const directoryEntry: CompanyDirectoryEntry = {
  ...baseCompany,
  live_job_count: 3,
};

export const myCompany: MyCompany = {
  ...baseCompany,
  role: 'owner',
};

export function makeJob(overrides: Partial<Job> = {}): Job {
  return {
    id: ids.job,
    company_id: ids.company,
    company: {
      id: ids.company,
      name: 'Acme Remote',
      website: 'https://acme.example.com',
      logo_url: null,
    },
    title: 'Senior TypeScript Engineer',
    description: 'Build a great remote job board with TypeScript and PostgreSQL.',
    remote_type: 'fully_remote',
    employment_type: 'full_time',
    apply_url: 'https://acme.example.com/apply',
    apply_email: null,
    accepts_applications: false,
    location_restriction: 'worldwide',
    salary: { min: 120000, max: 160000, currency: 'USD', period: 'year' },
    seniority: 'Senior',
    tags: ['typescript', 'postgresql'],
    status: 'published',
    featured: false,
    featured_until: null,
    expires_at: '2026-12-31T00:00:00.000Z',
    published_at: '2026-02-02T10:00:00.000Z',
    created_at: '2026-02-01T10:00:00.000Z',
    updated_at: '2026-02-02T10:00:00.000Z',
    ...overrides,
  };
}

export const candidateProfile: CandidateProfile = {
  display_name: 'Ada Lovelace',
  headline: 'Senior backend engineer',
  summary: 'I like databases and clean APIs.',
  skills: ['TypeScript', 'PostgreSQL'],
  website_url: 'https://ada.example.com',
  linkedin_url: null,
  github_url: 'https://github.com/ada',
  created_at: '2026-03-01T10:00:00.000Z',
  updated_at: '2026-03-01T10:00:00.000Z',
};

export function makeApplication(overrides: Partial<Application> = {}): Application {
  return {
    id: ids.application,
    job_id: ids.job,
    job: {
      id: ids.job,
      title: 'Senior TypeScript Engineer',
      company_id: ids.company,
      company_name: 'Acme Remote',
      status: 'published',
    },
    applicant_user_id: ids.user,
    applicant_email: 'ada@example.com',
    profile: {
      display_name: 'Ada Lovelace',
      headline: 'Senior backend engineer',
      summary: 'I like databases and clean APIs.',
      skills: ['TypeScript', 'PostgreSQL'],
      website_url: 'https://ada.example.com',
      linkedin_url: null,
      github_url: 'https://github.com/ada',
    },
    cover_letter: 'I would love to work on this.',
    status: 'submitted',
    created_at: '2026-03-02T10:00:00.000Z',
    updated_at: '2026-03-02T10:00:00.000Z',
    ...overrides,
  };
}

export const members: Member[] = [
  { user_id: ids.user, email: 'ada@example.com', role: 'owner', created_at: '2026-02-01T10:00:00.000Z' },
  { user_id: ids.otherUser, email: 'grace@example.com', role: 'member', created_at: '2026-02-05T10:00:00.000Z' },
];

export const report: Report = {
  id: ids.report,
  job_id: ids.job,
  job: {
    id: ids.job,
    title: 'Senior TypeScript Engineer',
    company_id: ids.company,
    company_name: 'Acme Remote',
    hidden: false,
  },
  reporter: { id: ids.otherUser, email: 'grace@example.com' },
  reason: 'spam',
  comment: 'Looks like a duplicate post.',
  status: 'open',
  created_at: '2026-03-03T10:00:00.000Z',
  resolved_at: null,
};

export const adminUsers: AdminUser[] = [
  { id: ids.user, email: 'ada@example.com', is_admin: false, suspended: false, created_at: '2026-01-10T12:00:00.000Z' },
  { id: ids.admin, email: 'admin@example.com', is_admin: true, suspended: false, created_at: '2026-01-01T12:00:00.000Z' },
  {
    id: ids.otherUser,
    email: 'grace@example.com',
    is_admin: false,
    suspended: true,
    created_at: '2026-01-05T12:00:00.000Z',
  },
];

export const analytics: Analytics = {
  days: 7,
  totals: { views: 120, apply_clicks: 15, applications: 3, saves: 7 },
  series: [
    { date: '2026-12-12', views: 10, apply_clicks: 1, applications: 0 },
    { date: '2026-12-13', views: 25, apply_clicks: 4, applications: 1 },
    { date: '2026-12-14', views: 30, apply_clicks: 2, applications: 1 },
    { date: '2026-12-15', views: 15, apply_clicks: 3, applications: 0 },
    { date: '2026-12-16', views: 20, apply_clicks: 2, applications: 1 },
    { date: '2026-12-17', views: 10, apply_clicks: 2, applications: 0 },
    { date: '2026-12-18', views: 10, apply_clicks: 1, applications: 0 },
  ],
  jobs: [
    {
      job_id: ids.job,
      title: 'Senior TypeScript Engineer',
      status: 'published',
      views: 120,
      apply_clicks: 15,
      applications: 3,
      saves: 7,
    },
    {
      job_id: ids.otherJob,
      title: 'Product Designer',
      status: 'closed',
      views: 40,
      apply_clicks: 2,
      applications: 0,
      saves: 1,
    },
  ],
};
