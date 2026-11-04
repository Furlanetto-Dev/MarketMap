CREATE TABLE IF NOT EXISTS http_requests
(
    received_at DateTime64(3, 'UTC') DEFAULT now64(3),
    method LowCardinality(String),
    path String,
    query String,
    status UInt16,
    duration_ms Float32,
    response_bytes UInt64,
    ip String,
    user_agent String,
    referer String,
    session_id String,
    surface LowCardinality(String)
)
ENGINE = MergeTree
PARTITION BY toYYYYMM(received_at)
ORDER BY (received_at, path)
