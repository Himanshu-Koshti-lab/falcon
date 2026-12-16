-- Two ways in, one list of users:
--   kind 'password': a Falcon login, username (and optional email) + bcrypt password, locked after 5 wrong passwords;
--   kind 'heimdall': a Heimdall account, known by its "sub"; Falcon keeps no password for it.
-- Both carry a Falcon role (viewer / admin). Sessions point at the user's id, whichever way they signed in.
-- The password logins of 002 are kept (with their hashes and locks); their sessions end, so everyone signs in once.
CREATE TABLE falcon_user (
    id             uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
    kind           varchar(8)    NOT NULL CHECK (kind IN ('password', 'heimdall')),
    role           varchar(8)    NOT NULL CHECK (role IN ('viewer', 'admin')),
    -- password: the login name; heimdall: preferred_username at the last sign-in (display only).
    username       varchar(64),
    -- password: optional, may be typed instead of the username; heimdall: from the last sign-in (display only).
    email          varchar(254),
    name           varchar(128),
    password_hash  varchar(72),
    failed_logins  integer       NOT NULL DEFAULT 0,
    locked_until   timestamptz,
    sub            varchar(64)   UNIQUE,
    note           varchar(128),
    created_at     timestamptz   NOT NULL DEFAULT now(),
    last_login_at  timestamptz,
    CHECK (kind <> 'password' OR (username IS NOT NULL AND password_hash IS NOT NULL AND sub IS NULL)),
    CHECK (kind <> 'heimdall' OR (sub IS NOT NULL AND password_hash IS NULL))
);

INSERT INTO falcon_user (kind, role, username, password_hash, failed_logins, locked_until, created_at)
SELECT 'password', role, username, password_hash, failed_logins, locked_until, created_at FROM app_user;

DROP TABLE login_session;
DROP TABLE app_user;
ALTER TABLE falcon_user RENAME TO app_user;
-- Usernames and emails of password logins are unique, ignoring case.
CREATE UNIQUE INDEX ux_app_user_login ON app_user (lower(username)) WHERE kind = 'password';
CREATE UNIQUE INDEX ux_app_user_email ON app_user (lower(email)) WHERE kind = 'password' AND email IS NOT NULL;

CREATE TABLE login_session (
    token_hash  varchar(64)  PRIMARY KEY,
    user_id     uuid         NOT NULL REFERENCES app_user (id) ON DELETE CASCADE,
    -- Set for a Heimdall sign-in: sign-out at Heimdall needs it (id_token_hint).
    id_token    text,
    created_at  timestamptz  NOT NULL DEFAULT now(),
    last_seen   timestamptz  NOT NULL DEFAULT now()
);
CREATE INDEX ix_login_session_user ON login_session (user_id);
