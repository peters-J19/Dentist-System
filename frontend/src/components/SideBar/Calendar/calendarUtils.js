// Shared definitions for the calendar: cita categories (loaded from the
// database, with defaults), estados, Spanish names, and small date helpers. All date helpers work on
// the browser's local time — a cita's inicio/fin arrive as UTC instants
// from the backend and are shown in local time.

// Cita categories come from the database (GET /categorias) and can be
// edited on the page. Until they load, these defaults (the same six the
// table starts with) are used. setCategories() replaces the list in place,
// so every module that imported CATEGORIES / CATEGORY_BY_ID sees the new
// ones; Calendar.js then re-renders the views. `patient` = for citas with
// a patient (false = for other events).
const DEFAULT_CATEGORIES = [
  { id: 'consulta', label: 'Consulta', color: '#2f9c78', patient: true },
  { id: 'limpieza', label: 'Limpieza', color: '#2b86d1', patient: true },
  { id: 'tratamiento', label: 'Tratamiento', color: '#8e5bd0', patient: true },
  { id: 'control', label: 'Control', color: '#d9822b', patient: true },
  { id: 'urgencia', label: 'Urgencia', color: '#d9534f', patient: true },
  { id: 'personal', label: 'Personal', color: '#6b7f78', patient: false },
];
export const CATEGORIES = [...DEFAULT_CATEGORIES];
export const CATEGORY_BY_ID = Object.fromEntries(CATEGORIES.map((c) => [c.id, c]));
const UNKNOWN_CATEGORY = { id: '', label: 'Sin categoría', color: '#8a9a94', patient: true };

export const categoryOf = (id) => CATEGORY_BY_ID[id] || UNKNOWN_CATEGORY;

export function setCategories(rows) {
  const list = rows.map((r) => ({
    id: r.id_categoria,
    label: r.nombre,
    color: r.color,
    patient: r.con_paciente,
    citas: r.citas,
  }));
  CATEGORIES.splice(0, CATEGORIES.length, ...list);
  Object.keys(CATEGORY_BY_ID).forEach((k) => delete CATEGORY_BY_ID[k]);
  list.forEach((c) => {
    CATEGORY_BY_ID[c.id] = c;
  });
}

// Colors offered for categories: picked to read well as chip tints and
// solid bars on the calendar.
export const CATEGORY_COLORS = [
  '#2f9c78', '#2b86d1', '#8e5bd0', '#d9822b', '#d9534f', '#6b7f78',
  '#c2477a', '#1f9bb3', '#6a8f2c', '#b8860b', '#5b6ee1', '#a0522d',
];

export const ESTADOS = [
  { id: 'programada', label: 'Programada' },
  { id: 'confirmada', label: 'Confirmada' },
  { id: 'completada', label: 'Completada' },
  { id: 'no_asistio', label: 'No asistió' },
  { id: 'cancelada', label: 'Cancelada' },
];
export const ESTADO_BY_ID = Object.fromEntries(ESTADOS.map((e) => [e.id, e]));

export const MESES = [
  'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
  'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre',
];
export const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
// Monday-first short labels, for grid headers.
export const DIAS_CORTOS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];

export const cap = (text) => (text ? text[0].toUpperCase() + text.slice(1) : text);

export function startOfDay(date) {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d;
}

export function addDays(date, days) {
  const d = new Date(date);
  d.setDate(d.getDate() + days);
  return d;
}

export function addMinutes(date, minutes) {
  return new Date(date.getTime() + minutes * 60000);
}

// Monday of the week containing `date`.
export function startOfWeek(date) {
  const d = startOfDay(date);
  return addDays(d, -((d.getDay() + 6) % 7));
}

export const sameDay = (a, b) =>
  a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

