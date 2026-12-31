// Fecha de nacimiento field for the Ficha Clinica profile. Two ways in:
// - Type it: a text box that reads DD/MM/AAAA, digits only, slashes added
//   as you go.
// - Pick it: the age chip + calendar icon is a button that opens a pop-up
//   with three scrolling columns (día / mes / año) and Aceptar / Cancelar.
// The value handed back is 'YYYY-MM-DD' once the typed date is complete and
// real; while it's partial or impossible (31/02/…) it's the typed text
// as-is, so the page sees it as changed and Guardar can refuse it.
// Never touches Date objects for the stored value (see the date-column note
// in dataRoutes.js: fecha_nac is a plain calendar date).
import React, { useEffect, useRef, useState } from 'react';
import { LuCalendarDays, LuChevronUp, LuChevronDown } from 'react-icons/lu';
import './BirthDateField.css';

const MESES = [
  'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
  'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre',
];
const ISO_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const MIN_YEAR = 1900;
const ROW_HEIGHT = 46;

const pad = (n) => String(n).padStart(2, '0');
const daysIn = (y, m) => new Date(y, m, 0).getDate();
const toIso = ({ y, m, d }) => `${y}-${pad(m)}-${pad(d)}`;

function todayParts() {
  const now = new Date();
  return { y: now.getFullYear(), m: now.getMonth() + 1, d: now.getDate() };
}

const compare = (a, b) => a.y - b.y || a.m - b.m || a.d - b.d;

function parseIso(value) {
  const match = ISO_PATTERN.exec(value || '');
  return match ? { y: Number(match[1]), m: Number(match[2]), d: Number(match[3]) } : null;
}

// Whole years from a birth date to today, compared as plain calendar dates.
function ageOf(date) {
  const today = todayParts();
  let age = today.y - date.y;
  if (today.m < date.m || (today.m === date.m && today.d < date.d)) age -= 1;
  return age;
}

// What the text box shows for a value: DD/MM/AAAA for a stored date,
// otherwise the partial text she's typing.
function displayText(value) {
  const date = parseIso(value);
  return date ? `${pad(date.d)}/${pad(date.m)}/${date.y}` : value || '';
}

// Turns whatever was typed into "DD/MM/AAAA" form (slashes only between
// groups that have started, so Backspace never gets stuck on a slash),
// and into 'YYYY-MM-DD' when it's a complete, real date.
function fromTyped(text) {
  const digits = text.replace(/\D/g, '').slice(0, 8);
  let formatted = digits.slice(0, 2);
  if (digits.length > 2) formatted += `/${digits.slice(2, 4)}`;
  if (digits.length > 4) formatted += `/${digits.slice(4)}`;
  if (digits.length === 8) {
    const date = { d: Number(digits.slice(0, 2)), m: Number(digits.slice(2, 4)), y: Number(digits.slice(4)) };
    if (date.m >= 1 && date.m <= 12 && date.d >= 1 && date.d <= daysIn(date.y, date.m)) return toIso(date);
  }
  return formatted;
}

// For a complete but impossible typed date (31/02/1990), the nearest real
// one (28/02/1990), so the pop-up opens close to what she meant.
function nearestFromTyped(value) {
  const digits = (value || '').replace(/\D/g, '');
  if (digits.length !== 8) return null;
  const today = todayParts();
  const y = Math.min(Math.max(Number(digits.slice(4)), MIN_YEAR), today.y);
  const m = Math.min(Math.max(Number(digits.slice(2, 4)), 1), 12);
  const d = Math.min(Math.max(Number(digits.slice(0, 2)), 1), daysIn(y, m));
  const date = { y, m, d };
  return compare(date, today) > 0 ? null : date;
}

function BirthDateField({ id, name, value, onChange, invalid = false }) {
  const [open, setOpen] = useState(false);
  const date = parseIso(value);
  const isFuture = date && compare(date, todayParts()) > 0;
  const looksWrong = !date && (value || '').length === 10;
  const age = date && !isFuture ? ageOf(date) : null;

  const emit = (next) => onChange({ target: { name, value: next } });

  return (
    <span className={`bdf${invalid || looksWrong || isFuture ? ' is-invalid' : ''}`}>
      <input
        id={id}
        name={name}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        placeholder="dd/mm/aaaa"
        maxLength={10}
        value={displayText(value)}
        onChange={(e) => emit(fromTyped(e.target.value))}
      />
      <button
        type="button"
        className="bdf-open"
        onClick={() => setOpen(true)}
        title="Elegir la fecha en el calendario"
        aria-label="Elegir la fecha en el calendario"
      >
        {age !== null && <span className="bdf-age">{age} {age === 1 ? 'año' : 'años'}</span>}
        <LuCalendarDays aria-hidden="true" />
      </button>
      {open && (
        <BirthDatePicker
          initial={date && !isFuture ? date : nearestFromTyped(value)}
          onCancel={() => setOpen(false)}
          onAccept={(picked) => {
            emit(toIso(picked));
            setOpen(false);
          }}
        />
      )}
    </span>
  );
}

