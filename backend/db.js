// one shared postgres pool
const { Pool, types } = require('pg');

// keep DATE columns as 'YYYY-MM-DD' text, pg's Date parsing shifts the day by timezone
types.setTypeParser(types.builtins.DATE, (val) => val);

const pool = new Pool({
  user: process.env.DB_USER,
  host: process.env.DB_HOST,
  database: process.env.DB_NAME,
  password: process.env.DB_PASS,
  port: process.env.DB_PORT || 6543,
  // error out instead of hanging if the db is unreachable (paused project)
  connectionTimeoutMillis: 10000,
  // online several copies of the backend can run at once, each with its own pool
  max: 5,
});

// without this a dropped idle connection crashes the whole process
pool.on('error', (err) => console.error('Idle db connection lost:', err.message));

module.exports = pool;
