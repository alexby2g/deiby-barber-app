-- Internal pre-launch preparation only. Completing checklist entries never enables operations.
CREATE TABLE IF NOT EXISTS ry_launch_events (
 task_key TEXT NOT NULL, seq INTEGER NOT NULL CHECK(seq>=1),
 status TEXT NOT NULL CHECK(status IN ('pending','working','documented')),
 responsible TEXT NOT NULL CHECK(responsible IN ('owner','legal','operations','technical','finance','support')),
 due_date TEXT, note TEXT NOT NULL CHECK(length(note) BETWEEN 5 AND 600),
 actor_id TEXT NOT NULL REFERENCES ry_users(id), created_at BIGINT NOT NULL,
 PRIMARY KEY(task_key,seq)
);
CREATE INDEX IF NOT EXISTS ry_launch_events_recent ON ry_launch_events(created_at);
