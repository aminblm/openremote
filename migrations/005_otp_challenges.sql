CREATE TABLE otp_challenges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  challenge_token_hash text NOT NULL UNIQUE,
  purpose text NOT NULL CHECK (purpose IN ('signup', 'login')),
  email text NOT NULL,
  user_id uuid REFERENCES users(id) ON DELETE CASCADE,
  password_hash text,
  code_hash text NOT NULL,
  expires_at timestamptz NOT NULL,
  attempts integer NOT NULL DEFAULT 0,
  consumed_at timestamptz,
  invalidated_at timestamptz,
  last_sent_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX otp_challenges_email_purpose_idx ON otp_challenges (lower(email), purpose);
CREATE INDEX otp_challenges_user_idx ON otp_challenges (user_id);
