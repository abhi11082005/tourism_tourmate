-- Add a start reference and ordered map pins to the unpublished Manali tour.
-- If the builder already created this draft, enrich it only when it has no
-- linked stops. Do not change published tours or overwrite existing pins.
-- Pins use the existing attractions catalog and category enum. Transit references
-- are explicitly labeled in their descriptions rather than promised as sightseeing.
-- New catalog pins have no image until its public attribution can be confirmed.
UPDATE tours
   SET start_point = ST_SetSRID(ST_MakePoint(77.2196, 28.6327), 4326)
 WHERE slug = 'manali-snow-escape'
   AND NOT is_published
   AND start_point IS NULL;

WITH target AS (
  SELECT t.id
    FROM tours t
   WHERE t.slug = 'manali-snow-escape'
     AND NOT t.is_published
     AND NOT EXISTS (
       SELECT 1 FROM tour_attractions ta WHERE ta.tour_id = t.id
     )
),
point_data (visit_order, new_id, name, city, lng, lat, description, image_url, mood_tags, avg_visit_min) AS (
  VALUES
    (1, 'a6b92512-2026-4da1-8c25-000000000001'::uuid, 'Delhi', 'Delhi', 77.2196, 28.6327, 'City-level pickup and drop-off reference for the round trip. Exact boarding location will be confirmed before departure.', NULL::text, ARRAY['transit'], 15),
    (2, 'a6b92512-2026-4da1-8c25-000000000002'::uuid, 'Mandi', 'Mandi', 76.9395, 31.709, 'Road-trip reference on the route between Delhi and Manali. A separate sightseeing visit is not included; rest stops depend on the journey.', NULL::text, ARRAY['transit'], 15),
    (3, 'a6b92512-2026-4da1-8c25-000000000003'::uuid, 'Kullu', 'Kullu', 77.1089, 31.9579, 'Beas River valley town on the journey to and from Manali. A separate sightseeing visit is not included.', NULL::text, ARRAY['transit', 'scenic'], 15),
    (4, 'a6b92512-2026-4da1-8c25-000000000004'::uuid, 'Manali', 'Manali', 77.1873, 32.2455, 'Mountain town and the base for the winter escape. This is a town-centre reference, not the final hotel address.', NULL::text, ARRAY['scenic', 'mountains'], 60),
    (5, 'a6b92512-2026-4da1-8c25-000000000005'::uuid, 'Hidimba Devi Temple', 'Manali', 77.18084, 32.24844, 'Historic wooden temple surrounded by deodar trees, scheduled for Day 2.', NULL::text, ARRAY['historic', 'scenic'], 45),
    (6, 'a6b92512-2026-4da1-8c25-000000000006'::uuid, 'Old Manali', 'Manali', 77.176099, 32.25573, 'Explore local lanes, cafés and the mountain village atmosphere on Day 2.', NULL::text, ARRAY['scenic', 'local-culture'], 60),
    (7, 'a6b92512-2026-4da1-8c25-000000000007'::uuid, 'Mall Road', 'Manali', 77.18947, 32.24441, 'Central pedestrian market for leisure, local shopping and cafés on Day 2.', NULL::text, ARRAY['shopping', 'lively'], 60),
    (8, 'a6b92512-2026-4da1-8c25-000000000008'::uuid, 'Solang Valley', 'Manali', 77.157, 32.316, 'Winter mountain excursion on Day 3, subject to weather and road access. Optional activities are separately priced.', NULL::text, ARRAY['scenic', 'adventure', 'mountains'], 120)
),
matched AS (
  SELECT p.*,
         ST_SetSRID(ST_MakePoint(p.lng, p.lat), 4326) AS location,
         (
           SELECT a.id
             FROM attractions a
            WHERE lower(trim(a.name)) = lower(trim(p.name))
              AND ST_DWithin(
                a.location::geography,
                ST_SetSRID(ST_MakePoint(p.lng, p.lat), 4326)::geography,
                1500
              )
            ORDER BY ST_Distance(
              a.location::geography,
              ST_SetSRID(ST_MakePoint(p.lng, p.lat), 4326)::geography
            ), a.id
            LIMIT 1
         ) AS existing_id
    FROM point_data p
   WHERE EXISTS (SELECT 1 FROM target)
),
created AS (
  INSERT INTO attractions (
    id, name, category, description, location, image_url, city, mood_tags, avg_visit_min
  )
  SELECT m.new_id, m.name, 'MUST_VISIT'::attraction_category, m.description,
         m.location, m.image_url, m.city, m.mood_tags, m.avg_visit_min
    FROM matched m
   WHERE m.existing_id IS NULL
  ON CONFLICT (id) DO NOTHING
  RETURNING id
),
resolved AS (
  SELECT m.visit_order, COALESCE(m.existing_id, c.id) AS attraction_id
    FROM matched m
    LEFT JOIN created c ON c.id = m.new_id
)
INSERT INTO tour_attractions (tour_id, attraction_id, visit_order)
SELECT t.id, r.attraction_id, r.visit_order
  FROM target t
 CROSS JOIN resolved r
 WHERE r.attraction_id IS NOT NULL
ON CONFLICT (tour_id, attraction_id) DO NOTHING;
