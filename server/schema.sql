BEGIN;
CREATE TABLE IF NOT EXISTS playne_users (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), nickname varchar(40) NOT NULL,
 nickname_confirmed boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS playne_identities (
 provider text NOT NULL CHECK(provider='yandex'), subject text NOT NULL,
 user_id uuid NOT NULL REFERENCES playne_users(id) ON DELETE CASCADE,
 PRIMARY KEY(provider,subject)
);
ALTER TABLE playne_identities ADD COLUMN IF NOT EXISTS provider_email text;
ALTER TABLE playne_identities ADD COLUMN IF NOT EXISTS email_received_at timestamptz;
CREATE TABLE IF NOT EXISTS playne_auth_sessions (
 token_hash char(64) PRIMARY KEY, user_id uuid NOT NULL REFERENCES playne_users(id) ON DELETE CASCADE,
 expires_at timestamptz NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS playne_oauth_states (
 state_hash char(64) PRIMARY KEY, browser_hash char(64) NOT NULL, verifier text NOT NULL,
 return_path text NOT NULL, expires_at timestamptz NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
-- Transient links keep credentials and identity out of the analytics rows.
ALTER TABLE playne_oauth_states ADD COLUMN IF NOT EXISTS attempt_id uuid;
ALTER TABLE playne_auth_sessions ADD COLUMN IF NOT EXISTS attempt_id uuid;
CREATE TABLE IF NOT EXISTS playne_login_attempts (
 id uuid PRIMARY KEY, created_at timestamptz NOT NULL DEFAULT now(),
 surface text NOT NULL, game text NOT NULL, viewport text NOT NULL,
 opt_in boolean NOT NULL, requested boolean NOT NULL,
 returned_at timestamptz, signed_at timestamptz, confirmed_at timestamptz,
 result text, issue text, new_account boolean
);
CREATE INDEX IF NOT EXISTS playne_login_age ON playne_login_attempts(created_at);
-- Unmatched returns must never count as starts or invalidate a genuine login.
CREATE TABLE IF NOT EXISTS playne_login_unmatched (
 day date NOT NULL DEFAULT CURRENT_DATE, reason text NOT NULL,
 n integer NOT NULL DEFAULT 1, PRIMARY KEY(day, reason)
);
-- У каждой трассы свой зачёт по времени, отдельно от рейтинга по очкам.
CREATE TABLE IF NOT EXISTS playne_race_runs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 version integer NOT NULL,
 owner_id uuid REFERENCES playne_users(id) ON DELETE CASCADE,
 browser_hash char(64) NOT NULL,
 started_at timestamptz NOT NULL DEFAULT now(),
 completed_at timestamptz,
 elapsed_ms integer CHECK (elapsed_ms BETWEEN 30000 AND 300000),
 place smallint CHECK (place BETWEEN 1 AND 4),
 peak_kmh smallint CHECK (peak_kmh BETWEEN 0 AND 500),
 frames bytea,
 CHECK (num_nonnulls(completed_at,elapsed_ms,place,peak_kmh,frames) IN (0,5))
);
-- Машина 0 сохраняет старые зимние повторы и их физику.
ALTER TABLE playne_race_runs ADD COLUMN IF NOT EXISTS vehicle smallint NOT NULL DEFAULT 0
 CHECK (vehicle BETWEEN 0 AND 10);
-- Ссылка указывает на выбранный заезд, даже если позже изменился рекорд.
ALTER TABLE playne_race_runs ADD COLUMN IF NOT EXISTS challenge_id uuid;
-- Состав фиксируется на старте. NULL обозначает старый клиент без подбора.
ALTER TABLE playne_race_runs ADD COLUMN IF NOT EXISTS rival_ids uuid[]
 CHECK (cardinality(rival_ids) <= 3);
CREATE UNIQUE INDEX IF NOT EXISTS playne_race_challenge
 ON playne_race_runs(challenge_id) WHERE challenge_id IS NOT NULL;
ALTER TABLE playne_race_runs ADD COLUMN IF NOT EXISTS challenge_code varchar(12);
CREATE UNIQUE INDEX IF NOT EXISTS playne_race_challenge_code
 ON playne_race_runs(challenge_code) WHERE challenge_code IS NOT NULL;
CREATE INDEX IF NOT EXISTS playne_race_best
 ON playne_race_runs(version,owner_id,elapsed_ms,completed_at,id)
 WHERE owner_id IS NOT NULL AND completed_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS playne_race_history
 ON playne_race_runs(owner_id,version,completed_at DESC,id)
 WHERE owner_id IS NOT NULL AND completed_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS playne_race_expiry
 ON playne_race_runs(started_at) WHERE owner_id IS NULL OR completed_at IS NULL;
-- Гран-при и кольцевые гонки. Положение на трассе, время и шины
-- восстанавливает сервер из ввода игрока с фиксированным шагом 60 Гц.
CREATE TABLE IF NOT EXISTS playne_gp_runs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 version integer NOT NULL,
 board varchar(80) NOT NULL,
 setup jsonb NOT NULL,
 vehicle smallint NOT NULL CHECK (vehicle BETWEEN 1 AND 21),
 owner_id uuid REFERENCES playne_users(id) ON DELETE CASCADE,
 browser_hash char(64) NOT NULL,
 rival_ids uuid[] NOT NULL DEFAULT '{}' CHECK (cardinality(rival_ids) <= 10),
 started_at timestamptz NOT NULL DEFAULT now(),
 completed_at timestamptz,
 elapsed_ms integer CHECK (elapsed_ms BETWEEN 30000 AND 10800000),
 best_lap integer CHECK (best_lap BETWEEN 30000 AND 10800000),
 place smallint CHECK (place BETWEEN 1 AND 11),
 peak_kmh smallint CHECK (peak_kmh BETWEEN 0 AND 500),
 stops smallint CHECK (stops BETWEEN 0 AND 78),
 frames bytea,
 challenge_id uuid UNIQUE,
 challenge_code varchar(12) UNIQUE,
 CHECK (num_nonnulls(completed_at,elapsed_ms,best_lap,place,peak_kmh,stops,frames) IN (0,7))
);
CREATE INDEX IF NOT EXISTS playne_gp_best
 ON playne_gp_runs(board,owner_id,elapsed_ms,completed_at,id)
 WHERE owner_id IS NOT NULL AND completed_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS playne_gp_expiry ON playne_gp_runs(started_at)
 WHERE owner_id IS NULL OR completed_at IS NULL;
