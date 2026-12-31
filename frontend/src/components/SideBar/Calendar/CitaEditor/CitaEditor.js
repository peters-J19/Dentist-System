// Pop-up for creating or editing a cita. Two kinds: "Cita con paciente"
// (pick a patient from SideBar's patient cache, a patient category, an
// optional motivo) and "Otro evento" (no patient, a required title, an
// event category — chips shown when there's more than one — optionally all
// day). Categories come from the database (editable in the calendar). Time is picked as a date (mini
// month), a start time (15-minute steps) and a duration: quick chips, any
// hours + minutes ("Otra": free typing, checked as you type — an invalid
// box and its unit turn red, and Guardar explains why instead of saving),
// or by choosing the end time. New citas can
// repeat (cada semana / cada 2 semanas on chosen weekdays, or cada mes)
// until a required end date; a preview lists the dates. Warns — without
// blocking — when any of the times overlaps another cita. Saving calls
// onSave(body, id, scope) or, for a new repeating cita, onSaveSeries(body,
// ocurrencias); both throw on failure so the error shows here while the
// form stays open. Saving an edit to a repeating cita first asks whether
// it applies to "solo esta" or "esta y las siguientes".
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  LuX,
  LuSearch,
  LuCalendarDays,
  LuClock,
  LuTriangleAlert,
  LuUserRound,
  LuCalendarHeart,
  LuTrash2,
  LuArrowLeftRight,
  LuPhone,
  LuRepeat,
} from 'react-icons/lu';
import FichaActions from '../../ClinicalHistory/FichaActions';
import MiniMonth from '../MiniMonth/MiniMonth';
import ScopeDialog from '../ScopeDialog/ScopeDialog';
import CategoryChips from './CategoryChips';
import { avatarFor, patientMatches, toSearchTokens } from '../../patientSearch';
import {
  CATEGORIES,
  DIAS,
  ESTADOS,
  MAX_SERIE,
  MESES,
  REPEAT_OPTIONS,
  WEEKDAYS,
  addDays,
  addMinutes,
  cap,
  citaName,
  durationLabel,
  formatLongDate,
  formatTime,
  repeatDates,
  startOfDay,
} from '../calendarUtils';
import './CitaEditor.css';

const DURATIONS = [15, 30, 45, 60, 90, 120];
const MIN_DURATION = 5;
const MAX_DURATION = 12 * 60;
const MAX_REPEAT_DAYS = 366;
const FIRST_SLOT = 6 * 60;
const LAST_SLOT = 21 * 60 + 45;

const minutesOfDay = (date) => date.getHours() * 60 + date.getMinutes();
const slotLabel = (m) => `${Math.floor(m / 60) % 24}:${String(m % 60).padStart(2, '0')}`;
const shortDate = (d) => `${DIAS[d.getDay()].slice(0, 3)} ${d.getDate()} ${MESES[d.getMonth()].slice(0, 3)}`;

// First category of a kind (patient citas / other events), for new citas.
const firstCategory = (patient) => (CATEGORIES.find((c) => c.patient === patient) || CATEGORIES[0])?.id;

// Fields every form has for repeating; edits never repeat.
const noRepeat = (date) => ({ repeat: 'none', repeatDays: [date.getDay()], until: addDays(date, 28), customDuration: false });

function initialForm(editor) {
  if (editor.mode === 'edit') {
    const c = editor.cita;
    return {
      kind: c.id_pac ? 'patient' : 'event',
      patient: c.id_pac
        ? { id_pac: c.id_pac, nombre: c.nombre, apellidos: c.apellidos, celular: c.celular, telefono: c.telefono }
        : null,
      categoria: c.categoria,
      titulo: c.titulo || '',
      date: startOfDay(c.start),
      startMin: minutesOfDay(c.start),
      duration: c.todo_el_dia ? 30 : Math.max(5, Math.round((c.end - c.start) / 60000)),
      allDay: c.todo_el_dia,
      estado: c.estado,
      notas: c.notas || '',
      ...noRepeat(startOfDay(c.start)),
    };
  }
  const start = editor.start;
  return {
    kind: editor.allDay ? 'event' : 'patient',
    patient: null,
    categoria: firstCategory(!editor.allDay),
    titulo: '',
    date: startOfDay(start),
    startMin: Math.min(Math.max(minutesOfDay(start), FIRST_SLOT), LAST_SLOT),
    duration: 30,
    allDay: Boolean(editor.allDay),
    estado: 'programada',
    notas: '',
    ...noRepeat(startOfDay(start)),
  };
}

