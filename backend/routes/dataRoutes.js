// All the custom backend endpoints live here: a thin layer over raw SQL
// queries against the same Postgres database Supabase manages. Anything that
// needs a join, an aggregate, or just isn't safe to run from the client goes
// through here instead of the Supabase JS client. Currently: the patient
// search cache, create / read / update / delete for single patients, and the
// calendar's citas (list by date range, create, update, delete) and their
// editable categories.
const express = require('express');
const router = express.Router();
const pool = require('../db');

// every query filters by req.consultorioId (set in auth.js), never by anything the page sends
// 500 response for a failed query. `code` is the Postgres error code or the
// network errno (e.g. ECONNREFUSED, ETIMEDOUT) — meaningless to the dentist,
// but the page shows it as a "detalle técnico" she can pass on for debugging.
function sendServerError(res, err, message) {
  res.status(500).json({ message, code: err.code || err.name || 'UNKNOWN' });
}

// Patient fields the Ficha Clinica page can write, with the varchar length
// limits of their pacientes columns (null = no length check). notas_pac is a
// text column; its 2000 cap is the app's own. cobros_totales, saldo and
// visitas are intentionally absent — they're derived from appointment data
// and never written by these routes.
const PATIENT_FIELDS = {
  nombre: 100,
  apellidos: 100,
  domicilio: 200,
  zona: 100,
  telefono: 50,
  celular: 50,
  email: 254,
  profesion: 200,
  fecha_nac: null,
  notas_pac: 2000,
};

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// True only for a real calendar date written as 'YYYY-MM-DD' (rejects things
// like 2025-02-30, which Date would silently roll over into March).
function isValidCalendarDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

// Validates and normalizes a patient payload: trims every string, turns blank
// strings into NULL, and enforces the required name fields, column lengths
// and a sane birth date. Returns { patient } or { error } (a Spanish message
// the page can show as-is).
function cleanPatientInput(body) {
  const patient = {};

  for (const [field, maxLength] of Object.entries(PATIENT_FIELDS)) {
    const raw = body?.[field];
    if (raw == null) {
      patient[field] = null;
      continue;
    }
    if (typeof raw !== 'string') {
      return { error: `Valor no válido en el campo "${field}".` };
    }
    const value = raw.trim();
    if (maxLength && value.length > maxLength) {
      return { error: `El campo "${field}" es demasiado largo (máximo ${maxLength} caracteres).` };
    }
    patient[field] = value === '' ? null : value;
  }

  if (!patient.nombre || !patient.apellidos) {
    return { error: 'El nombre y los apellidos son obligatorios.' };
  }

  // Loose shape check (something@something.something, no spaces); the real
  // test of an address is whether mail reaches it.
  if (patient.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(patient.email)) {
    return { error: 'El correo electrónico no es válido. Revisa que tenga la forma nombre@ejemplo.com.' };
  }

  if (patient.fecha_nac) {
    if (!isValidCalendarDate(patient.fecha_nac) || patient.fecha_nac < '1900-01-01') {
      return { error: 'La fecha de nacimiento no es válida.' };
    }
    // The browser checks against its own local "today"; here a day of slack
    // keeps a timezone ahead of the server's UTC from being wrongly rejected.
    const tomorrowUtc = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    if (patient.fecha_nac > tomorrowUtc) {
      return { error: 'La fecha de nacimiento no puede estar en el futuro.' };
    }
  }

  return { patient };
}

// GET minimal patient info for search cache
router.get('/patients/minimal', async (req, res) => {
  try {
    const query = `
      SELECT id_pac, nombre, apellidos, celular, telefono, email, color
      FROM pacientes
      WHERE consultorio_id = $1
      ORDER BY nombre, apellidos
    `;
    const { rows } = await pool.query(query, [req.consultorioId]);
    res.status(200).json(rows);
  } catch (err) {
    console.error('Error fetching minimal patients:', err);
    sendServerError(res, err, 'No se pudo cargar la lista de pacientes.');
  }
});

