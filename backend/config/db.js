const { Pool } = require('pg');

// koneksi PostgreSQL
const pool = new Pool({
  user: 'ghizar',
  host: 'localhost',
  database: 'reusemarket',
  password: 'ghizar123',
  port: 5434,
});

module.exports = { pool };
