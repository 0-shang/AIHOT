-- 0053: 轻量用户系统、选秀模拟保存、球迷互动评论与广告主运营数据统计表

CREATE TABLE IF NOT EXISTS users (
  id serial PRIMARY KEY,
  username text NOT NULL,
  display_name text NOT NULL,
  password_hash text NOT NULL,
  avatar_color text NOT NULL DEFAULT '#CE1141',
  role text NOT NULL DEFAULT 'user',
  last_active_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS users_username_lower_idx ON users (lower(username));

CREATE TABLE IF NOT EXISTS user_sessions (
  token_hash text PRIMARY KEY,
  user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  user_agent text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS user_sessions_user_id_idx ON user_sessions (user_id);

CREATE TABLE IF NOT EXISTS user_daily_active (
  user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  active_date date NOT NULL,
  PRIMARY KEY (user_id, active_date)
);

CREATE INDEX IF NOT EXISTS user_daily_active_date_idx ON user_daily_active (active_date);

CREATE TABLE IF NOT EXISTS draft_saves (
  id serial PRIMARY KEY,
  user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title text NOT NULL,
  sim_seeds text NOT NULL,
  summary text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS draft_saves_user_id_idx ON draft_saves (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS comments (
  id serial PRIMARY KEY,
  target_type text NOT NULL CHECK (target_type IN ('item', 'draft_sim')),
  target_id text NOT NULL,
  user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body text NOT NULL,
  likes_count integer NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'visible' CHECK (status IN ('visible', 'hidden')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS comments_target_idx ON comments (target_type, target_id, created_at DESC);

CREATE TABLE IF NOT EXISTS comment_likes (
  comment_id integer NOT NULL REFERENCES comments(id) ON DELETE CASCADE,
  user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (comment_id, user_id)
);