// Creates a patient and returns the full new row, so the page can switch
// straight to editing it without a second fetch.
router.post('/add-patient', async (req, res) => {
  const { patient, error } = cleanPatientInput(req.body);
  if (error) {
    return res.status(400).json({ message: error });
  }

  try {
    const query = `
      INSERT INTO pacientes (
        nombre, apellidos, domicilio, zona,
        telefono, celular, profesion,
        fecha_nac, notas_pac, email,
        cobros_totales, saldo, visitas, consultorio_id
      ) VALUES (
        $1, $2, $3, $4,
        $5, $6, $7,
        $8, $9, $10,
        0, 0, 0, $11
      )
      RETURNING *
    `;
    const values = [
      patient.nombre,
      patient.apellidos,
      patient.domicilio,
      patient.zona,
      patient.telefono,
      patient.celular,
      patient.profesion,
      patient.fecha_nac,
      patient.notas_pac,
      patient.email,
      req.consultorioId,
    ];

    const result = await pool.query(query, values);
    res.status(201).json(result.rows[0]);
  } catch (err) {
    console.error('Error adding patient:', err);
    sendServerError(res, err, 'Error al añadir el paciente.');
  }
});

// Updates only the editable fields of one patient and returns the full row.
// A malformed id is answered like a missing one, since neither can match.
router.put('/patients/:id', async (req, res) => {
  const { id } = req.params;
  if (!UUID_PATTERN.test(id)) {
    return res.status(404).json({ message: 'Paciente no encontrado.' });
  }

  const { patient, error } = cleanPatientInput(req.body);
  if (error) {
    return res.status(400).json({ message: error });
  }

  try {
    const query = `
      UPDATE pacientes SET
        nombre = $1, apellidos = $2, domicilio = $3, zona = $4,
        telefono = $5, celular = $6, profesion = $7,
        fecha_nac = $8, notas_pac = $9, email = $10
      WHERE id_pac = $11 AND consultorio_id = $12
      RETURNING *
    `;
    const values = [
      patient.nombre,
      patient.apellidos,
      patient.domicilio,
      patient.zona,
      patient.telefono,
      patient.celular,
      patient.profesion,
      patient.fecha_nac,
      patient.notas_pac,
      patient.email,
      id,
      req.consultorioId,
    ];

    const result = await pool.query(query, values);
    if (result.rowCount === 0) {
      return res.status(404).json({ message: 'Paciente no encontrado.' });
    }
    res.status(200).json(result.rows[0]);
  } catch (err) {
    console.error('Error updating patient:', err);
    sendServerError(res, err, 'Error al guardar los cambios.');
  }
});

// Sets or clears (null = automatic, picked from the id on the page) the
// color of a patient's initials avatar. Saved on its own, apart from the
// Ficha's Guardar, so choosing a color never touches unsaved form edits.
router.put('/patients/:id/color', async (req, res) => {
  const { id } = req.params;
  if (!UUID_PATTERN.test(id)) {
    return res.status(404).json({ message: 'Paciente no encontrado.' });
  }
  const color = req.body?.color ?? null;
  if (color !== null && (typeof color !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(color))) {
    return res.status(400).json({ message: 'El color no es válido.' });
  }
  try {
    const result = await pool.query(
      'UPDATE pacientes SET color = $1 WHERE id_pac = $2 AND consultorio_id = $3 RETURNING *',
      [color, id, req.consultorioId]
    );
    if (result.rowCount === 0) {
      return res.status(404).json({ message: 'Paciente no encontrado.' });
    }
    res.json(result.rows[0]);
  } catch (err) {
    console.error('Error updating patient color:', err);
    sendServerError(res, err, 'No se pudo cambiar el color.');
  }
});

// Permanently deletes one patient (there's no soft-delete / recovery yet).
// Their citas go with them (ON DELETE CASCADE on citas.id_pac).
router.delete('/patients/:id', async (req, res) => {
  const { id } = req.params;
  if (!UUID_PATTERN.test(id)) {
    return res.status(404).json({ message: 'Paciente no encontrado.' });
  }

  try {
    const result = await pool.query(
      'DELETE FROM pacientes WHERE id_pac = $1 AND consultorio_id = $2 RETURNING id_pac',
      [id, req.consultorioId]
    );
    if (result.rowCount === 0) {
      return res.status(404).json({ message: 'Paciente no encontrado.' });
    }
    res.status(200).json({ id_pac: result.rows[0].id_pac });
  } catch (err) {
    console.error('Error deleting patient:', err);
    sendServerError(res, err, 'Error al borrar el paciente.');
  }
});

