const { Client } = require('pg');
(async () => {
  const db = new Client({
    host: 'viaduct.proxy.rlwy.net',
    port: 28530,
    database: 'tourmate',
    user: 'tourmate',
    password: process.env.RAILWAY_PGPASSWORD,
    ssl: false
  });
  await db.connect();
  const chunks = await db.query(`
    SELECT COUNT(*) AS total,
           COUNT(embedding) AS embedded
    FROM tour_chunks
    WHERE tour_id = '22222222-2222-4222-8222-000000000001'
  `);
  const tour = await db.query(`
    SELECT title, embedding IS NOT NULL AS has_embedding
    FROM tours
    WHERE id = '22222222-2222-4222-8222-000000000001'
  `);
  console.log('Chunk verification:', chunks.rows);
  console.log('Tour verification:', tour.rows);
  await db.end();
})();
