CREATE TABLE IF NOT EXISTS playne_challenges (
 token varchar(43) PRIMARY KEY CHECK(token ~ '^[A-Za-z0-9_-]{43}$'),
 run_id uuid NOT NULL UNIQUE REFERENCES playne_games(id) ON DELETE CASCADE,
 created_by uuid REFERENCES playne_users(id) ON DELETE CASCADE,
 browser_hash char(64) NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 revoked_at timestamptz
);
CREATE INDEX IF NOT EXISTS playne_comparison_owner ON playne_games(owner_id,game,(challenge->>'comparisonToken'),created_at) WHERE challenge->>'comparison'='true';
ALTER TABLE playne_challenges ADD COLUMN IF NOT EXISTS short_code varchar(16);
CREATE UNIQUE INDEX IF NOT EXISTS playne_challenges_short_code ON playne_challenges(short_code);

-- Count each handoff once per active invitation. Reissuing a revoked link
-- starts a new cohort. No message, recipient address or clipboard contents.
ALTER TABLE playne_challenges ADD COLUMN IF NOT EXISTS share_v2_at timestamptz;
ALTER TABLE playne_challenges ADD COLUMN IF NOT EXISTS message_copy_at timestamptz;
ALTER TABLE playne_challenges ADD COLUMN IF NOT EXISTS link_copy_at timestamptz;
ALTER TABLE playne_challenges ADD COLUMN IF NOT EXISTS native_share_at timestamptz;
CREATE TABLE IF NOT EXISTS playne_daily_invites (
 run_id uuid PRIMARY KEY REFERENCES playne_games(id) ON DELETE CASCADE,
 source_run_id uuid NOT NULL REFERENCES playne_challenges(run_id) ON DELETE CASCADE,
 issued_at timestamptz NOT NULL,
 accepted_at timestamptz NOT NULL DEFAULT now(),
 resumed boolean NOT NULL,
 CHECK (run_id <> source_run_id)
);
CREATE INDEX IF NOT EXISTS playne_daily_invites_source ON playne_daily_invites(source_run_id,issued_at);