router.get('/patients/:id', async (req, res) => {
  const { id } = req.params;
  if (!UUID_PATTERN.test(id)) {
    return res.status(404).json({ message: 'Paciente no encontrado' });
  }
  try {
    const query = `SELECT * FROM pacientes WHERE id_pac = $1 AND consultorio_id = $2`;
    const result = await pool.query(query, [id, req.consultorioId]);
    if (result.rows.length === 0) {
      return res.status(404).json({ message: 'Paciente no encontrado' });
    }
    res.json(result.rows[0]);
  } catch (error) {
    console.error('Error fetching patient:', error);
    sendServerError(res, error, 'No se pudieron cargar los datos del paciente.');
  }
});

// ---- Citas (calendar appointments and other events) ------------------------
// A cita belongs to a patient (id_pac) or, for events that aren't patient
// appointments (categoria 'personal', a holiday, a course…), has no patient
// and only a titulo. inicio/fin are timestamptz: the page sends ISO strings
// and shows them in the browser's own local time.
// Repeating citas are separate rows sharing a serie_id, so each one can be
// confirmed / completed on its own. The page works out the dates (in local
// time) and sends them all to POST /citas/serie; PUT and DELETE take
// ?alcance=siguientes to apply to this cita and the later ones of its series.

const CITA_ESTADOS = ['programada', 'confirmada', 'completada', 'no_asistio', 'cancelada'];
const MAX_RANGE_DAYS = 120;
const MAX_SERIE = 200;
const DAY_MS = 24 * 60 * 60 * 1000;

// Every cita the page receives carries the patient's name and phones, so the
// calendar can show them without a second request.
const CITA_SELECT = `
  SELECT c.*, p.nombre, p.apellidos, p.celular, p.telefono
  FROM citas c
  LEFT JOIN pacientes p ON p.id_pac = c.id_pac
`;

function parseInstant(value) {
  if (typeof value !== 'string' || !value.trim()) return null;
  const time = Date.parse(value);
  return Number.isNaN(time) ? null : new Date(time);
}

// Validates and normalizes a cita payload. Returns { cita } or { error } (a
// Spanish message the page can show as-is).
function cleanCitaInput(body) {
  const cita = {};

  const idPac = body?.id_pac;
  if (idPac == null || idPac === '') cita.id_pac = null;
  else if (typeof idPac === 'string' && UUID_PATTERN.test(idPac)) cita.id_pac = idPac;
  else return { error: 'El paciente elegido no es válido.' };

  const titulo = typeof body?.titulo === 'string' ? body.titulo.trim() : '';
  if (titulo.length > 150) return { error: 'El título es demasiado largo (máximo 150 caracteres).' };
  cita.titulo = titulo || null;

  if (!cita.id_pac && !cita.titulo) {
    return { error: 'Elige un paciente o escribe un título para el evento.' };
  }

  // Must exist in categorias; the foreign key checks that on save.
  cita.categoria = typeof body?.categoria === 'string' && body.categoria ? body.categoria : 'consulta';
  if (cita.categoria.length > 30) return { error: 'La categoría no es válida.' };

  cita.estado = body?.estado || 'programada';
  if (!CITA_ESTADOS.includes(cita.estado)) return { error: 'El estado de la cita no es válido.' };

  const inicio = parseInstant(body?.inicio);
  const fin = parseInstant(body?.fin);
  if (!inicio || !fin) return { error: 'La fecha u hora de la cita no es válida.' };
  if (fin <= inicio) return { error: 'La hora de fin debe ser posterior a la de inicio.' };
  if (fin - inicio > 31 * DAY_MS) return { error: 'Una cita no puede durar más de un mes.' };
  cita.inicio = inicio.toISOString();
  cita.fin = fin.toISOString();

  cita.todo_el_dia = body?.todo_el_dia === true;

  const notas = typeof body?.notas === 'string' ? body.notas.trim() : '';
  if (notas.length > 2000) return { error: 'Las notas son demasiado largas (máximo 2000 caracteres).' };
  cita.notas = notas || null;

  return { cita };
}

