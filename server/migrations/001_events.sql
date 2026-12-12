-- Every event Falcon received from ERS, in the registration's shape (only the fields it was approved for).
CREATE TABLE events (
    id           bigserial    PRIMARY KEY,
    event        text         NOT NULL,              -- card-swipe
    version      int,                                -- the version the record was written with (ers-version header)
    producer     text,                               -- ers-producer header; null when written without ERS
    kafka_partition int       NOT NULL,
    kafka_offset bigint       NOT NULL,
    event_time   timestamptz,                        -- the Kafka record timestamp
    received_at  timestamptz  NOT NULL DEFAULT now(),
    malformed    boolean      NOT NULL DEFAULT false,
    data         jsonb,                              -- sensitive fields already masked
    -- ERS hands each record out once, but a redelivery after a crash must not count twice.
    UNIQUE (event, kafka_partition, kafka_offset)
);

CREATE INDEX events_received_at ON events (received_at DESC);
