CREATE TABLE IF NOT EXISTS ry_listing_photos (
 listing_id TEXT NOT NULL REFERENCES ry_listings(id), position INTEGER NOT NULL CHECK(position BETWEEN 1 AND 3),
 image TEXT NOT NULL, PRIMARY KEY(listing_id,position)
);
CREATE TABLE IF NOT EXISTS ry_rental_blocks (
 id TEXT PRIMARY KEY, listing_id TEXT NOT NULL REFERENCES ry_listings(id),
 start_date TEXT NOT NULL, end_date TEXT NOT NULL, created_at BIGINT NOT NULL,
 CHECK(start_date<=end_date)
);
CREATE INDEX IF NOT EXISTS ry_rental_block_listing ON ry_rental_blocks(listing_id,start_date,end_date);
CREATE TABLE IF NOT EXISTS ry_order_details (
 order_id TEXT PRIMARY KEY REFERENCES ry_orders(id), title TEXT NOT NULL, city TEXT NOT NULL, pickup TEXT NOT NULL, expires BIGINT
);
INSERT INTO ry_order_details(order_id,title,city,pickup,expires)
 SELECT o.id,l.title,l.city,l.pickup,l.expires FROM ry_orders o JOIN ry_listings l ON l.id=o.listing_id
 WHERE NOT EXISTS (SELECT 1 FROM ry_order_details d WHERE d.order_id=o.id);