async function fetchCita(id, consultorioId) {
  const result = await pool.query(`${CITA_SELECT} WHERE c.id_cita = $1 AND c.consultorio_id = $2`, [id, consultorioId]);
  return result.rows[0];
}

// 23503 = foreign key violation: the patient or category was deleted
// meanwhile, or isn't in this consultorio
function sendCitaError(res, err, message) {
  if (err.code === '23503' && err.constraint === 'citas_categoria_fk') {
    return res.status(400).json({ message: 'Esa categoría ya no existe. Elige otra.' });
  }
  if (err.code === '23503') {
    return res.status(400).json({ message: 'Ese paciente ya no existe. Puede que se haya eliminado.' });
  }
  return sendServerError(res, err, message);
}

// Citas overlapping [desde, hasta): any cita that starts before `hasta` and
// ends after `desde`, so multi-day events show on every day they cover.
router.get('/citas', async (req, res) => {
  const desde = parseInstant(req.query.desde);
  const hasta = parseInstant(req.query.hasta);
  if (!desde || !hasta || hasta <= desde) {
    return res.status(400).json({ message: 'El rango de fechas no es válido.' });
  }
  if (hasta - desde > MAX_RANGE_DAYS * DAY_MS) {
    return res.status(400).json({ message: 'El rango de fechas es demasiado largo.' });
  }

  try {
    const result = await pool.query(
      `${CITA_SELECT} WHERE c.consultorio_id = $3 AND c.inicio < $2 AND c.fin > $1 ORDER BY c.inicio, c.fin`,
      [desde.toISOString(), hasta.toISOString(), req.consultorioId]
    );
    res.json(result.rows);
  } catch (err) {
    console.error('Error fetching citas:', err);
    sendServerError(res, err, 'No se pudieron cargar las citas.');
  }
});

router.post('/citas', async (req, res) => {
  const { cita, error } = cleanCitaInput(req.body);
  if (error) return res.status(400).json({ message: error });

  try {
    const result = await pool.query(
      `INSERT INTO citas (id_pac, titulo, categoria, inicio, fin, todo_el_dia, estado, notas, consultorio_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING id_cita`,
      [cita.id_pac, cita.titulo, cita.categoria, cita.inicio, cita.fin, cita.todo_el_dia, cita.estado, cita.notas, req.consultorioId]
    );
    res.status(201).json(await fetchCita(result.rows[0].id_cita, req.consultorioId));
  } catch (err) {
    console.error('Error creating cita:', err);
    sendCitaError(res, err, 'No se pudo guardar la cita.');
  }
});

