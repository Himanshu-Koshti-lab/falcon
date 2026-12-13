-- Logins, as in EDS: bcrypt hashes, a lock after 5 wrong passwords in a row. viewer: read-only; admin: also pause
-- the consumer and manage logins.
CREATE TABLE app_user (
    username       varchar(32)  PRIMARY KEY,
    password_hash  varchar(72)  NOT NULL,
    role           varchar(8)   NOT NULL CHECK (role IN ('viewer', 'admin')),
    failed_logins  integer      NOT NULL DEFAULT 0,
    locked_until   timestamptz,
    created_at     timestamptz  NOT NULL DEFAULT now()
);

-- Signed-in browsers: only the SHA-256 of the cookie's token.
CREATE TABLE login_session (
    token_hash  varchar(64)  PRIMARY KEY,
    username    varchar(32)  NOT NULL REFERENCES app_user (username) ON DELETE CASCADE,
    created_at  timestamptz  NOT NULL DEFAULT now(),
    last_seen   timestamptz  NOT NULL DEFAULT now()
);
CREATE INDEX ix_login_session_user ON login_session (username);
