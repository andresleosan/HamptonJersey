-- BUS-09 (MARKET_AUTO_WITHDRAW_READY): withdrawnSql (server/market-identity.js) looks up the passes of one channel for every
-- advert. The primary key starts with run_id, so each lookup scanned every pass of every channel, and the scan grows by
-- one run a day. Additive: one index, no data changes.
CREATE INDEX IF NOT EXISTS market_source_runs_channel ON market_source_runs(source_ref, channel_id);
