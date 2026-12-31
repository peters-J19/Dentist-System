// one shared postgres pool
const { Pool, types } = require('pg');

// keep DATE columns as 'YYYY-MM-DD' text, pg's Date parsing shifts the day by timezone
types.setTypeParser(types.builtins.DATE, (val) => val);

module.exports = new Pool({
  user: process.env.DB_USER,
  host: process.env.DB_HOST,
  database: process.env.DB_NAME,
  password: process.env.DB_PASS,
  port: process.env.DB_PORT || 6543,
  // error out instead of hanging if the db is unreachable (paused project)
  connectionTimeoutMillis: 10000,
});
