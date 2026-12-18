ALTER TABLE jobs ADD COLUMN featured_until timestamptz;

CREATE INDEX jobs_featured_until_idx ON jobs (company_id, featured_until)
  WHERE featured_until IS NOT NULL;
