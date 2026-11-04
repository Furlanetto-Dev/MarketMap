CREATE TABLE IF NOT EXISTS events
(
    received_at DateTime64(3, 'UTC') DEFAULT now64(3),
    occurred_at DateTime64(3, 'UTC'),
    event LowCardinality(String),
    session_id UUID,
    surface LowCardinality(String),
    ip String,
    user_agent String,
    app_build LowCardinality(String),
    universe LowCardinality(String),
    period LowCardinality(String),
    zoom Float32,
    discord_user_id String,
    discord_guild_id String,
    discord_channel_id String,
    discord_instance_id String,
    properties Map(LowCardinality(String), String)
)
ENGINE = MergeTree
PARTITION BY toYYYYMM(received_at)
ORDER BY (event, received_at, session_id)
