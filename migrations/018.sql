-- Private pre-order inquiries. Additive; existing orders and order conversations unchanged.
CREATE TABLE IF NOT EXISTS ry_inquiry_threads (
 id TEXT PRIMARY KEY,
 listing_id TEXT NOT NULL REFERENCES ry_listings(id),
 buyer_id TEXT NOT NULL REFERENCES ry_users(id),
 seller_id TEXT NOT NULL REFERENCES ry_users(id),
 created_at BIGINT NOT NULL,
 updated_at BIGINT NOT NULL,
 UNIQUE(listing_id,buyer_id),
 CHECK(buyer_id<>seller_id)
);
CREATE INDEX IF NOT EXISTS ry_inquiry_buyer ON ry_inquiry_threads(buyer_id,updated_at);
CREATE INDEX IF NOT EXISTS ry_inquiry_seller ON ry_inquiry_threads(seller_id,updated_at);
CREATE TABLE IF NOT EXISTS ry_inquiry_messages (
 id TEXT PRIMARY KEY,
 thread_id TEXT NOT NULL REFERENCES ry_inquiry_threads(id),
 sender_id TEXT NOT NULL REFERENCES ry_users(id),
 recipient_id TEXT NOT NULL REFERENCES ry_users(id),
 body TEXT NOT NULL CHECK(length(body) BETWEEN 1 AND 1000),
 created_at BIGINT NOT NULL,
 read_at BIGINT,
 notice_read_at BIGINT,
 CHECK(sender_id<>recipient_id)
);
CREATE INDEX IF NOT EXISTS ry_inquiry_history ON ry_inquiry_messages(thread_id,created_at,id);
CREATE INDEX IF NOT EXISTS ry_inquiry_recipient ON ry_inquiry_messages(recipient_id,read_at,created_at);
CREATE INDEX IF NOT EXISTS ry_inquiry_notices ON ry_inquiry_messages(recipient_id,notice_read_at,created_at);
CREATE TABLE IF NOT EXISTS ry_inquiry_blocks (
 blocker_id TEXT NOT NULL REFERENCES ry_users(id),
 blocked_id TEXT NOT NULL REFERENCES ry_users(id),
 active INTEGER NOT NULL CHECK(active IN (0,1)),
 updated_at BIGINT NOT NULL,
 PRIMARY KEY(blocker_id,blocked_id),
 CHECK(blocker_id<>blocked_id)
);
CREATE TABLE IF NOT EXISTS ry_inquiry_reports (
 id TEXT PRIMARY KEY,
 thread_id TEXT NOT NULL REFERENCES ry_inquiry_threads(id),
 message_id TEXT NOT NULL REFERENCES ry_inquiry_messages(id),
 reporter_id TEXT NOT NULL REFERENCES ry_users(id),
 reported_id TEXT NOT NULL REFERENCES ry_users(id),
 reason TEXT NOT NULL CHECK(reason IN ('Acoso o insultos','Fraude o estafa','Spam','Contenido inapropiado','Otro')),
 detail TEXT NOT NULL CHECK(length(detail)<=500),
 status TEXT NOT NULL CHECK(status IN ('open','resolved','dismissed')),
 created_at BIGINT NOT NULL,
 resolved_at BIGINT,
 resolved_by TEXT REFERENCES ry_users(id),
 UNIQUE(message_id,reporter_id),
 CHECK(reporter_id<>reported_id)
);
CREATE INDEX IF NOT EXISTS ry_inquiry_reports_queue ON ry_inquiry_reports(status,created_at);
