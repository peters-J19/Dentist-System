// checks the login token and sets req.consultorioId for the routes
const { createClient } = require('@supabase/supabase-js');
const pool = require('./db');

const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

// same starter set as the frontend defaults
const STARTER_CATEGORIES = [
  ['consulta', 'Consulta', '#2f9c78', true],
  ['limpieza', 'Limpieza', '#2b86d1', true],
  ['tratamiento', 'Tratamiento', '#8e5bd0', true],
  ['control', 'Control', '#d9822b', true],
  ['urgencia', 'Urgencia', '#d9534f', true],
  ['personal', 'Personal', '#6b7f78', false],
];

// shortcut: asks supabase at most once a minute per token, so a removed user
// keeps access for up to a minute
const seen = new Map();
const CACHE_MS = 60000;

// the user's consultorio, creating one the first time they show up
async function consultorioFor(user) {
  const find = 'SELECT consultorio_id FROM miembros WHERE user_id = $1';
  const found = await pool.query(find, [user.id]);
  if (found.rowCount) return found.rows[0].consultorio_id;

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // the page fires several requests at once, only one should create it
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [user.id]);
    const again = await client.query(find, [user.id]);
    if (again.rowCount) {
      await client.query('COMMIT');
      return again.rows[0].consultorio_id;
    }
    const made = await client.query('INSERT INTO consultorios (nombre) VALUES ($1) RETURNING id', [
      (user.email || user.id).slice(0, 100),
    ]);
    const id = made.rows[0].id;
    await client.query('INSERT INTO miembros (user_id, consultorio_id) VALUES ($1, $2)', [user.id, id]);
    for (const [i, c] of STARTER_CATEGORIES.entries()) {
      await client.query(
        `INSERT INTO categorias (consultorio_id, id_categoria, nombre, color, con_paciente, orden)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [id, ...c, i + 1]
      );
    }
    await client.query('COMMIT');
    return id;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

async function requireConsultorio(req, res, next) {
  const token = /^Bearer (.+)$/.exec(req.headers.authorization || '')?.[1];
  const expired = () => res.status(401).json({ message: 'Tu sesión ha caducado. Vuelve a iniciar sesión.' });
  if (!token) return expired();

  try {
    let entry = seen.get(token);
    if (!entry || entry.until < Date.now()) {
      const { data, error } = await supabase.auth.getUser(token);
      // 4xx = bad token, anything else = supabase unreachable
      if (error && !(error.status >= 400 && error.status < 500)) throw error;
      if (error || !data.user) return expired();
      entry = { user: data.user, until: Date.now() + CACHE_MS };
      if (seen.size > 500) seen.clear();
      seen.set(token, entry);
    }
    // looked up every time so moving a user in the database applies right away
    req.consultorioId = await consultorioFor(entry.user);
    next();
  } catch (err) {
    console.error('Error checking login:', err);
    res.status(500).json({ message: 'No se pudo comprobar tu sesión.', code: err.code || err.name || 'AUTH' });
  }
}

module.exports = requireConsultorio;
