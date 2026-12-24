CREATE TABLE users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL,
  password_hash TEXT,
  demo_expires_at INTEGER,
  created_at INTEGER NOT NULL
) STRICT;
CREATE INDEX users_demo ON users (demo_expires_at) WHERE demo_expires_at IS NOT NULL;

-- Only the SHA-256 of a session token is stored, so a leaked table cannot be used to sign in.
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
) STRICT;
CREATE INDEX sessions_user ON sessions (user_id);
CREATE INDEX sessions_expiry ON sessions (expires_at);

CREATE TABLE workspaces (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  created_by TEXT REFERENCES users (id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL
) STRICT;
CREATE INDEX workspaces_creator ON workspaces (created_by);

CREATE TABLE memberships (
  workspace_id TEXT NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('owner', 'editor', 'viewer')),
  created_at INTEGER NOT NULL,
  PRIMARY KEY (workspace_id, user_id)
) STRICT, WITHOUT ROWID;
CREATE INDEX memberships_user ON memberships (user_id);

CREATE TABLE invites (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL CHECK (role IN ('editor', 'viewer')),
  created_by TEXT REFERENCES users (id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
) STRICT;
CREATE INDEX invites_workspace ON invites (workspace_id);

CREATE TABLE meetings (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  held_on TEXT NOT NULL CHECK (held_on GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  status TEXT NOT NULL CHECK (status IN ('new', 'reading', 'ready', 'failed')),
  status_at INTEGER NOT NULL,
  summary TEXT,
  created_by TEXT REFERENCES users (id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL
) STRICT;
CREATE INDEX meetings_list ON meetings (workspace_id, held_on DESC, id DESC);

CREATE TABLE transcript_lines (
  id INTEGER PRIMARY KEY,
  meeting_id TEXT NOT NULL REFERENCES meetings (id) ON DELETE CASCADE,
  scope TEXT NOT NULL,
  line_no INTEGER NOT NULL,
  speaker TEXT,
  body TEXT NOT NULL,
  UNIQUE (meeting_id, line_no)
) STRICT;

-- scope is the workspace ID as one searchable word, so a search only reads its own workspace.
CREATE VIRTUAL TABLE lines_fts USING fts5 (
  scope, speaker, body,
  content = 'transcript_lines',
  content_rowid = 'id',
  tokenize = "porter unicode61 remove_diacritics 2 categories 'L* N* Co Mn Mc'"
);
CREATE TRIGGER lines_added AFTER INSERT ON transcript_lines BEGIN
  INSERT INTO lines_fts (rowid, scope, speaker, body) VALUES (new.id, new.scope, new.speaker, new.body);
END;
CREATE TRIGGER lines_removed AFTER DELETE ON transcript_lines BEGIN
  INSERT INTO lines_fts (lines_fts, rowid, scope, speaker, body)
  VALUES ('delete', old.id, old.scope, old.speaker, old.body);
END;

CREATE TABLE notes (
  id TEXT PRIMARY KEY,
  meeting_id TEXT NOT NULL REFERENCES meetings (id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('decision', 'question')),
  body TEXT NOT NULL,
  line_no INTEGER NOT NULL
) STRICT;
CREATE INDEX notes_meeting ON notes (meeting_id, line_no);

CREATE TABLE tasks (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
  meeting_id TEXT REFERENCES meetings (id) ON DELETE CASCADE,
  line_no INTEGER,
  title TEXT NOT NULL,
  owner_name TEXT,
  due_on TEXT CHECK (due_on IS NULL OR due_on GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  due_text TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'doing', 'done')),
  version INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
) STRICT;
CREATE INDEX tasks_board ON tasks (workspace_id, status, due_on);
CREATE INDEX tasks_meeting ON tasks (meeting_id);

CREATE TABLE ai_usage (
  day TEXT NOT NULL,
  subject TEXT NOT NULL,
  units INTEGER NOT NULL,
  PRIMARY KEY (day, subject)
) STRICT, WITHOUT ROWID;
