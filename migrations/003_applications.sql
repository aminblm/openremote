ALTER TABLE jobs ADD COLUMN accepts_applications boolean NOT NULL DEFAULT false;

ALTER TABLE jobs DROP CONSTRAINT jobs_apply_target_chk;
ALTER TABLE jobs ADD CONSTRAINT jobs_apply_target_chk CHECK (
  apply_url IS NOT NULL OR apply_email IS NOT NULL OR accepts_applications = true
);

CREATE TABLE candidate_profiles (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  display_name text NOT NULL,
  headline text,
  summary text,
  skills text[] NOT NULL DEFAULT '{}',
  website_url text,
  linkedin_url text,
  github_url text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE applications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id uuid NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  applicant_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  applicant_email text NOT NULL,
  cover_letter text,
  profile_snapshot jsonb NOT NULL,
  status text NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted', 'withdrawn', 'rejected', 'hired')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (job_id, applicant_id)
);
CREATE INDEX applications_applicant_idx ON applications (applicant_id);
CREATE INDEX applications_job_idx ON applications (job_id);
