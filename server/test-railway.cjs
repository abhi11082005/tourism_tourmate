const { Client } = require("pg");
async function testConnection() {
  const client = new Client({
    host: process.env.RAILWAY_PGHOST,
    port: Number(process.env.RAILWAY_PGPORT),
    database: process.env.RAILWAY_PGDATABASE,
    user: process.env.RAILWAY_PGUSER,
    password: process.env.RAILWAY_PGPASSWORD,
    ssl: false
  });
  try {
    await client.connect();
    console.log("RAILWAY DATABASE CONNECTED");
    const result = await client.query(
      "SELECT current_database(), current_user"
    );
    console.log(result.rows);
  } catch (error) {
    console.error("CONNECTION ERROR:", error.message);
  } finally {
    await client.end().catch(() => {});
  }
}
testConnection();
