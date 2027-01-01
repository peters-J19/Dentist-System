// runs once a day (see netlify.toml) so free supabase doesn't pause the project
const pool = require('../db');

exports.handler = async () => {
  await pool.query('SELECT count(*) FROM consultorios');
  return { statusCode: 200 };
};
