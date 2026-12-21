export type RemoteType = 'fully_remote' | 'hybrid';
export type EmploymentType = 'full_time' | 'part_time' | 'contract';
export type JobStatus = 'draft' | 'published' | 'expired' | 'closed' | 'hidden';
export type ApplicationStatus = 'submitted' | 'withdrawn' | 'rejected' | 'hired';
export type ReportReason = 'spam' | 'fraud' | 'offensive' | 'misleading' | 'other';

export interface User {
  id: string;
  email: string;
  is_admin: boolean;
  email_verified?: boolean;
  created_at?: string;
}

export interface AuthTokens {
  access_token: string;
  refresh_token: string;
  token_type?: string;
  expires_in?: number;
}

export interface AuthResponse {
  user: User;
  tokens: AuthTokens;
}

export interface OtpChallenge {
  otp_required: boolean;
  challenge_token: string;
  expires_at: string;
}

export interface OtpResendResponse {
  accepted: boolean;
  expires_at: string;
}

export interface Pagination {
  total: number;
  limit: number;
  offset: number;
}

export interface Salary {
  min: number | null;
  max: number | null;
  currency: string;
  period: 'year' | 'month' | 'hour';
}

export interface JobCompany {
  id: string;
  name: string;
  website?: string | null;
  logo_url?: string | null;
}

export interface Job {
  id: string;
  company_id: string;
  company: JobCompany;
  title: string;
  description: string;
  remote_type: RemoteType;
  employment_type: EmploymentType;
  apply_url: string | null;
  apply_email: string | null;
  accepts_applications: boolean;
  location_restriction: string;
  salary: Salary | null;
  seniority: string | null;
  tags: string[];
  status: JobStatus;
  featured: boolean;
  featured_until: string | null;
  expires_at: string | null;
  published_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface JobList {
  data: Job[];
  pagination: Pagination;
}

export interface Company {
  id: string;
  name: string;
  website: string | null;
  logo_url: string | null;
  created_at: string;
  updated_at: string;
}

export interface CompanyDirectoryEntry extends Company {
  live_job_count: number;
}

export interface MyCompany extends Company {
  role: 'owner' | 'member';
}

export interface JobInput {
  title: string;
  description: string;
  remote_type: RemoteType;
  employment_type: EmploymentType;
  apply_url?: string | null;
  apply_email?: string | null;
  accepts_applications?: boolean;
  location_restriction?: string;
  salary?: { min?: number | null; max?: number | null; currency: string; period: string } | null;
  seniority?: string | null;
  tags?: string[];
  status?: 'draft' | 'published';
  expires_at?: string;
}

export interface SavedJob {
  job: Job;
  saved_at?: string;
}

export interface SavedJobsResponse {
  data: Job[];
}

export interface Member {
  user_id: string;
  email: string;
  role: 'owner' | 'member';
  created_at: string;
}

export interface CandidateProfile {
  display_name: string;
  headline: string | null;
  summary: string | null;
  skills: string[];
  website_url: string | null;
  linkedin_url: string | null;
  github_url: string | null;
  created_at: string;
  updated_at: string;
}

export interface CandidateProfileInput {
  display_name: string;
  headline?: string | null;
  summary?: string | null;
  skills?: string[] | null;
  website_url?: string | null;
  linkedin_url?: string | null;
  github_url?: string | null;
}

export interface ApplicationProfile {
  display_name: string;
  headline: string | null;
  summary: string | null;
  skills: string[];
  website_url: string | null;
  linkedin_url: string | null;
  github_url: string | null;
}

export interface Application {
  id: string;
  job_id: string;
  job: {
    id: string;
    title: string;
    company_id: string;
    company_name: string;
    status: JobStatus;
  };
  applicant_user_id: string;
  applicant_email: string;
  profile: ApplicationProfile;
  cover_letter: string | null;
  status: ApplicationStatus;
  created_at: string;
  updated_at: string;
}

export interface Analytics {
  days: 7 | 30 | 90;
  totals: { views: number; apply_clicks: number; applications: number; saves: number };
  series: Array<{ date: string; views: number; apply_clicks: number; applications: number }>;
  jobs: Array<{
    job_id: string;
    title: string;
    status: JobStatus;
    views: number;
    apply_clicks: number;
    applications: number;
    saves: number;
  }>;
}

export interface Report {
  id: string;
  job_id: string;
  job: {
    id: string;
    title: string;
    company_id: string;
    company_name: string;
    hidden: boolean;
  };
  reporter: { id: string; email: string | null } | null;
  reason: ReportReason;
  comment: string | null;
  status: 'open' | 'resolved' | 'dismissed';
  created_at: string;
  resolved_at: string | null;
}

export interface AdminUser {
  id: string;
  email: string;
  is_admin: boolean;
  suspended: boolean;
  created_at: string;
}

export interface ProblemPayload {
  title?: string;
  detail?: string;
  status?: number;
  errors?: Array<{ path: string; message: string }>;
}
