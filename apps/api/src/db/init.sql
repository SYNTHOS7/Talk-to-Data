-- TalkToData Postgres Schema & Seed Setup
-- Run via `npm run db:setup` using DATABASE_ADMIN_URL

CREATE SCHEMA IF NOT EXISTS data;
CREATE SCHEMA IF NOT EXISTS ecommerce;
CREATE SCHEMA IF NOT EXISTS uploads;
CREATE SCHEMA IF NOT EXISTS app;

-- ==========================================
-- 1. APP SCHEMA (Session History)
-- ==========================================
CREATE TABLE IF NOT EXISTS app.query_history (
  id BIGSERIAL PRIMARY KEY,
  session_id TEXT NOT NULL,
  db_name TEXT NOT NULL,
  question TEXT NOT NULL,
  generated_sql TEXT NOT NULL,
  chart_type TEXT NOT NULL,
  explanation TEXT NOT NULL,
  repaired BOOLEAN NOT NULL DEFAULT FALSE,
  row_count INTEGER NOT NULL DEFAULT 0,
  duration_ms INTEGER NOT NULL DEFAULT 0,
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_query_history_session
  ON app.query_history (session_id, created_at DESC);

-- ==========================================
-- 2. DATA SCHEMA (Chinook Music Store)
-- ==========================================
CREATE TABLE IF NOT EXISTS data.genre (
  genre_id INTEGER PRIMARY KEY,
  name TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS data.media_type (
  media_type_id INTEGER PRIMARY KEY,
  name TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS data.artist (
  artist_id INTEGER PRIMARY KEY,
  name TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS data.album (
  album_id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  artist_id INTEGER NOT NULL REFERENCES data.artist(artist_id)
);

CREATE TABLE IF NOT EXISTS data.track (
  track_id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  album_id INTEGER NOT NULL REFERENCES data.album(album_id),
  media_type_id INTEGER NOT NULL REFERENCES data.media_type(media_type_id),
  genre_id INTEGER NOT NULL REFERENCES data.genre(genre_id),
  composer TEXT,
  milliseconds INTEGER NOT NULL,
  bytes INTEGER NOT NULL,
  unit_price NUMERIC(10, 2) NOT NULL
);

CREATE TABLE IF NOT EXISTS data.employee (
  employee_id INTEGER PRIMARY KEY,
  last_name TEXT NOT NULL,
  first_name TEXT NOT NULL,
  title TEXT NOT NULL,
  reports_to INTEGER REFERENCES data.employee(employee_id),
  city TEXT NOT NULL,
  country TEXT NOT NULL,
  hire_date DATE NOT NULL
);

CREATE TABLE IF NOT EXISTS data.customer (
  customer_id INTEGER PRIMARY KEY,
  first_name TEXT NOT NULL,
  last_name TEXT NOT NULL,
  company TEXT,
  city TEXT NOT NULL,
  country TEXT NOT NULL,
  email TEXT NOT NULL,
  support_rep_id INTEGER REFERENCES data.employee(employee_id)
);

CREATE TABLE IF NOT EXISTS data.invoice (
  invoice_id INTEGER PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES data.customer(customer_id),
  invoice_date DATE NOT NULL,
  billing_city TEXT NOT NULL,
  billing_country TEXT NOT NULL,
  total NUMERIC(10, 2) NOT NULL
);

CREATE TABLE IF NOT EXISTS data.invoice_line (
  invoice_line_id INTEGER PRIMARY KEY,
  invoice_id INTEGER NOT NULL REFERENCES data.invoice(invoice_id),
  track_id INTEGER NOT NULL REFERENCES data.track(track_id),
  unit_price NUMERIC(10, 2) NOT NULL,
  quantity INTEGER NOT NULL
);

-- Seed Chinook data (idempotent)
INSERT INTO data.genre (genre_id, name) VALUES
  (1, 'Rock'),
  (2, 'Jazz'),
  (3, 'Metal'),
  (4, 'Pop'),
  (5, 'Blues'),
  (6, 'Electronic')
ON CONFLICT (genre_id) DO NOTHING;

INSERT INTO data.media_type (media_type_id, name) VALUES
  (1, 'MPEG audio file'),
  (2, 'Protected AAC audio file'),
  (3, 'FLAC audio file')
ON CONFLICT (media_type_id) DO NOTHING;

INSERT INTO data.artist (artist_id, name) VALUES
  (1, 'AC/DC'),
  (2, 'Miles Davis'),
  (3, 'Metallica'),
  (4, 'Daft Punk'),
  (5, 'B.B. King'),
  (6, 'Adele'),
  (7, 'Queen'),
  (8, 'Norah Jones')
ON CONFLICT (artist_id) DO NOTHING;

INSERT INTO data.album (album_id, title, artist_id) VALUES
  (1, 'Back in Black', 1),
  (2, 'Kind of Blue', 2),
  (3, 'Master of Puppets', 3),
  (4, 'Discovery', 4),
  (5, 'Live at the Regal', 5),
  (6, '21', 6),
  (7, 'A Night at the Opera', 7),
  (8, 'Come Away With Me', 8),
  (9, 'Highway to Hell', 1),
  (10, 'Random Access Memories', 4)
ON CONFLICT (album_id) DO NOTHING;

INSERT INTO data.track (track_id, name, album_id, media_type_id, genre_id, composer, milliseconds, bytes, unit_price) VALUES
  (1, 'Hells Bells', 1, 1, 1, 'Angus Young', 312000, 10200000, 0.99),
  (2, 'Shoot to Thrill', 1, 1, 1, 'Angus Young', 317000, 10400000, 0.99),
  (3, 'So What', 2, 3, 2, 'Miles Davis', 562000, 18500000, 1.29),
  (4, 'Blue in Green', 2, 3, 2, 'Miles Davis', 337000, 11100000, 1.29),
  (5, 'Battery', 3, 1, 3, 'James Hetfield', 312000, 10100000, 0.99),
  (6, 'Master of Puppets', 3, 1, 3, 'James Hetfield', 515000, 16900000, 0.99),
  (7, 'One More Time', 4, 2, 6, 'Thomas Bangalter', 320000, 10500000, 1.29),
  (8, 'Harder Better Faster Stronger', 4, 2, 6, 'Thomas Bangalter', 224000, 7400000, 1.29),
  (9, 'Everyday I Have the Blues', 5, 1, 5, 'B.B. King', 158000, 5200000, 0.99),
  (10, 'Rolling in the Deep', 6, 2, 4, 'Adele Adkins', 228000, 7500000, 1.29),
  (11, 'Someone Like You', 6, 2, 4, 'Adele Adkins', 285000, 9300000, 1.29),
  (12, 'Bohemian Rhapsody', 7, 3, 1, 'Freddie Mercury', 354000, 11700000, 1.49),
  (13, 'Dont Know Why', 8, 2, 2, 'Jesse Harris', 186000, 6100000, 0.99),
  (14, 'Highway to Hell', 9, 1, 1, 'Angus Young', 208000, 6800000, 0.99),
  (15, 'Get Lucky', 10, 3, 6, 'Pharrell Williams', 369000, 12100000, 1.49)
ON CONFLICT (track_id) DO NOTHING;

INSERT INTO data.employee (employee_id, last_name, first_name, title, reports_to, city, country, hire_date) VALUES
  (1, 'Adams', 'Andrew', 'General Manager', NULL, 'Calgary', 'Canada', '2022-01-15'),
  (2, 'Peacock', 'Jane', 'Sales Support Agent', 1, 'Calgary', 'Canada', '2023-03-01'),
  (3, 'Park', 'Margaret', 'Sales Support Agent', 1, 'London', 'UK', '2023-06-12'),
  (4, 'Johnson', 'Steve', 'Sales Support Agent', 1, 'New York', 'USA', '2024-02-01')
ON CONFLICT (employee_id) DO NOTHING;

INSERT INTO data.customer (customer_id, first_name, last_name, company, city, country, email, support_rep_id) VALUES
  (1, 'Liam', 'Smith', 'Acme Corp', 'New York', 'USA', 'liam@acme.example', 4),
  (2, 'Emma', 'Brown', NULL, 'Toronto', 'Canada', 'emma@example.com', 2),
  (3, 'Oliver', 'Jones', 'Beta Ltd', 'London', 'UK', 'oliver@beta.example', 3),
  (4, 'Sofia', 'Garcia', NULL, 'Madrid', 'Spain', 'sofia@example.com', 3),
  (5, 'Noah', 'Miller', 'North Star', 'Chicago', 'USA', 'noah@northstar.example', 4),
  (6, 'Ava', 'Wilson', NULL, 'Berlin', 'Germany', 'ava@example.com', 3),
  (7, 'Lucas', 'Tremblay', 'Maple Tech', 'Montreal', 'Canada', 'lucas@maple.example', 2),
  (8, 'Mia', 'Taylor', NULL, 'Austin', 'USA', 'mia@example.com', 4)
ON CONFLICT (customer_id) DO NOTHING;

INSERT INTO data.invoice (invoice_id, customer_id, invoice_date, billing_city, billing_country, total) VALUES
  (1, 1, '2026-01-05', 'New York', 'USA', 3.27),
  (2, 2, '2026-01-12', 'Toronto', 'Canada', 2.58),
  (3, 3, '2026-01-20', 'London', 'UK', 4.06),
  (4, 4, '2026-02-03', 'Madrid', 'Spain', 1.98),
  (5, 5, '2026-02-14', 'Chicago', 'USA', 3.87),
  (6, 6, '2026-02-25', 'Berlin', 'Germany', 2.48),
  (7, 1, '2026-03-04', 'New York', 'USA', 2.98),
  (8, 7, '2026-03-11', 'Montreal', 'Canada', 2.58),
  (9, 8, '2026-03-19', 'Austin', 'USA', 4.47),
  (10, 3, '2026-04-02', 'London', 'UK', 2.78),
  (11, 5, '2026-04-15', 'Chicago', 'USA', 1.98),
  (12, 2, '2026-04-28', 'Toronto', 'Canada', 3.47)
ON CONFLICT (invoice_id) DO NOTHING;

INSERT INTO data.invoice_line (invoice_line_id, invoice_id, track_id, unit_price, quantity) VALUES
  (1, 1, 1, 0.99, 1),
  (2, 1, 3, 1.29, 1),
  (3, 1, 5, 0.99, 1),
  (4, 2, 7, 1.29, 2),
  (5, 3, 10, 1.29, 1),
  (6, 3, 12, 1.49, 1),
  (7, 3, 4, 1.29, 1),
  (8, 4, 6, 0.99, 2),
  (9, 5, 8, 1.29, 3),
  (10, 6, 9, 0.99, 1),
  (11, 6, 12, 1.49, 1),
  (12, 7, 15, 1.49, 2),
  (13, 8, 11, 1.29, 2),
  (14, 9, 15, 1.49, 3),
  (15, 10, 3, 1.29, 1),
  (16, 10, 12, 1.49, 1),
  (17, 11, 14, 0.99, 2),
  (18, 12, 1, 0.99, 2),
  (19, 12, 12, 1.49, 1)
ON CONFLICT (invoice_line_id) DO NOTHING;

-- ==========================================
-- 3. ECOMMERCE SCHEMA (Second Sample DB)
-- ==========================================
CREATE TABLE IF NOT EXISTS ecommerce.category (
  category_id INTEGER PRIMARY KEY,
  name TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS ecommerce.product (
  product_id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  category_id INTEGER NOT NULL REFERENCES ecommerce.category(category_id),
  price NUMERIC(10, 2) NOT NULL,
  cost NUMERIC(10, 2) NOT NULL
);

CREATE TABLE IF NOT EXISTS ecommerce.customer (
  customer_id INTEGER PRIMARY KEY,
  full_name TEXT NOT NULL,
  segment TEXT NOT NULL,
  region TEXT NOT NULL,
  signup_date DATE NOT NULL
);

CREATE TABLE IF NOT EXISTS ecommerce.orders (
  order_id INTEGER PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES ecommerce.customer(customer_id),
  order_date DATE NOT NULL,
  status TEXT NOT NULL,
  total_amount NUMERIC(10, 2) NOT NULL
);

CREATE TABLE IF NOT EXISTS ecommerce.order_item (
  order_item_id INTEGER PRIMARY KEY,
  order_id INTEGER NOT NULL REFERENCES ecommerce.orders(order_id),
  product_id INTEGER NOT NULL REFERENCES ecommerce.product(product_id),
  quantity INTEGER NOT NULL,
  unit_price NUMERIC(10, 2) NOT NULL
);

CREATE TABLE IF NOT EXISTS ecommerce.product_return (
  return_id INTEGER PRIMARY KEY,
  order_item_id INTEGER NOT NULL REFERENCES ecommerce.order_item(order_item_id),
  return_date DATE NOT NULL,
  reason TEXT NOT NULL,
  refund_amount NUMERIC(10, 2) NOT NULL
);

INSERT INTO ecommerce.category (category_id, name) VALUES
  (1, 'Electronics'),
  (2, 'Apparel'),
  (3, 'Home & Kitchen'),
  (4, 'Fitness')
ON CONFLICT (category_id) DO NOTHING;

INSERT INTO ecommerce.product (product_id, name, category_id, price, cost) VALUES
  (1, 'Wireless Earbuds', 1, 89.00, 35.00),
  (2, 'USB-C Hub', 1, 45.00, 18.00),
  (3, 'Running Jacket', 2, 110.00, 42.00),
  (4, 'Cotton Hoodie', 2, 65.00, 24.00),
  (5, 'Espresso Kettle', 3, 75.00, 30.00),
  (6, 'Chef Knife', 3, 95.00, 38.00),
  (7, 'Yoga Mat', 4, 40.00, 12.00),
  (8, 'Adjustable Dumbbell', 4, 150.00, 70.00)
ON CONFLICT (product_id) DO NOTHING;

INSERT INTO ecommerce.customer (customer_id, full_name, segment, region, signup_date) VALUES
  (1, 'Aarav Patel', 'Consumer', 'West', '2025-11-01'),
  (2, 'Maya Lin', 'Corporate', 'East', '2025-12-10'),
  (3, 'Daniel Brooks', 'Consumer', 'North', '2026-01-05'),
  (4, 'Elena Rostova', 'VIP', 'South', '2025-10-15'),
  (5, 'Samir Khan', 'Corporate', 'West', '2026-02-01'),
  (6, 'Chloe Vance', 'VIP', 'East', '2025-09-20')
ON CONFLICT (customer_id) DO NOTHING;

INSERT INTO ecommerce.orders (order_id, customer_id, order_date, status, total_amount) VALUES
  (101, 1, '2026-07-10', 'completed', 134.00),
  (102, 2, '2026-07-18', 'completed', 110.00),
  (103, 3, '2026-08-02', 'completed', 170.00),
  (104, 4, '2026-08-19', 'completed', 190.00),
  (105, 5, '2026-09-05', 'completed', 175.00),
  (106, 6, '2026-09-14', 'completed', 154.00),
  (107, 1, '2026-10-03', 'completed', 220.00),
  (108, 4, '2026-10-20', 'cancelled', 89.00),
  (109, 2, '2026-11-04', 'completed', 150.00),
  (110, 6, '2026-11-18', 'completed', 130.00)
ON CONFLICT (order_id) DO NOTHING;

INSERT INTO ecommerce.order_item (order_item_id, order_id, product_id, quantity, unit_price) VALUES
  (1, 101, 1, 1, 89.00),
  (2, 101, 2, 1, 45.00),
  (3, 102, 3, 1, 110.00),
  (4, 103, 4, 2, 65.00),
  (5, 103, 7, 1, 40.00),
  (6, 104, 6, 2, 95.00),
  (7, 105, 4, 1, 65.00),
  (8, 105, 3, 1, 110.00),
  (9, 106, 1, 1, 89.00),
  (10, 106, 4, 1, 65.00),
  (11, 107, 3, 2, 110.00),
  (12, 108, 1, 1, 89.00),
  (13, 109, 8, 1, 150.00),
  (14, 110, 5, 1, 75.00),
  (15, 110, 7, 1, 40.00)
ON CONFLICT (order_item_id) DO NOTHING;

INSERT INTO ecommerce.product_return (return_id, order_item_id, return_date, reason, refund_amount) VALUES
  (1, 3, '2026-07-25', 'Size too small', 110.00),
  (2, 4, '2026-08-12', 'Wrong fit', 65.00),
  (3, 8, '2026-09-12', 'Defective zipper', 110.00),
  (4, 9, '2026-09-21', 'Battery issue', 89.00),
  (5, 11, '2026-10-12', 'Changed mind', 110.00)
ON CONFLICT (return_id) DO NOTHING;
