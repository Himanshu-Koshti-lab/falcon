-- Sign-in moves to Heimdall (OIDC): Falcon keeps no passwords. A user is a Heimdall account, keyed by its "sub"
-- (the permanent account id in the ID token), with Falcon's role for it. The old password logins and their sessions go.
DROP TABLE login_session;
DROP TABLE app_user;

CREATE TABLE app_user (
    sub            varchar(64)   PRIMARY KEY,
    role           varchar(8)    NOT NULL CHECK (role IN ('viewer', 'admin')),
    -- From the ID token at the last sign-in (Heimdall owns them; they may change there). NULL until the first one.
    username       varchar(64),
    name           varchar(128),
    email          varchar(254),
    -- What an admin typed when adding the user, to recognise the row before the first sign-in.
    note           varchar(128),
    created_at     timestamptz   NOT NULL DEFAULT now(),
    last_login_at  timestamptz
);

-- Signed-in browsers: only the SHA-256 of the cookie's token. The ID token is kept for sign-out at Heimdall
-- (id_token_hint).
CREATE TABLE login_session (
    token_hash  varchar(64)  PRIMARY KEY,
    sub         varchar(64)  NOT NULL REFERENCES app_user (sub) ON DELETE CASCADE,
    id_token    text,
    created_at  timestamptz  NOT NULL DEFAULT now(),
    last_seen   timestamptz  NOT NULL DEFAULT now()
);
CREATE INDEX ix_login_session_sub ON login_session (sub);