// "2026-11-18" for a local date; used as a key for grouping by day.
export function dayKey(date) {
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${m}-${d}`;
}

export function formatTime(date) {
  return `${date.getHours()}:${String(date.getMinutes()).padStart(2, '0')}`;
}

// "jueves 20 de noviembre" (plus the year when it isn't this year).
export function formatLongDate(date, { withYear = false } = {}) {
  const base = `${DIAS[date.getDay()]} ${date.getDate()} de ${MESES[date.getMonth()]}`;
  return withYear || date.getFullYear() !== new Date().getFullYear() ? `${base} de ${date.getFullYear()}` : base;
}

// "Hoy", "Mañana", "Ayer" or null.
export function relativeDayName(date, today = new Date()) {
  const diff = Math.round((startOfDay(date) - startOfDay(today)) / 86400000);
  if (diff === 0) return 'Hoy';
  if (diff === 1) return 'Mañana';
  if (diff === -1) return 'Ayer';
  return null;
}

// Every cita gets Date objects for inicio/fin once, when it arrives.
export function withDates(cita) {
  return { ...cita, start: new Date(cita.inicio), end: new Date(cita.fin) };
}

// Does the cita cover any part of the local day `date`?
export function citaOnDay(cita, date) {
  const dayStart = startOfDay(date);
  const dayEnd = addDays(dayStart, 1);
  return cita.start < dayEnd && cita.end > dayStart;
}

// What the calendar shows as the cita's name: the patient, or the event's
// title when there's no patient.
export function citaName(cita) {
  if (cita.id_pac) return [cita.nombre, cita.apellidos].filter(Boolean).join(' ') || 'Paciente';
  return cita.titulo || 'Evento';
}

// ---- Repeating citas ----
export const REPEAT_OPTIONS = [
  { id: 'none', label: 'No se repite' },
  { id: 'weekly', label: 'Cada semana', weeks: 1 },
  { id: 'biweekly', label: 'Cada 2 semanas', weeks: 2 },
  { id: 'monthly', label: 'Cada mes' },
];
// Monday-first weekday buttons, with their JS getDay() values.
export const WEEKDAYS = [
  { day: 1, short: 'L', label: 'lunes' },
  { day: 2, short: 'M', label: 'martes' },
  { day: 3, short: 'X', label: 'miércoles' },
  { day: 4, short: 'J', label: 'jueves' },
  { day: 5, short: 'V', label: 'viernes' },
  { day: 6, short: 'S', label: 'sábado' },
  { day: 0, short: 'D', label: 'domingo' },
];
export const MAX_SERIE = 200;

const daysInMonth = (y, m) => new Date(y, m + 1, 0).getDate();

// Local-midnight dates of a repeating cita, from `first` to `until`
// (inclusive). Weekly / every 2 weeks: the chosen weekdays (`days`, getDay
// values) of every 1st / 2nd week, counted from the week of `first`.
// Monthly: the same day of the month as `first`, or the month's last day
// when it's shorter. Stops one past MAX_SERIE so callers can tell it's
// too many.
export function repeatDates(first, { freq, days, until }) {
  const start = startOfDay(first);
  const end = startOfDay(until);
  const dates = [];
  if (freq === 'monthly') {
    for (let k = 0; dates.length <= MAX_SERIE; k += 1) {
      const y = start.getFullYear();
      const m = start.getMonth() + k;
      const target = new Date(y, m, 1);
      const d = new Date(target.getFullYear(), target.getMonth(), Math.min(start.getDate(), daysInMonth(target.getFullYear(), target.getMonth())));
      if (d > end) break;
      dates.push(d);
    }
    return dates;
  }
  const step = freq === 'biweekly' ? 14 : 7;
  for (let week = startOfWeek(start); week <= end && dates.length <= MAX_SERIE; week = addDays(week, step)) {
    for (let i = 0; i < 7; i += 1) {
      const d = addDays(week, i);
      if (d >= start && d <= end && days.includes(d.getDay())) dates.push(d);
    }
  }
  return dates;
}

export function durationLabel(minutes) {
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}