// The pop-up: Día / Mes / Año columns that scroll (wheel, click a value, or
// the arrows) under a highlighted band; Aceptar applies, Cancelar / Escape /
// clicking outside leave the date as it was.
function BirthDatePicker({ initial, onAccept, onCancel }) {
  const today = todayParts();
  const [draft, setDraft] = useState(() => initial || { y: today.y - 30, m: 1, d: 1 });
  const lists = { d: useRef(null), m: useRef(null), y: useRef(null) };
  const settleTimers = useRef({});

  const years = [];
  for (let y = today.y; y >= MIN_YEAR; y -= 1) years.push(y);
  const options = {
    d: Array.from({ length: daysIn(draft.y, draft.m) }, (_, i) => i + 1),
    m: MESES.map((_, i) => i + 1),
    y: years,
  };
  const isFuture = compare(draft, today) > 0;

  // Keeps the day valid for the month (31 → 28 in February, etc.).
  const update = (col, v) =>
    setDraft((prev) => {
      const next = { ...prev, [col]: v };
      next.d = Math.min(next.d, daysIn(next.y, next.m));
      return next;
    });

  const scrollColumn = (col, behavior) => {
    const el = lists[col].current;
    const index = options[col].indexOf(draft[col]);
    if (el && index >= 0) el.scrollTo({ top: index * ROW_HEIGHT, behavior });
  };

  // Line every column up with the draft whenever it changes. (A scroll that
  // set the value lands on the same spot, so this doesn't fight it.)
  useEffect(() => {
    ['d', 'm', 'y'].forEach((col) => scrollColumn(col, 'smooth'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft]);

  useEffect(() => {
    ['d', 'm', 'y'].forEach((col) => scrollColumn(col, 'auto'));
    const onKey = (e) => {
      if (e.key === 'Escape') onCancel();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // After a wheel/drag scroll settles, whatever sits in the band is chosen.
  const handleScroll = (col) => {
    clearTimeout(settleTimers.current[col]);
    settleTimers.current[col] = setTimeout(() => {
      const el = lists[col].current;
      if (!el) return;
      const v = options[col][Math.round(el.scrollTop / ROW_HEIGHT)];
      if (v !== undefined && v !== draft[col]) update(col, v);
    }, 100);
  };

  const step = (col, dir) => {
    const list = options[col];
    const index = Math.min(Math.max(list.indexOf(draft[col]) + dir, 0), list.length - 1);
    update(col, list[index]);
  };

  const columns = [
    ['d', 'Día', (v) => v],
    ['m', 'Mes', (v) => MESES[v - 1]],
    ['y', 'Año', (v) => v],
  ];

  const age = ageOf(draft);

  return (
    <div className="bdf-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onCancel()}>
      <div className="bdf-dialog" role="dialog" aria-modal="true" aria-labelledby="bdf-title">
        <h3 id="bdf-title">Fecha de nacimiento</h3>
        <p className="bdf-sub">Gira cada columna con la rueda del ratón, o toca un valor.</p>

        <div className="bdf-wheels">
          {columns.map(([col, label, format]) => (
            <div className="bdf-col" key={col}>
              <span className="bdf-col-label">{label}</span>
              <button type="button" className="bdf-arrow is-up" onClick={() => step(col, -1)} aria-label={`${label}: anterior`}>
                <LuChevronUp />
              </button>
              <div className="bdf-list" ref={lists[col]} onScroll={() => handleScroll(col)}>
                {options[col].map((v) => (
                  <button
                    type="button"
                    key={v}
                    className={v === draft[col] ? 'is-selected' : undefined}
                    onClick={() => update(col, v)}
                  >
                    {format(v)}
                  </button>
                ))}
              </div>
              <button type="button" className="bdf-arrow is-down" onClick={() => step(col, 1)} aria-label={`${label}: siguiente`}>
                <LuChevronDown />
              </button>
            </div>
          ))}
        </div>

        <div className={`bdf-summary${isFuture ? ' is-bad' : ''}`}>
          {isFuture ? (
            <span>Esa fecha todavía no ha llegado</span>
          ) : (
            <>
              <span>
                {draft.d} de {MESES[draft.m - 1].toLowerCase()} de {draft.y}
              </span>
              <b>
                {age} {age === 1 ? 'año' : 'años'}
              </b>
            </>
          )}
        </div>

        <div className="bdf-actions">
          <button type="button" className="bdf-btn bdf-btn--ghost" onClick={onCancel}>
            Cancelar
          </button>
          <button type="button" className="bdf-btn bdf-btn--main" onClick={() => onAccept(draft)} disabled={isFuture}>
            Aceptar
          </button>
        </div>
      </div>
    </div>
  );
}

export default BirthDateField;
