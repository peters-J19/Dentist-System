// checks one consultorio can't see or touch another's data: node check-isolation.js
// uses the real database with two throwaway consultorios and removes them after
require('dotenv').config({ quiet: true });
const assert = require('assert');
const express = require('express');
const pool = require('./db');

async function main() {
  const make = async (nombre) =>
    (await pool.query('INSERT INTO consultorios (nombre) VALUES ($1) RETURNING id', [nombre])).rows[0].id;
  const a = await make('check A');
  const b = await make('check B');
  for (const id of [a, b]) {
    await pool.query(
      `INSERT INTO categorias (consultorio_id, id_categoria, nombre, color, con_paciente, orden) VALUES
       ($1, 'consulta', 'Consulta', '#000000', true, 1), ($1, 'personal', 'Personal', '#000000', false, 2)`,
      [id]
    );
  }

  const app = express();
  app.use(express.json());
  // stands in for auth.js
  app.use((req, res, next) => {
    req.consultorioId = req.headers['x-as'];
    next();
  });
  app.use(require('./routes/dataRoutes'));
  const server = app.listen(0);
  const call = async (as, method, path, body) => {
    const res = await fetch(`http://localhost:${server.address().port}${path}`, {
      method,
      headers: { 'x-as': as, 'Content-Type': 'application/json' },
      body: body && JSON.stringify(body),
    });
    return { status: res.status, body: await res.json() };
  };

  try {
    const patient = { nombre: 'Prueba', apellidos: 'Aislada' };
    const p = (await call(a, 'POST', '/add-patient', patient)).body;
    const times = { inicio: '2030-01-07T13:00:00Z', fin: '2030-01-07T14:00:00Z' };
    const c = (await call(a, 'POST', '/citas', { ...times, id_pac: p.id_pac })).body;
    assert(p.id_pac && c.id_cita, 'owner could not create');
    const range = '/citas?desde=2030-01-01T00:00:00Z&hasta=2030-02-01T00:00:00Z';

    assert.strictEqual((await call(b, 'GET', '/patients/minimal')).body.length, 0);
    assert.strictEqual((await call(b, 'GET', range)).body.length, 0);
    assert.strictEqual((await call(b, 'GET', `/patients/${p.id_pac}`)).status, 404);
    assert.strictEqual((await call(b, 'PUT', `/patients/${p.id_pac}`, patient)).status, 404);
    assert.strictEqual((await call(b, 'PUT', `/patients/${p.id_pac}/color`, { color: null })).status, 404);
    assert.strictEqual((await call(b, 'DELETE', `/patients/${p.id_pac}`)).status, 404);
    assert.strictEqual((await call(b, 'PUT', `/citas/${c.id_cita}`, { ...times, titulo: 'x' })).status, 404);
    assert.strictEqual((await call(b, 'PUT', `/citas/${c.id_cita}?alcance=siguientes`, { ...times, titulo: 'x' })).status, 404);
    assert.strictEqual((await call(b, 'DELETE', `/citas/${c.id_cita}`)).status, 404);
    assert.strictEqual((await call(b, 'DELETE', `/citas/${c.id_cita}?alcance=siguientes`)).status, 404);
    // b can't book a's patient
    assert.strictEqual((await call(b, 'POST', '/citas', { ...times, id_pac: p.id_pac })).status, 400);

    // same category id in both, changing b's leaves a's alone
    const rename = { nombre: 'De B', color: '#111111', con_paciente: true };
    assert.strictEqual((await call(b, 'PUT', '/categorias/consulta', rename)).status, 200);
    const mine = (await call(a, 'GET', '/categorias')).body;
    assert.strictEqual(mine.length, 2);
    assert.strictEqual(mine[0].nombre, 'Consulta');
    assert.strictEqual(mine[0].citas, 1);

    assert.strictEqual((await call(a, 'GET', range)).body.length, 1);
    assert.strictEqual((await call(a, 'DELETE', `/patients/${p.id_pac}`)).status, 200);
    console.log('isolation ok');
  } finally {
    server.close();
    for (const table of ['citas', 'pacientes', 'categorias']) {
      await pool.query(`DELETE FROM ${table} WHERE consultorio_id = ANY($1)`, [[a, b]]);
    }
    await pool.query('DELETE FROM consultorios WHERE id = ANY($1)', [[a, b]]);
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