CREATE TABLE IF NOT EXISTS playne_games (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), browser_hash char(64) NOT NULL,
 owner_id uuid REFERENCES playne_users(id) ON DELETE CASCADE,
 game text NOT NULL CHECK(game IN('naglaz','circle','colorfle','geo','pressure','line','flash','rotate','slide','dispatch','flow','perception','malokto')),
 version integer NOT NULL DEFAULT 1, challenge jsonb NOT NULL, answers jsonb NOT NULL DEFAULT '[]',
 score_units integer, completed_at timestamptz, published_at timestamptz,
 expires_at timestamptz NOT NULL DEFAULT now()+interval '24 hours', created_at timestamptz NOT NULL DEFAULT now(),
 CHECK(score_units IS NULL OR score_units BETWEEN 0 AND 5000),
 CHECK(published_at IS NULL OR (completed_at IS NOT NULL AND owner_id IS NOT NULL AND score_units IS NOT NULL))
);
ALTER TABLE playne_games DROP CONSTRAINT IF EXISTS playne_games_game_check;
ALTER TABLE playne_games ADD CONSTRAINT playne_games_game_check CHECK(game IN('naglaz','circle','colorfle','geo','pressure','line','flash','rotate','slide','dispatch','flow','perception','malokto'));
ALTER TABLE playne_games ADD COLUMN IF NOT EXISTS mode text NOT NULL DEFAULT 'classic';
CREATE TABLE IF NOT EXISTS playne_geo_daily_packs (
 day date PRIMARY KEY, places jsonb NOT NULL
);
ALTER TABLE playne_geo_daily_packs ADD COLUMN IF NOT EXISTS speed_scoring boolean NOT NULL DEFAULT false;
CREATE TABLE IF NOT EXISTS playne_perception_daily_packs (
 day date PRIMARY KEY, version integer NOT NULL DEFAULT 1, tasks jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS playne_perception_daily_browser
 ON playne_games ((challenge->>'day'),browser_hash)
 WHERE game='perception' AND mode='daily' AND owner_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS playne_perception_daily_owner
 ON playne_games ((challenge->>'day'),owner_id)
 WHERE game='perception' AND mode='daily' AND owner_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS playne_malokto_daily_packs (
 day date PRIMARY KEY, tasks jsonb NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS playne_malokto_daily_browser
 ON playne_games ((challenge->>'day'),browser_hash)
 WHERE game='malokto' AND mode='daily' AND owner_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS playne_malokto_daily_owner
 ON playne_games ((challenge->>'day'),owner_id)
 WHERE game='malokto' AND mode='daily' AND owner_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS playne_malokto_daily_completed
 ON playne_games ((challenge->>'day'),version,score_units)
 WHERE game='malokto' AND mode='daily' AND completed_at IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS playne_geo_daily_browser
 ON playne_games ((challenge->>'day'),browser_hash)
 WHERE game='geo' AND mode='daily' AND owner_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS playne_geo_daily_owner
 ON playne_games ((challenge->>'day'),owner_id)
 WHERE game='geo' AND mode='daily' AND owner_id IS NOT NULL;
ALTER TABLE playne_games DROP CONSTRAINT IF EXISTS playne_games_score_units_check;
ALTER TABLE playne_games ADD CONSTRAINT playne_games_score_units_check CHECK(score_units IS NULL OR score_units BETWEEN 0 AND 250000);
CREATE INDEX IF NOT EXISTS playne_games_modes ON playne_games(game,version,mode,score_units DESC,completed_at) WHERE published_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS playne_games_leaderboard ON playne_games(game,version,score_units DESC,completed_at) WHERE published_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS playne_games_owner ON playne_games(owner_id,completed_at DESC) WHERE published_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS playne_completed_activity ON playne_games(owner_id,completed_at DESC) WHERE completed_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS playne_games_expiry ON playne_games(expires_at) WHERE published_at IS NULL;
-- One bounded diagnostic snapshot per round. Keep abandoned rounds countable
-- after ephemeral games expire, without retaining a player or browser identifier.
CREATE TABLE IF NOT EXISTS playne_geo_steps (
 run_id uuid REFERENCES playne_games(id) ON DELETE SET NULL,
 round smallint NOT NULL CHECK (round BETWEEN 1 AND 5),
 mode text NOT NULL, player text NOT NULL, viewport text NOT NULL,
 stage text NOT NULL, steps text[] NOT NULL, flags text[] NOT NULL,
 reason text, problem text, location_key text,
 elapsed_ms integer NOT NULL, load_ms integer, longest_stage text, longest_ms integer,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(run_id, round)
);
CREATE INDEX IF NOT EXISTS playne_geo_steps_created ON playne_geo_steps(created_at);
CREATE TABLE IF NOT EXISTS playne_pressure_results (
 run_id uuid PRIMARY KEY REFERENCES playne_games(id) ON DELETE CASCADE,
 created_at timestamptz NOT NULL DEFAULT now(),
 viewport text NOT NULL CHECK (viewport IN ('compact','wide')),
 guest boolean NOT NULL,
 clicked_at timestamptz, confirmed_at timestamptz,
 next_id uuid REFERENCES playne_games(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS playne_pressure_results_created ON playne_pressure_results(created_at);
CREATE INDEX IF NOT EXISTS playne_pressure_results_next ON playne_pressure_results(next_id) WHERE next_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS playne_sessions_expiry ON playne_auth_sessions(expires_at);
CREATE TABLE IF NOT EXISTS playne_color_score_backups (
 game_id uuid PRIMARY KEY REFERENCES playne_games(id) ON DELETE CASCADE,
 version integer NOT NULL, answers jsonb NOT NULL, score_units integer,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS playne_guest_trials (
 browser_hash char(64) NOT NULL, game text NOT NULL CHECK(game IN('naglaz','circle','colorfle','geo','pressure','line','flash','rotate','slide','dispatch','flow','perception','malokto')),
 run_id uuid REFERENCES playne_games(id) ON DELETE SET NULL,
 consumed_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(browser_hash,game)
);
ALTER TABLE playne_guest_trials DROP CONSTRAINT IF EXISTS playne_guest_trials_game_check;
ALTER TABLE playne_guest_trials ADD CONSTRAINT playne_guest_trials_game_check
 CHECK(game IN('naglaz','circle','colorfle','geo','pressure','line','flash','rotate','slide','dispatch','flow','perception','malokto'));
CREATE INDEX IF NOT EXISTS playne_flow_progress ON playne_games(owner_id,(challenge->>'kind'),(challenge->>'key'),score_units DESC) WHERE game='flow' AND completed_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS playne_flow_daily ON playne_games((challenge->>'key'),score_units DESC,owner_id) WHERE game='flow' AND mode='classic' AND completed_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS playne_guest_trials_run ON playne_guest_trials(run_id);
ALTER TABLE playne_guest_trials DROP CONSTRAINT IF EXISTS playne_guest_trials_game_check;
ALTER TABLE playne_guest_trials ADD CONSTRAINT playne_guest_trials_game_check CHECK(game IN('naglaz','circle','colorfle','geo','pressure','line','flash','rotate','slide','dispatch','flow','perception','malokto'));
CREATE TABLE IF NOT EXISTS playne_line_days (
 day date NOT NULL, browser_hash char(64) NOT NULL,
 owner_id uuid REFERENCES playne_users(id) ON DELETE SET NULL,
 run_id uuid REFERENCES playne_games(id) ON DELETE SET NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(day,browser_hash)
);
CREATE UNIQUE INDEX IF NOT EXISTS playne_line_one_daily_account ON playne_line_days(day,owner_id) WHERE owner_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS playne_line_days_run ON playne_line_days(run_id);
CREATE TABLE IF NOT EXISTS playne_brain_packs (
 day date NOT NULL, game text NOT NULL CHECK(game IN('flash','rotate','slide','dispatch')),
 version integer NOT NULL CHECK(version=1), challenge jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(day,game,version)
);
CREATE TABLE IF NOT EXISTS playne_brain_days (
 day date NOT NULL, game text NOT NULL CHECK(game IN('flash','rotate','slide','dispatch')),
 browser_hash char(64) NOT NULL, owner_id uuid REFERENCES playne_users(id) ON DELETE SET NULL,
 run_id uuid REFERENCES playne_games(id) ON DELETE SET NULL,
 created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(day,game,browser_hash)
);
CREATE UNIQUE INDEX IF NOT EXISTS playne_brain_one_daily_account ON playne_brain_days(day,game,owner_id) WHERE owner_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS playne_brain_days_run ON playne_brain_days(run_id);
CREATE INDEX IF NOT EXISTS playne_brain_completed_history ON playne_games(owner_id,completed_at DESC) WHERE game IN('flash','rotate','slide','dispatch') AND completed_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS playne_brain_private_history ON playne_games(owner_id,created_at DESC) WHERE game IN('flash','rotate','slide','dispatch');
ALTER TABLE playne_oauth_states ADD COLUMN IF NOT EXISTS email_opt_in boolean NOT NULL DEFAULT false;
ALTER TABLE playne_oauth_states ADD COLUMN IF NOT EXISTS email_consent_version text;
ALTER TABLE playne_oauth_states ADD COLUMN IF NOT EXISTS email_signup_origin text;
CREATE TABLE IF NOT EXISTS playne_email_contacts (
 user_id uuid PRIMARY KEY REFERENCES playne_users(id) ON DELETE CASCADE,
 email text, verified_at timestamptz, enabled boolean NOT NULL DEFAULT false,
 consent_at timestamptz, consent_version text, consent_source text,
 generation uuid NOT NULL DEFAULT gen_random_uuid(), requested_at timestamptz,
 variant text NOT NULL CHECK(variant IN('A','B','C')),
 experiment text NOT NULL DEFAULT 'rank-email-design-v1',
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 CHECK(NOT enabled OR (email IS NOT NULL AND verified_at IS NOT NULL AND consent_at IS NOT NULL))
);
ALTER TABLE playne_email_contacts ADD COLUMN IF NOT EXISTS provider_unsubscribed boolean NOT NULL DEFAULT false;
ALTER TABLE playne_email_contacts ADD COLUMN IF NOT EXISTS signup_origin text;
CREATE UNIQUE INDEX IF NOT EXISTS playne_email_one_address ON playne_email_contacts(lower(email)) WHERE email IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS playne_email_generation ON playne_email_contacts(generation);
CREATE TABLE IF NOT EXISTS playne_email_consents (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 user_id uuid NOT NULL REFERENCES playne_users(id) ON DELETE CASCADE,
 action text NOT NULL, version text NOT NULL, source text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE playne_email_consents ADD COLUMN IF NOT EXISTS signup_origin text;
CREATE TABLE IF NOT EXISTS playne_email_suppressions (
 address_hash char(64) PRIMARY KEY, reason text NOT NULL,
 expires_at timestamptz NOT NULL DEFAULT now()+interval '180 days'
);
CREATE TABLE IF NOT EXISTS playne_email_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id uuid NOT NULL REFERENCES playne_users(id) ON DELETE CASCADE,
 cause_id uuid NOT NULL REFERENCES playne_games(id) ON DELETE CASCADE,
 game text NOT NULL, mode text NOT NULL, version integer NOT NULL,
 old_place integer NOT NULL, new_place integer NOT NULL,
 score_units integer NOT NULL, opponent_units integer NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(), handled_at timestamptz,
 UNIQUE(user_id,cause_id,game,mode,version)
);
CREATE INDEX IF NOT EXISTS playne_email_event_queue ON playne_email_events(user_id,created_at) WHERE handled_at IS NULL;
CREATE TABLE IF NOT EXISTS playne_email_outbox (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id uuid NOT NULL REFERENCES playne_users(id) ON DELETE CASCADE,
 generation uuid NOT NULL, kind text NOT NULL CHECK(kind IN('verify','rank')),
 variant text NOT NULL CHECK(variant IN('A','B','C')), experiment text NOT NULL,
 event_ids uuid[] NOT NULL DEFAULT '{}', payload jsonb NOT NULL,
 status text NOT NULL DEFAULT 'pending' CHECK(status IN('pending','sending','accepted','uncertain','cancelled','failed')),
 attempts integer NOT NULL DEFAULT 0, available_at timestamptz NOT NULL DEFAULT now(),
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 submitted_at timestamptz, provider_job text, delivered_at timestamptz,
 raw_click_at timestamptz, visited_at timestamptz, game_started_at timestamptz,
 game_completed_at timestamptz, unsubscribed_at timestamptz, complaint_at timestamptz,
 failure_code text
);
CREATE UNIQUE INDEX IF NOT EXISTS playne_email_one_pending ON playne_email_outbox(user_id,kind) WHERE status IN('pending','sending','uncertain');
ALTER TABLE playne_email_outbox ADD COLUMN IF NOT EXISTS opened_at timestamptz;
ALTER TABLE playne_email_outbox ADD COLUMN IF NOT EXISTS provider_clicked_at timestamptz;
CREATE INDEX IF NOT EXISTS playne_email_pending ON playne_email_outbox(available_at) WHERE status='pending';
CREATE INDEX IF NOT EXISTS playne_email_frequency ON playne_email_outbox(user_id,submitted_at) WHERE kind='rank' AND submitted_at IS NOT NULL;
CREATE TABLE IF NOT EXISTS playne_email_callbacks (
 digest char(64) PRIMARY KEY, created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE playne_games ADD COLUMN IF NOT EXISTS email_origin uuid REFERENCES playne_email_outbox(id) ON DELETE SET NULL;
-- challenges
CREATE TABLE IF NOT EXISTS playne_challenges (
 token varchar(43) PRIMARY KEY CHECK(token ~ '^[A-Za-z0-9_-]{43}$'),
 run_id uuid NOT NULL UNIQUE REFERENCES playne_games(id) ON DELETE CASCADE,
 created_by uuid REFERENCES playne_users(id) ON DELETE CASCADE,
 browser_hash char(64) NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 revoked_at timestamptz
);

-- reminders
-- Existing subscribers keep their original rank-only purpose. A general scope is
-- written only after a new explicit consent, never inferred from enabled=true.
ALTER TABLE playne_email_contacts ADD COLUMN IF NOT EXISTS purpose text NOT NULL DEFAULT 'rank' CHECK(purpose IN('rank','general'));
ALTER TABLE playne_email_contacts ADD COLUMN IF NOT EXISTS reminders_enabled boolean NOT NULL DEFAULT false;
ALTER TABLE playne_email_contacts ADD COLUMN IF NOT EXISTS reminder_days smallint[] NOT NULL DEFAULT ARRAY[1,3,5]::smallint[];
ALTER TABLE playne_email_contacts ADD COLUMN IF NOT EXISTS reminder_time text NOT NULL DEFAULT '19:00';
ALTER TABLE playne_email_outbox DROP CONSTRAINT IF EXISTS playne_email_outbox_kind_check;
ALTER TABLE playne_email_outbox ADD CONSTRAINT playne_email_outbox_kind_check CHECK(kind IN('verify','rank','reminder','streak'));
ALTER TABLE playne_email_outbox ADD COLUMN IF NOT EXISTS reminder_day date;
CREATE UNIQUE INDEX IF NOT EXISTS playne_email_one_reminder_day ON playne_email_outbox(user_id,reminder_day) WHERE kind='reminder';
CREATE UNIQUE INDEX IF NOT EXISTS playne_email_one_streak_day ON playne_email_outbox(user_id,reminder_day) WHERE kind='streak';
CREATE INDEX IF NOT EXISTS playne_email_marketing_frequency ON playne_email_outbox(user_id,submitted_at DESC) WHERE kind IN('rank','reminder') AND submitted_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS playne_email_streak_frequency ON playne_email_outbox(user_id,submitted_at DESC) WHERE kind='streak' AND submitted_at IS NOT NULL;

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

-- First observed entry, not a browsing log. No URL, referrer, campaign ID or free text.
CREATE INDEX IF NOT EXISTS playne_completed_browser ON playne_games(browser_hash,completed_at,id)
 WHERE completed_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS playne_race_completed_browser ON playne_race_runs(browser_hash,completed_at)
 WHERE completed_at IS NOT NULL;
CREATE TABLE IF NOT EXISTS playne_entries (
 browser_hash char(64) PRIMARY KEY,
 channel text NOT NULL CHECK(channel IN ('search','paid','direct','social','referral','challenge','email','unknown')),
 landing text NOT NULL CHECK(landing IN ('home','naglaz','circle','colorfle','pressure','geo','route','line','flow','malokto','perception','race','brain','flash','rotate','slide','dispatch','guides','leaderboard','account','other')),
 viewport text NOT NULL CHECK(viewport IN ('compact','wide')),
 created_at timestamptz NOT NULL DEFAULT now(),
 returning_player boolean NOT NULL, owner_traffic boolean NOT NULL DEFAULT false,
 signed_at timestamptz, first_game text, first_at timestamptz, returned_at timestamptz
);
ALTER TABLE playne_entries ADD COLUMN IF NOT EXISTS search_engine text
 CHECK(search_engine IS NULL OR (search_engine IN ('google','yandex','other','unknown') AND channel='search'));
ALTER TABLE playne_entries ADD COLUMN IF NOT EXISTS search_guide text
 CHECK(search_guide IS NULL OR (search_guide IN ('colorfle','naglaz','malokto') AND channel='search' AND landing='guides'));
CREATE INDEX IF NOT EXISTS playne_entries_created ON playne_entries(created_at);
-- One activation of the home grid card. Keep started_at even when an
-- abandoned game expires. Completed games outlive the 90-day report.
CREATE TABLE IF NOT EXISTS playne_grid_home (
 visit_id uuid PRIMARY KEY,
 browser_hash char(64) NOT NULL,
 owner_id uuid REFERENCES playne_users(id) ON DELETE CASCADE,
 viewport text NOT NULL CHECK(viewport IN ('compact','wide')),
 clicked_at timestamptz NOT NULL DEFAULT now(),
 opened_at timestamptz,
 started_at timestamptz,
 run_id uuid UNIQUE REFERENCES playne_games(id) ON DELETE SET NULL,
 CHECK(started_at IS NULL OR opened_at IS NOT NULL),
 CHECK(run_id IS NULL OR started_at IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS playne_grid_home_clicked ON playne_grid_home(clicked_at);
-- A visit may have restarts or change course. Guest replays expire after
-- 24 hours, so keep small milestone records independent of the replay data.
CREATE TABLE IF NOT EXISTS playne_race_home (
 visit_id uuid PRIMARY KEY,
 browser_hash char(64) NOT NULL,
 owner_id uuid REFERENCES playne_users(id) ON DELETE CASCADE,
 viewport text NOT NULL CHECK(viewport IN ('compact','wide')),
 clicked_at timestamptz NOT NULL DEFAULT now(),
 opened_at timestamptz,
 ready_at timestamptz,
 CHECK(ready_at IS NULL OR opened_at IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS playne_race_home_clicked ON playne_race_home(clicked_at);
CREATE TABLE IF NOT EXISTS playne_race_home_runs (
 run_id uuid PRIMARY KEY,
 visit_id uuid NOT NULL REFERENCES playne_race_home(visit_id) ON DELETE CASCADE,
 track text NOT NULL CHECK(track IN ('city','snow')),
 started_at timestamptz,
 finished_at timestamptz,
 verified_at timestamptz,
 CHECK(finished_at IS NULL OR started_at IS NOT NULL),
 CHECK(verified_at IS NULL OR finished_at IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS playne_race_home_visit ON playne_race_home_runs(visit_id);
-- The second confirmed result is the unit of allocation, not an impression.
CREATE TABLE IF NOT EXISTS playne_route_plan (
 name text PRIMARY KEY, started_at timestamptz NOT NULL DEFAULT now(),
 closed_at timestamptz, final_report jsonb
);
INSERT INTO playne_route_plan(name) VALUES ('route_v1') ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS playne_route_test (
 browser_hash char(64) PRIMARY KEY,
 run_id uuid NOT NULL UNIQUE REFERENCES playne_games(id) ON DELETE CASCADE,
 arm char(1) NOT NULL CHECK (arm IN ('A','B')),
 day date NOT NULL, assigned_at timestamptz NOT NULL DEFAULT now(),
 was_guest boolean NOT NULL, already_done boolean NOT NULL,
 result_at timestamptz, viewed_at timestamptz, clicked_at timestamptz,
 signed_at timestamptz, route_started_at timestamptz, route_error boolean NOT NULL DEFAULT false,
 CHECK (arm='B' OR (viewed_at IS NULL AND clicked_at IS NULL))
);
CREATE INDEX IF NOT EXISTS playne_route_test_day ON playne_route_test(day);
-- NULL means an assignment from before cards became personalised.
ALTER TABLE playne_route_test ADD COLUMN IF NOT EXISTS suggestion text;
COMMIT;
