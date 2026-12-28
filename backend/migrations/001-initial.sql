CREATE TABLE config (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE users (
 id TEXT PRIMARY KEY, name TEXT UNIQUE NOT NULL COLLATE NOCASE,
 password TEXT NOT NULL, role TEXT CHECK(role IN ('admin','operator','monitor')) NOT NULL,
 language TEXT NOT NULL, theme TEXT NOT NULL, disabled INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE credentials (
 hash TEXT PRIMARY KEY, user TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 scope TEXT NOT NULL CHECK(scope IN ('session','read','operate')),
 name TEXT NOT NULL, expires INTEGER NOT NULL, created INTEGER NOT NULL
);
CREATE INDEX credentials_user ON credentials(user);
CREATE TABLE audit (
 id INTEGER PRIMARY KEY, time INTEGER NOT NULL, actor TEXT NOT NULL, event TEXT NOT NULL,
 target TEXT NOT NULL, result TEXT NOT NULL
);
CREATE TABLE records (
 id TEXT PRIMARY KEY, kind TEXT NOT NULL, name TEXT NOT NULL, data TEXT NOT NULL,
 revision INTEGER NOT NULL, updated INTEGER NOT NULL, owner TEXT NOT NULL
);
CREATE INDEX records_kind ON records(kind,updated DESC);
CREATE TABLE files (
 id TEXT PRIMARY KEY, name TEXT NOT NULL, folder TEXT NOT NULL, kind TEXT NOT NULL,
 hash TEXT NOT NULL, size INTEGER NOT NULL, created INTEGER NOT NULL, used INTEGER,
 owner TEXT NOT NULL, source TEXT,
 UNIQUE(folder,name)
);
CREATE TABLE jobs (
 id TEXT PRIMARY KEY, name TEXT NOT NULL, file_id TEXT NOT NULL, hash TEXT NOT NULL,
 instructions TEXT NOT NULL, profile TEXT NOT NULL, metadata TEXT NOT NULL,
 state TEXT NOT NULL, created INTEGER NOT NULL, started INTEGER, finished INTEGER,
 duration REAL DEFAULT 0, accepted INTEGER DEFAULT 0, total INTEGER DEFAULT 0,
 error TEXT, owner TEXT NOT NULL
);
CREATE INDEX jobs_history ON jobs(created DESC);