// inicio / fin for the form's time on a given day.
function timesOn(form, day) {
  if (form.allDay) return { start: day, end: addDays(day, 1) };
  const start = addMinutes(day, form.startMin);
  return { start, end: addMinutes(start, form.duration) };
}

function CitaEditor({ editor, citas, categories = CATEGORIES, patients, patientsStatus, onSave, onSaveSeries, onDelete, onClose }) {
  const [form, setForm] = useState(() => initialForm(editor));
  const initial = useMemo(() => JSON.stringify(initialForm(editor)), [editor]);
  const dirty = JSON.stringify(form) !== initial;
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  // The date pickers (cita date, repeat end date) are fixed-positioned
  // under their button (the editor body scrolls, which would clip an
  // absolutely positioned popover): { field, top, left } or null.
  const [showDate, setShowDate] = useState(null);
  const [askScope, setAskScope] = useState(false);
  const [query, setQuery] = useState('');
  const [missing, setMissing] = useState({});
  const searchRef = useRef(null);
  const titleRef = useRef(null);
  const dateRef = useRef(null);
  const untilRef = useRef(null);

  const set = (changes) => {
    setForm((prev) => ({ ...prev, ...changes }));
    setError(null);
    setMissing((prev) => {
      const next = { ...prev };
      Object.keys(changes).forEach((k) => delete next[k]);
      return next;
    });
  };

  const isEdit = editor.mode === 'edit';
  const isPatient = form.kind === 'patient';
  // The categories offered: those for this kind, plus the cita's own if it
  // was moved to the other kind later (so editing never hides it).
  const kindCategories = categories.filter((c) => c.patient === isPatient || c.id === form.categoria);

  // First field to fill gets the cursor.
  useEffect(() => {
    if (isEdit) return;
    if (isPatient) searchRef.current?.focus();
    else titleRef.current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form.kind]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      if (askScope) return;
      if (showDate) setShowDate(null);
      else if (!dirty && !saving) onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [dirty, saving, showDate, askScope, onClose]);

  useEffect(() => {
    if (!showDate) return undefined;
    const onDown = (e) => {
      const inside = [dateRef, untilRef].some((r) => r.current && r.current.contains(e.target));
      if (!inside) setShowDate(null);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [showDate]);

  const switchKind = (kind) => {
    if (kind === form.kind) return;
    set(
      kind === 'event'
        ? { kind, patient: null, categoria: firstCategory(false) }
        : { kind, categoria: firstCategory(true), allDay: false }
    );
  };

  const tokens = toSearchTokens(query);
  const results = tokens.length ? patients.filter((p) => patientMatches(p, tokens)).slice(0, 6) : [];

  const { start, end } = timesOn(form, form.date);
  const repeating = !isEdit && form.repeat !== 'none';
  const weekly = form.repeat === 'weekly' || form.repeat === 'biweekly';

  // Every day this cita happens on (just form.date unless it repeats).
  const dates = useMemo(
    () => (repeating ? repeatDates(form.date, { freq: form.repeat, days: form.repeatDays, until: form.until }) : [form.date]),
    [repeating, form.date, form.repeat, form.repeatDays, form.until]
  );
  const occurrences = dates.map((d) => timesOn(form, d));
  const untilTooFar = repeating && form.until > addDays(form.date, MAX_REPEAT_DAYS);
  const tooMany = dates.length > MAX_SERIE;

  // Other non-cancelled citas sharing any of these times (only among the
  // citas the calendar has loaded, i.e. the next weeks).
  const clashes = useMemo(() => {
    if (form.allDay) return [];
    return citas
      .filter(
        (c) =>
          c.estado !== 'cancelada' &&
          (!isEdit || c.id_cita !== editor.cita.id_cita) &&
          !c.todo_el_dia &&
          occurrences.some((o) => c.start < o.end && c.end > o.start)
      )
      .sort((a, b) => a.start - b.start);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [citas, JSON.stringify(occurrences.map((o) => o.start.getTime())), form.duration, isEdit, editor, form.allDay]);

  const slots = useMemo(() => {
    const list = [];
    for (let m = FIRST_SLOT; m <= LAST_SLOT; m += 15) list.push(m);
    if (!list.includes(form.startMin)) list.push(form.startMin);
    return list.sort((a, b) => a - b);
  }, [form.startMin]);

  const customDuration = form.customDuration || !DURATIONS.includes(form.duration);

  // "Otra" duration: the two boxes hold whatever is typed (digits only, up
  // to 2), so typing is never fought; the duration only changes when the
  // typed time is valid. When the duration changes elsewhere (chips, end
  // time), the boxes follow it.
  const [customText, setCustomText] = useState(() => ({
    h: String(Math.floor(form.duration / 60)),
    m: String(form.duration % 60),
  }));
  const typedH = customText.h === '' ? 0 : Number(customText.h);
  const typedM = customText.m === '' ? 0 : Number(customText.m);
  const typedTotal = typedH * 60 + typedM;
  const badH = typedH > 12;
  const badM = typedM > 59;
  const tooShort = !badH && !badM && typedTotal < MIN_DURATION;
  const tooLong = !badH && !badM && typedTotal > MAX_DURATION;
  const durationError = !customDuration
    ? null
    : badM
      ? 'Los minutos van de 0 a 59.'
      : badH || tooLong
        ? 'La duración máxima es de 12 horas.'
        : tooShort
          ? `La duración mínima es de ${MIN_DURATION} minutos.`
          : null;

  useEffect(() => {
    if (typedTotal !== form.duration) {
      setCustomText({ h: String(Math.floor(form.duration / 60)), m: String(form.duration % 60) });
    }
    // Only when the duration itself changes, not on every keystroke.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form.duration]);

  const typeCustom = (field) => (e) => {
    const text = e.target.value.replace(/\D/g, '').slice(0, 2);
    const next = { ...customText, [field]: text };
    setCustomText(next);
    setError(null);
    const h = next.h === '' ? 0 : Number(next.h);
    const m = next.m === '' ? 0 : Number(next.m);
    const total = h * 60 + m;
    if (h <= 12 && m <= 59 && total >= MIN_DURATION && total <= MAX_DURATION) set({ duration: total });
  };

  // End times on offer: every 15 minutes after the start, up to 12 hours or
  // midnight, plus the current end if it's off that grid.
  const endOptions = useMemo(() => {
    const list = [];
    for (let d = 15; d <= MAX_DURATION && form.startMin + d <= 24 * 60; d += 15) list.push(d);
    if (!list.includes(form.duration)) list.push(form.duration);
    return list.sort((a, b) => a - b);
  }, [form.startMin, form.duration]);

  const changeDate = (day) => {
    const date = startOfDay(day);
    const changes = { date };
    if (!form.repeatDays.includes(date.getDay())) changes.repeatDays = [...form.repeatDays, date.getDay()];
    if (form.until <= date) changes.until = addDays(date, 28);
    set(changes);
  };

  const toggleWeekday = (day) => {
    if (day === form.date.getDay()) return; // the cita's own day always repeats
    set({
      repeatDays: form.repeatDays.includes(day) ? form.repeatDays.filter((d) => d !== day) : [...form.repeatDays, day],
    });
  };

  const openPicker = (field) => (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    setShowDate((v) => (v?.field === field ? null : { field, top: r.bottom + 6, left: r.left }));
  };

  const body = () => ({
    id_pac: isPatient ? form.patient.id_pac : null,
    titulo: form.titulo.trim() || null,
    categoria: form.categoria,
    inicio: start.toISOString(),
    fin: end.toISOString(),
    todo_el_dia: form.allDay,
    estado: form.estado,
    notas: form.notas.trim() || null,
  });

  const run = async (action) => {
    setSaving(true);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(err);
      setSaving(false);
    }
  };

  const handleSave = () => {
    const need = {};
    if (isPatient && !form.patient) need.patient = true;
    if (!isPatient && !form.titulo.trim()) need.titulo = true;
    if (Object.keys(need).length) {
      setMissing(need);
      setError({ message: need.patient ? 'Elige el paciente de la cita.' : 'Escribe un título para el evento.' });
      return;
    }
    if (durationError) {
      setError({ message: `La duración no es válida. ${durationError}` });
      return;
    }
    if (repeating) {
      if (untilTooFar) return setError({ message: 'Una serie puede durar como máximo un año. Elige una fecha de fin más cercana.' });
      if (tooMany) return setError({ message: `Son demasiadas citas (máximo ${MAX_SERIE}). Elige una fecha de fin más cercana.` });
      if (dates.length < 2) {
        return setError({ message: 'Con esa fecha de fin solo hay una cita. Elige una fecha de fin más lejana o “No se repite”.' });
      }
      run(() =>
        onSaveSeries(
          body(),
          occurrences.map((o) => ({ inicio: o.start.toISOString(), fin: o.end.toISOString() }))
        )
      );
      return;
    }
    if (isEdit && editor.cita.serie_id) {
      setAskScope(true);
      return;
    }
    run(() => onSave(body(), isEdit ? editor.cita.id_cita : null, 'only'));
  };

  const title = isEdit ? (isPatient ? 'Editar cita' : 'Editar evento') : isPatient ? 'Nueva cita' : 'Nuevo evento';

  return (
    <div className="cita-ed-backdrop">
      <div className="cita-ed" role="dialog" aria-modal="true" aria-labelledby="cita-ed-title">
        <div className="cita-ed-head">
          <h2 id="cita-ed-title">{title}</h2>
          <div className="cita-ed-kind" role="radiogroup" aria-label="Tipo">
            <button type="button" role="radio" aria-checked={isPatient} onClick={() => switchKind('patient')}>
              <LuUserRound aria-hidden="true" />
              Cita con paciente
            </button>
            <button type="button" role="radio" aria-checked={!isPatient} onClick={() => switchKind('event')}>
              <LuCalendarHeart aria-hidden="true" />
              Otro evento
            </button>
          </div>
          <button type="button" className="cita-ed-close" onClick={onClose} aria-label="Cerrar" disabled={saving}>
            <LuX />
          </button>
        </div>

        <div className="cita-ed-body">
          {isPatient && (
            <div className={`cita-ed-field${missing.patient ? ' is-missing' : ''}`}>
              <label htmlFor="cita-ed-search">Paciente</label>
              {form.patient ? (
                <div className="cita-ed-patient" style={{ '--pc': avatarFor(form.patient).color }}>
                  <span className="cita-ed-avatar">{avatarFor(form.patient).initials}</span>
                  <span className="cita-ed-patient-who">
                    <strong>{citaName({ id_pac: true, ...form.patient })}</strong>
                    {(form.patient.celular || form.patient.telefono) && (
                      <small>
                        <LuPhone aria-hidden="true" />
                        {form.patient.celular || form.patient.telefono}
                      </small>
                    )}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      set({ patient: null });
                      setQuery('');
                      setTimeout(() => searchRef.current?.focus(), 0);
                    }}
                  >
                    <LuArrowLeftRight aria-hidden="true" />
                    Cambiar
                  </button>
                </div>
              ) : (
                <div className="cita-ed-search">
                  <LuSearch aria-hidden="true" />
                  <input
                    id="cita-ed-search"
                    ref={searchRef}
                    type="text"
                    autoComplete="off"
                    placeholder="Buscar por nombre o teléfono…"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && results[0]) set({ patient: results[0] });
                    }}
                  />
                  {query.trim() && (
                    <div className="cita-ed-results">
                      {patientsStatus !== 'ready' && <p className="cita-ed-results-note">Cargando pacientes…</p>}
                      {patientsStatus === 'ready' && results.length === 0 && (
                        <p className="cita-ed-results-note">
                          Ningún paciente coincide. Si es nuevo, regístralo primero en la Ficha Clínica.
                        </p>
                      )}
                      {results.map((p) => {
                        const av = avatarFor(p);
                        return (
                          <button type="button" key={p.id_pac} onClick={() => set({ patient: p })}>
                            <span className="cita-ed-avatar" style={{ '--pc': av.color }}>
                              {av.initials}
                            </span>
                            <span className="cita-ed-patient-who">
                              <strong>{citaName({ id_pac: true, ...p })}</strong>
                              {(p.celular || p.telefono) && <small>{p.celular || p.telefono}</small>}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {kindCategories.length > (isPatient ? 0 : 1) && (
            <div className="cita-ed-field">
              <span className="cita-ed-label">Categoría</span>
              <CategoryChips categories={kindCategories} value={form.categoria} onChange={(id) => set({ categoria: id })} />
            </div>
          )}

          <div className={`cita-ed-field${missing.titulo ? ' is-missing' : ''}`}>
            <label htmlFor="cita-ed-titulo">{isPatient ? 'Motivo (opcional)' : 'Título'}</label>
            <input
              id="cita-ed-titulo"
              ref={titleRef}
              type="text"
              className="cita-ed-input"
              maxLength={150}
              placeholder={isPatient ? 'Ej.: dolor en la muela, revisión de la corona…' : 'Ej.: congreso, feriado, reunión…'}
              value={form.titulo}
              onChange={(e) => set({ titulo: e.target.value })}
            />
          </div>

          <div className="cita-ed-field">
            <span className="cita-ed-label">Cuándo</span>
            <div className="cita-ed-when">
              <div className="cita-ed-date" ref={dateRef}>
                <button type="button" className={showDate?.field === 'date' ? 'is-open' : undefined} onClick={openPicker('date')}>
                  <LuCalendarDays aria-hidden="true" />
                  {cap(formatLongDate(form.date))}
                </button>
                {showDate?.field === 'date' && (
                  <div className="cita-ed-date-pop" style={{ top: showDate.top, left: showDate.left }}>
                    <MiniMonth
                      value={form.date}
                      onSelect={(day) => {
                        changeDate(day);
                        setShowDate(null);
                      }}
                    />
                  </div>
                )}
              </div>
              {!form.allDay && (
                <label className="cita-ed-time">
                  <LuClock aria-hidden="true" />
                  <select
                    aria-label="Hora de inicio"
                    value={form.startMin}
                    onChange={(e) => set({ startMin: Number(e.target.value) })}
                  >
                    {slots.map((m) => (
                      <option key={m} value={m}>
                        {slotLabel(m)}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {!isPatient && (
                <button
                  type="button"
                  className={`cita-ed-allday${form.allDay ? ' is-on' : ''}`}
                  onClick={() => set({ allDay: !form.allDay })}
                  aria-pressed={form.allDay}
                >
                  <span className="cita-ed-allday-track" aria-hidden="true">
                    <span />
                  </span>
                  Todo el día
                </button>
              )}
            </div>
            {!form.allDay && (
              <div className="cita-ed-durations">
                <span>Duración</span>
                {DURATIONS.map((d) => (
                  <button
                    type="button"
                    key={d}
                    aria-pressed={!customDuration && form.duration === d}
                    onClick={() => set({ duration: d, customDuration: false })}
                  >
                    {durationLabel(d)}
                  </button>
                ))}
                <button type="button" aria-pressed={customDuration} onClick={() => set({ customDuration: true })}>
                  Otra
                </button>
              </div>
            )}
            {!form.allDay && (
              <div className="cita-ed-duration-row">
                {customDuration && (
                  <span className="cita-ed-custom">
                    <label className={badH || tooLong || tooShort ? 'is-invalid' : undefined}>
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={2}
                        value={customText.h}
                        onChange={typeCustom('h')}
                        onFocus={(e) => e.target.select()}
                        aria-label="Horas"
                        aria-invalid={badH || tooLong || tooShort}
                      />
                      h
                    </label>
                    <label className={badM || tooShort ? 'is-invalid' : undefined}>
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={2}
                        value={customText.m}
                        onChange={typeCustom('m')}
                        onFocus={(e) => e.target.select()}
                        aria-label="Minutos"
                        aria-invalid={badM || tooShort}
                      />
                      min
                    </label>
                  </span>
                )}
                <label className="cita-ed-ends">
                  Termina a las
                  <select
                    value={form.duration}
                    onChange={(e) => set({ duration: Number(e.target.value), customDuration: !DURATIONS.includes(Number(e.target.value)) })}
                    aria-label="Hora de fin"
                  >
                    {endOptions.map((d) => (
                      <option key={d} value={d}>
                        {slotLabel(form.startMin + d)} ({durationLabel(d)})
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            )}
          </div>

          {!isEdit && (
            <div className="cita-ed-field">
              <span className="cita-ed-label">Repetir</span>
              <div className="cita-ed-repeat" role="radiogroup" aria-label="Repetir">
                {REPEAT_OPTIONS.map((o) => (
                  <button type="button" key={o.id} role="radio" aria-checked={form.repeat === o.id} onClick={() => set({ repeat: o.id })}>
                    {o.id !== 'none' && <LuRepeat aria-hidden="true" />}
                    {o.label}
                  </button>
                ))}
              </div>
              {weekly && (
                <div className="cita-ed-weekdays" aria-label="Días de la semana">
                  <span>Los días</span>
                  {WEEKDAYS.map((w) => {
                    const own = w.day === form.date.getDay();
                    return (
                      <button
                        type="button"
                        key={w.day}
                        aria-pressed={form.repeatDays.includes(w.day)}
                        className={own ? 'is-own' : undefined}
                        onClick={() => toggleWeekday(w.day)}
                        title={own ? `El día de la cita (${w.label}) siempre se incluye` : cap(w.label)}
                        aria-label={cap(w.label)}
                      >
                        {w.short}
                      </button>
                    );
                  })}
                </div>
              )}
              {repeating && (
                <div className="cita-ed-until" ref={untilRef}>
                  <span>Hasta el</span>
                  <button type="button" className={showDate?.field === 'until' ? 'is-open' : undefined} onClick={openPicker('until')}>
                    <LuCalendarDays aria-hidden="true" />
                    {cap(formatLongDate(form.until, { withYear: true }))}
                  </button>
                  {showDate?.field === 'until' && (
                    <div className="cita-ed-date-pop" style={{ top: showDate.top, left: showDate.left }}>
                      <MiniMonth
                        value={form.until}
                        onSelect={(day) => {
                          set({ until: startOfDay(day) });
                          setShowDate(null);
                        }}
                      />
                    </div>
                  )}
                </div>
              )}
              {repeating && (
                <div className={`cita-ed-preview${untilTooFar || tooMany || dates.length < 2 ? ' is-bad' : ''}`}>
                  {untilTooFar ? (
                    <strong>Como máximo un año: elige una fecha de fin más cercana.</strong>
                  ) : tooMany ? (
                    <strong>Son más de {MAX_SERIE} citas: elige una fecha de fin más cercana.</strong>
                  ) : dates.length < 2 ? (
                    <strong>La fecha de fin tiene que ser posterior a la primera cita.</strong>
                  ) : (
                    <>
                      <strong>
                        {dates.length} {isPatient ? 'citas' : 'veces'} · del {shortDate(dates[0])} al {shortDate(dates[dates.length - 1])}
                      </strong>
                      <span className="cita-ed-preview-dates">
                        {dates.slice(0, 10).map((d) => (
                          <i key={d.getTime()}>{shortDate(d)}</i>
                        ))}
                        {dates.length > 10 && <i className="is-more">y {dates.length - 10} más</i>}
                      </span>
                    </>
                  )}
                </div>
              )}
            </div>
          )}

          {clashes.length > 0 && (
            <div className="cita-ed-clash" role="status">
              <LuTriangleAlert aria-hidden="true" />
              <div>
                <strong>Se cruza con {clashes.length === 1 ? 'otra cita' : `${clashes.length} citas`}:</strong>
                {clashes.slice(0, 3).map((c) => (
                  <span key={c.id_cita}>
                    {repeating && `${shortDate(c.start)} · `}
                    {formatTime(c.start)} – {formatTime(c.end)} · {citaName(c)}
                  </span>
                ))}
                {clashes.length > 3 && <span>y {clashes.length - 3} más</span>}
                <small>Puedes guardarla igual si es a propósito.</small>
              </div>
            </div>
          )}

          {isEdit && (
            <div className="cita-ed-field">
              <span className="cita-ed-label">Estado</span>
              <div className="cita-ed-estados" role="radiogroup" aria-label="Estado">
                {ESTADOS.map((e) => (
                  <button
                    type="button"
                    key={e.id}
                    role="radio"
                    aria-checked={form.estado === e.id}
                    className={`is-${e.id}`}
                    onClick={() => set({ estado: e.id })}
                  >
                    {e.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="cita-ed-field">
            <label htmlFor="cita-ed-notas">Notas (opcional)</label>
            <textarea
              id="cita-ed-notas"
              className="cita-ed-input"
              rows={2}
              maxLength={2000}
              placeholder="Cualquier detalle para recordar…"
              value={form.notas}
              onChange={(e) => set({ notas: e.target.value })}
            />
          </div>

          {error && (
            <div className="cita-ed-error" role="alert">
              <LuTriangleAlert aria-hidden="true" />
              <div>
                <strong>{error.message}</strong>
                {error.detail && <small>Detalle técnico: {error.detail}</small>}
              </div>
            </div>
          )}
        </div>

        <div className="cita-ed-foot">
          {isEdit && (
            <button type="button" className="cita-ed-delete" onClick={() => onDelete(editor.cita)} disabled={saving}>
              <LuTrash2 aria-hidden="true" />
              Eliminar
            </button>
          )}
          <FichaActions
            status={dirty ? 'dirty' : 'clean'}
            tabText={saving ? 'Guardando…' : dirty ? 'Sin guardar' : isEdit ? 'Al día' : 'Nueva'}
            tabCheck={isEdit && !dirty}
            saveLabel={
              isEdit
                ? 'Guardar cambios'
                : repeating && dates.length >= 2 && !tooMany && !untilTooFar
                  ? `${isPatient ? 'Agendar' : 'Añadir'} ${dates.length} ${isPatient ? 'citas' : 'eventos'}`
                  : isPatient
                    ? 'Agendar cita'
                    : 'Añadir evento'
            }
            onCancel={onClose}
            onSave={handleSave}
            disabled={saving}
          />
        </div>
      </div>
      {askScope && (
        <ScopeDialog
          noun={isPatient ? 'cita' : 'evento'}
          title={isPatient ? 'Esta cita se repite' : 'Este evento se repite'}
          message="¿A cuáles de la serie se aplican los cambios?"
          busy={saving}
          onCancel={() => setAskScope(false)}
          onChoose={(scope) => {
            setAskScope(false);
            run(() => onSave(body(), editor.cita.id_cita, scope));
          }}
        />
      )}
    </div>
  );
}

export default CitaEditor;
