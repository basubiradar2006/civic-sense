-- Existing CivicPulse PostgreSQL installations only. Back up and test on staging first.
BEGIN;
ALTER TABLE complaints
    ADD COLUMN IF NOT EXISTS proof_required_since timestamp,
    ADD COLUMN IF NOT EXISTS history jsonb,
    ADD COLUMN IF NOT EXISTS rating integer,
    ADD COLUMN IF NOT EXISTS reopen_requested boolean,
    ADD COLUMN IF NOT EXISTS resolved_at timestamp,
    ADD COLUMN IF NOT EXISTS photo_edges bigint,
    ADD COLUMN IF NOT EXISTS photo_warning varchar(255),
    ADD COLUMN IF NOT EXISTS suggested_category varchar(255),
    ADD COLUMN IF NOT EXISTS similar_report bigint;
ALTER TABLE work_photos ADD COLUMN IF NOT EXISTS review_note varchar(255);
CREATE INDEX IF NOT EXISTS complaint_position ON complaints(latitude, longitude);
CREATE TABLE IF NOT EXISTS evidence (
    id uuid PRIMARY KEY,
    version bigint NOT NULL,
    owner_id bigint NOT NULL,
    uploaded timestamptz NOT NULL,
    claimed boolean NOT NULL,
    mime varchar(255) NOT NULL,
    edges bigint,
    quality_warning varchar(255),
    content bytea NOT NULL
);
COMMIT;