// Creates every occurrence of a repeating cita in one transaction (all or
// nothing), sharing a new serie_id. Body: the cita fields plus
// ocurrencias: [{ inicio, fin }, …].
router.post('/citas/serie', async (req, res) => {
  const ocurrencias = req.body?.ocurrencias;
  if (!Array.isArray(ocurrencias) || ocurrencias.length < 2) {
    return res.status(400).json({ message: 'Una serie necesita al menos dos citas.' });
  }
  if (ocurrencias.length > MAX_SERIE) {
    return res.status(400).json({ message: `Una serie puede tener como máximo ${MAX_SERIE} citas. Acorta la fecha de fin.` });
  }
  const citas = [];
  for (const o of ocurrencias) {
    const { cita, error } = cleanCitaInput({ ...req.body, inicio: o?.inicio, fin: o?.fin });
    if (error) return res.status(400).json({ message: error });
    citas.push(cita);
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const serie = await client.query('SELECT uuid_generate_v4() AS id');
    const serieId = serie.rows[0].id;
    for (const c of citas) {
      await client.query(
        `INSERT INTO citas (id_pac, titulo, categoria, inicio, fin, todo_el_dia, estado, notas, serie_id, consultorio_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        [c.id_pac, c.titulo, c.categoria, c.inicio, c.fin, c.todo_el_dia, c.estado, c.notas, serieId, req.consultorioId]
      );
    }
    await client.query('COMMIT');
    const result = await pool.query(`${CITA_SELECT} WHERE c.serie_id = $1 ORDER BY c.inicio`, [serieId]);
    res.status(201).json(result.rows);
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('Error creating cita series:', err);
    sendCitaError(res, err, 'No se pudo guardar la serie de citas.');
  } finally {
    client.release();
  }
});

router.put('/citas/:id', async (req, res) => {
  const { id } = req.params;
  if (!UUID_PATTERN.test(id)) return res.status(404).json({ message: 'Cita no encontrada.' });

  const { cita, error } = cleanCitaInput(req.body);
  if (error) return res.status(400).json({ message: error });

  // "Esta y las siguientes": the later citas of the series get the same
  // patient / title / category / notes, are moved by the same amount as
  // this one, and take its new duration. Each keeps its own estado.
  if (req.query.alcance === 'siguientes') {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const current = await client.query(
        'SELECT inicio, serie_id FROM citas WHERE id_cita = $1 AND consultorio_id = $2 FOR UPDATE',
        [id, req.consultorioId]
      );
      if (current.rowCount === 0) {
        await client.query('ROLLBACK');
        return res.status(404).json({ message: 'Cita no encontrada.' });
      }
      // the select above already proved this cita (and so its series) is ours
      const { inicio: oldInicio, serie_id: serieId } = current.rows[0];
      const shiftMs = new Date(cita.inicio) - oldInicio;
      const durationMs = new Date(cita.fin) - new Date(cita.inicio);
      if (serieId) {
        await client.query(
          `UPDATE citas SET id_pac = $1, titulo = $2, categoria = $3, todo_el_dia = $4, notas = $5,
             inicio = inicio + ($6 || ' milliseconds')::interval,
             fin = inicio + ($6 || ' milliseconds')::interval + ($7 || ' milliseconds')::interval
           WHERE serie_id = $8 AND inicio > $9 AND id_cita <> $10`,
          [cita.id_pac, cita.titulo, cita.categoria, cita.todo_el_dia, cita.notas, String(shiftMs), String(durationMs), serieId, oldInicio, id]
        );
      }
      await client.query(
        `UPDATE citas SET id_pac = $1, titulo = $2, categoria = $3, inicio = $4, fin = $5,
           todo_el_dia = $6, estado = $7, notas = $8
         WHERE id_cita = $9`,
        [cita.id_pac, cita.titulo, cita.categoria, cita.inicio, cita.fin, cita.todo_el_dia, cita.estado, cita.notas, id]
      );
      await client.query('COMMIT');
      const result = serieId
        ? await pool.query(`${CITA_SELECT} WHERE c.serie_id = $1 ORDER BY c.inicio`, [serieId])
        : await pool.query(`${CITA_SELECT} WHERE c.id_cita = $1`, [id]);
      return res.json(result.rows);
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      console.error('Error updating cita series:', err);
      return sendCitaError(res, err, 'No se pudieron guardar los cambios de la serie.');
    } finally {
      client.release();
    }
  }

  try {
    const result = await pool.query(
      `UPDATE citas SET id_pac = $1, titulo = $2, categoria = $3, inicio = $4, fin = $5,
         todo_el_dia = $6, estado = $7, notas = $8
       WHERE id_cita = $9 AND consultorio_id = $10`,
      [cita.id_pac, cita.titulo, cita.categoria, cita.inicio, cita.fin, cita.todo_el_dia, cita.estado, cita.notas, id, req.consultorioId]
    );
    if (result.rowCount === 0) return res.status(404).json({ message: 'Cita no encontrada.' });
    res.json(await fetchCita(id, req.consultorioId));
  } catch (err) {
    console.error('Error updating cita:', err);
    sendCitaError(res, err, 'No se pudieron guardar los cambios de la cita.');
  }
});

router.delete('/citas/:id', async (req, res) => {
  const { id } = req.params;
  if (!UUID_PATTERN.test(id)) return res.status(404).json({ message: 'Cita no encontrada.' });

  try {
    // "Esta y las siguientes": this cita and every later one of its series.
    if (req.query.alcance === 'siguientes') {
      const result = await pool.query(
        `DELETE FROM citas WHERE consultorio_id = $2 AND (id_cita = $1
           OR (serie_id IS NOT NULL
               AND serie_id = (SELECT serie_id FROM citas WHERE id_cita = $1 AND consultorio_id = $2)
               AND inicio > (SELECT inicio FROM citas WHERE id_cita = $1 AND consultorio_id = $2)))
         RETURNING id_cita`,
        [id, req.consultorioId]
      );
      if (result.rowCount === 0) return res.status(404).json({ message: 'Cita no encontrada.' });
      return res.json({ ids: result.rows.map((r) => r.id_cita) });
    }
    const result = await pool.query(
      'DELETE FROM citas WHERE id_cita = $1 AND consultorio_id = $2 RETURNING id_cita',
      [id, req.consultorioId]
    );
    if (result.rowCount === 0) return res.status(404).json({ message: 'Cita no encontrada.' });
    res.json({ id_cita: result.rows[0].id_cita, ids: [result.rows[0].id_cita] });
  } catch (err) {
    console.error('Error deleting cita:', err);
    sendServerError(res, err, 'No se pudo eliminar la cita.');
  }
});

// ---- Categorías de citas ----------------------------------------------------
// The calendar's categories, editable from the page: name, color, whether
// they're for patient citas (con_paciente) or other events, and order.
// citas.categoria references id_categoria, so a category can only be
// deleted once no cita uses it (DELETE takes ?mover_a= to move them first).
// At least one patient category and one event category always remain.

const COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;

function cleanCategoriaInput(body) {
  const nombre = typeof body?.nombre === 'string' ? body.nombre.trim() : '';
  if (!nombre) return { error: 'Escribe un nombre para la categoría.' };
  if (nombre.length > 40) return { error: 'El nombre es demasiado largo (máximo 40 caracteres).' };
  const color = typeof body?.color === 'string' ? body.color.trim() : '';
  if (!COLOR_PATTERN.test(color)) return { error: 'El color no es válido.' };
  return { categoria: { nombre, color, con_paciente: body?.con_paciente !== false } };
}

// Each category with how many citas use it (so the page can ask where to
// move them before deleting).
const CATEGORIA_SELECT = `
  SELECT k.*, (SELECT count(*)::int FROM citas c WHERE c.categoria = k.id_categoria AND c.consultorio_id = k.consultorio_id) AS citas
  FROM categorias k
`;

router.get('/categorias', async (req, res) => {
  try {
    const result = await pool.query(`${CATEGORIA_SELECT} WHERE k.consultorio_id = $1 ORDER BY k.orden, k.nombre`, [
      req.consultorioId,
    ]);
    res.json(result.rows);
  } catch (err) {
    console.error('Error fetching categorias:', err);
    sendServerError(res, err, 'No se pudieron cargar las categorías.');
  }
});

router.post('/categorias', async (req, res) => {
  const { categoria, error } = cleanCategoriaInput(req.body);
  if (error) return res.status(400).json({ message: error });
  try {
    // A short random id; the name can change later without touching citas.
    const id = `cat_${Math.random().toString(36).slice(2, 10)}`;
    await pool.query(
      `INSERT INTO categorias (id_categoria, nombre, color, con_paciente, consultorio_id, orden)
       VALUES ($1, $2, $3, $4, $5, (SELECT COALESCE(max(orden), 0) + 1 FROM categorias WHERE consultorio_id = $5))`,
      [id, categoria.nombre, categoria.color, categoria.con_paciente, req.consultorioId]
    );
    const result = await pool.query(`${CATEGORIA_SELECT} WHERE k.id_categoria = $1 AND k.consultorio_id = $2`, [id, req.consultorioId]);
    res.status(201).json(result.rows[0]);
  } catch (err) {
    console.error('Error creating categoria:', err);
    sendServerError(res, err, 'No se pudo crear la categoría.');
  }
});

// New order: body { ids: [...] } with every category id, first to last.
router.put('/categorias/orden', async (req, res) => {
  const ids = req.body?.ids;
  if (!Array.isArray(ids) || ids.some((id) => typeof id !== 'string')) {
    return res.status(400).json({ message: 'El orden no es válido.' });
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    for (let i = 0; i < ids.length; i += 1) {
      await client.query(
        'UPDATE categorias SET orden = $1 WHERE id_categoria = $2 AND consultorio_id = $3',
        [i + 1, ids[i], req.consultorioId]
      );
    }
    await client.query('COMMIT');
    const result = await pool.query(`${CATEGORIA_SELECT} WHERE k.consultorio_id = $1 ORDER BY k.orden, k.nombre`, [
      req.consultorioId,
    ]);
    res.json(result.rows);
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('Error reordering categorias:', err);
    sendServerError(res, err, 'No se pudo cambiar el orden.');
  } finally {
    client.release();
  }
});

// Counts the categories of one kind, other than `exceptId`.
async function countOthersOfKind(conPaciente, exceptId, consultorioId) {
  const r = await pool.query(
    'SELECT count(*)::int AS n FROM categorias WHERE con_paciente = $1 AND id_categoria <> $2 AND consultorio_id = $3',
    [conPaciente, exceptId, consultorioId]
  );
  return r.rows[0].n;
}

const LAST_OF_KIND = (conPaciente) =>
  conPaciente
    ? 'Tiene que quedar al menos una categoría para citas con paciente.'
    : 'Tiene que quedar al menos una categoría para otros eventos.';

router.put('/categorias/:id', async (req, res) => {
  const { id } = req.params;
  const { categoria, error } = cleanCategoriaInput(req.body);
  if (error) return res.status(400).json({ message: error });
  try {
    const current = await pool.query(
      'SELECT con_paciente FROM categorias WHERE id_categoria = $1 AND consultorio_id = $2',
      [id, req.consultorioId]
    );
    if (current.rowCount === 0) return res.status(404).json({ message: 'Categoría no encontrada.' });
    const was = current.rows[0].con_paciente;
    if (was !== categoria.con_paciente && (await countOthersOfKind(was, id, req.consultorioId)) === 0) {
      return res.status(400).json({ message: LAST_OF_KIND(was) });
    }
    await pool.query(
      'UPDATE categorias SET nombre = $1, color = $2, con_paciente = $3 WHERE id_categoria = $4 AND consultorio_id = $5',
      [categoria.nombre, categoria.color, categoria.con_paciente, id, req.consultorioId]
    );
    const result = await pool.query(`${CATEGORIA_SELECT} WHERE k.id_categoria = $1 AND k.consultorio_id = $2`, [id, req.consultorioId]);
    res.json(result.rows[0]);
  } catch (err) {
    console.error('Error updating categoria:', err);
    sendServerError(res, err, 'No se pudo guardar la categoría.');
  }
});

router.delete('/categorias/:id', async (req, res) => {
  const { id } = req.params;
  const moverA = typeof req.query.mover_a === 'string' && req.query.mover_a ? req.query.mover_a : null;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const current = await client.query(
      `SELECT con_paciente,
         (SELECT count(*)::int FROM citas WHERE categoria = $1 AND consultorio_id = $2) AS citas
       FROM categorias WHERE id_categoria = $1 AND consultorio_id = $2 FOR UPDATE`,
      [id, req.consultorioId]
    );
    if (current.rowCount === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ message: 'Categoría no encontrada.' });
    }
    const { con_paciente: conPaciente, citas } = current.rows[0];
    if ((await countOthersOfKind(conPaciente, id, req.consultorioId)) === 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ message: LAST_OF_KIND(conPaciente) });
    }
    if (citas > 0) {
      if (!moverA || moverA === id) {
        await client.query('ROLLBACK');
        return res.status(409).json({ message: 'Esta categoría tiene citas. Elige a qué categoría pasarlas.', citas });
      }
      const target = await client.query('SELECT 1 FROM categorias WHERE id_categoria = $1 AND consultorio_id = $2', [
        moverA,
        req.consultorioId,
      ]);
      if (target.rowCount === 0) {
        await client.query('ROLLBACK');
        return res.status(400).json({ message: 'La categoría de destino no existe.' });
      }
      await client.query('UPDATE citas SET categoria = $1 WHERE categoria = $2 AND consultorio_id = $3', [
        moverA,
        id,
        req.consultorioId,
      ]);
    }
    await client.query('DELETE FROM categorias WHERE id_categoria = $1 AND consultorio_id = $2', [id, req.consultorioId]);
    await client.query('COMMIT');
    res.json({ id_categoria: id, movidas: citas, mover_a: citas > 0 ? moverA : null });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('Error deleting categoria:', err);
    sendServerError(res, err, 'No se pudo eliminar la categoría.');
  } finally {
    client.release();
  }
});

module.exports = router;
