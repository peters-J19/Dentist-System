// Calendar page (the app's landing page): layout shell shared by the Week /
// Month / Agenda views (nested routes rendered in the Outlet). It owns:
// - the selected date and the top bar (Hoy, prev/next, the date label with a
//   mini-month popover, the view switcher, "Nueva cita"),
// - the citas themselves: loaded from the backend for a window around the
//   selected date and reloaded when that window moves,
// - the cita categories (loaded from the backend, editable from the
//   legend's "Editar"), which of them are shown (remembered in this
//   browser) and whether cancelled citas are shown,
// - the cita editor (new / edit), the details popover, confirmations and
//   the toast.
// The side panel holds today's summary, a mini month with dots on days that
// have citas, and the category legend. Views receive the filtered citas and
// callbacks through the Outlet context.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate, useOutletContext } from 'react-router-dom';
import { LuChevronLeft, LuChevronRight, LuChevronDown, LuPlus, LuCircleCheck, LuCheck, LuCalendarOff, LuPencil, LuPanelRight } from 'react-icons/lu';
import ConfirmDialog from '../../ConfirmDialog/ConfirmDialog';
import { API_URL, requestJson } from '../../../api';
import MiniMonth from './MiniMonth/MiniMonth';
import CitaEditor from './CitaEditor/CitaEditor';
import CitaPopover from './CitaPopover/CitaPopover';
import ScopeDialog from './ScopeDialog/ScopeDialog';
import CategoriesEditor from './CategoriesEditor/CategoriesEditor';
import {
  CATEGORIES,
  categoryOf,
  setCategories,
  MESES,
  addDays,
  cap,
  citaName,
  citaOnDay,
  dayKey,
  formatLongDate,
  formatTime,
  startOfDay,
  startOfWeek,
  withDates,
} from './calendarUtils';
import toothLogo from '../../../assets/dentist-logo-inv-blck.png';
import lettersImage from '../../../assets/letters-img-inv-blck.png';
import './Calendar.css';

const AGENDA_DAYS = 14;
const HIDDEN_KEY = 'calendar.hiddenCategories';
const CANCELLED_KEY = 'calendar.showCancelled';

function readStored(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw == null ? fallback : JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function writeStored(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage can be unavailable (private mode); the setting just won't stick.
  }
}

// The body sent to POST/PUT /citas for an existing cita with some fields
// changed (used by quick actions like "Marcar completada").
function citaBody(cita, changes = {}) {
  return {
    id_pac: cita.id_pac,
    titulo: cita.titulo,
    categoria: cita.categoria,
    inicio: cita.inicio,
    fin: cita.fin,
    todo_el_dia: cita.todo_el_dia,
    estado: cita.estado,
    notas: cita.notas,
    ...changes,
  };
}

// Short "18 – 24 nov 2026" style label for a range of days.
function rangeLabel(from, to, withYear = true) {
  const short = (d) => MESES[d.getMonth()].slice(0, 3);
  if (from.getMonth() === to.getMonth()) {
    return `${from.getDate()} – ${to.getDate()} ${short(to)}${withYear ? ` ${to.getFullYear()}` : ''}`;
  }
  const fromYear = from.getFullYear() !== to.getFullYear() ? ` ${from.getFullYear()}` : '';
  if (!withYear) return `${from.getDate()} ${short(from)} – ${to.getDate()} ${short(to)}`;
  return `${from.getDate()} ${short(from)}${fromYear} – ${to.getDate()} ${short(to)} ${to.getFullYear()}`;
}

// A sensible start for a new cita on `day`: the next full hour if it's
// today (within clinic hours), otherwise 9:00.
function defaultStartFor(day) {
  const start = startOfDay(day);
  const now = new Date();
  if (day.toDateString() === now.toDateString() && now.getHours() >= 8 && now.getHours() < 20) {
    start.setHours(now.getHours() + 1, 0, 0, 0);
  } else {
    start.setHours(9, 0, 0, 0);
  }
  return start;
}

const Calendar = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const sidebar = useOutletContext();
  const view = location.pathname.includes('/Week') ? 'week' : location.pathname.includes('/Agenda') ? 'agenda' : 'month';

  const [selectedDate, setSelectedDate] = useState(() => startOfDay(new Date()));
  const [showDatePicker, setShowDatePicker] = useState(false);
  const datePickerRef = useRef(null);
  // only matters in narrow windows, where the side panel slides in
  const [panelOpen, setPanelOpen] = useState(false);

  useEffect(() => {
    if (!panelOpen) return undefined;
    const onKey = (e) => e.key === 'Escape' && setPanelOpen(false);
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [panelOpen]);

  const [citas, setCitas] = useState([]);
  const [status, setStatus] = useState('loading');
  // The window the current citas were loaded for; days outside it are still
  // "pending" while a new window loads, so the views can show placeholders.
  const [loadedRange, setLoadedRange] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [reloadTick, setReloadTick] = useState(0);
  const loadRequestRef = useRef(0);

  // Cita categories (editable; loaded from the backend, defaults until then).
  const [categories, setCategoriesState] = useState(() => CATEGORIES.slice());
  const [showCategories, setShowCategories] = useState(false);
  const applyCategories = (rows) => {
    setCategories(rows);
    setCategoriesState(CATEGORIES.slice());
  };
  useEffect(() => {
    requestJson(`${API_URL}/categorias`)
      .then(applyCategories)
      .catch(() => {
        // The defaults stay in use; the editor shows the error if opened.
      });
  }, []);

  const [hidden, setHidden] = useState(() => new Set(readStored(HIDDEN_KEY, [])));
  const [showCancelled, setShowCancelled] = useState(() => readStored(CANCELLED_KEY, true));

  const [editor, setEditor] = useState(null);
  const [popover, setPopover] = useState(null);
  const [dialog, setDialog] = useState(null);
  // Deleting a repeating cita: which one, while asking solo esta / siguientes.
  const [scopeDelete, setScopeDelete] = useState(null);
  const [scopeBusy, setScopeBusy] = useState(false);
  const [dialogBusy, setDialogBusy] = useState(false);
  const [toast, setToast] = useState(null);

  // Ticks every minute so "now" lines and "en 10 min" labels stay current.
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!toast) return undefined;
    const timer = setTimeout(() => setToast(null), 3000);
    return () => clearTimeout(timer);
  }, [toast]);
  const showToast = (text) => setToast({ text, id: Date.now() });

  // ---- Which days each view shows, and the window of citas to load ----
  const viewRange = useMemo(() => {
    if (view === 'week') {
      const from = startOfWeek(selectedDate);
      return { from, to: addDays(from, 7) };
    }
    if (view === 'agenda') return { from: selectedDate, to: addDays(selectedDate, AGENDA_DAYS) };
    const monthStart = new Date(selectedDate.getFullYear(), selectedDate.getMonth(), 1);
    return { from: monthStart, to: new Date(selectedDate.getFullYear(), selectedDate.getMonth() + 1, 1) };
  }, [view, selectedDate]);

  // Loads the six-week month grid around the selected date plus the next
  // agenda fortnight, so switching views or nudging the date rarely needs a
  // new request; the key changes only when that window moves.
  const loadWindow = useMemo(() => {
    const gridStart = startOfWeek(new Date(selectedDate.getFullYear(), selectedDate.getMonth(), 1));
    const from = new Date(Math.min(gridStart, startOfWeek(selectedDate)));
    const to = new Date(Math.max(addDays(gridStart, 42), addDays(selectedDate, AGENDA_DAYS + 1)));
    return { from, to, key: `${dayKey(from)}_${dayKey(to)}` };
  }, [selectedDate]);

  useEffect(() => {
    const requestId = ++loadRequestRef.current;
    setStatus((prev) => (prev === 'ready' ? 'refreshing' : 'loading'));
    const url = `${API_URL}/citas?desde=${encodeURIComponent(loadWindow.from.toISOString())}&hasta=${encodeURIComponent(
      loadWindow.to.toISOString()
    )}`;
    requestJson(url)
      .then((rows) => {
        if (requestId !== loadRequestRef.current) return;
        setCitas(rows.map(withDates));
        setLoadedRange({ from: loadWindow.from, to: loadWindow.to });
        setStatus('ready');
        setLoadError(null);
      })
      .catch((err) => {
        if (requestId !== loadRequestRef.current) return;
        setStatus('error');
        setLoadError(err);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadWindow.key, reloadTick]);

  const visibleCitas = useMemo(
    () => citas.filter((c) => !hidden.has(c.categoria) && (showCancelled || c.estado !== 'cancelada')),
    [citas, hidden, showCancelled]
  );

  const toggleCategory = (id) => {
    setHidden((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      writeStored(HIDDEN_KEY, [...next]);
      return next;
    });
  };

  const toggleCancelled = () => {
    setShowCancelled((prev) => {
      writeStored(CANCELLED_KEY, !prev);
      return !prev;
    });
  };

  // ---- Navigation ----
  const step = (dir) => {
    setPopover(null);
    setSelectedDate((prev) => {
      if (view === 'month') return new Date(prev.getFullYear(), prev.getMonth() + dir, 1);
      return addDays(prev, dir * (view === 'week' ? 7 : AGENDA_DAYS));
    });
  };

  const goToDay = useCallback((day, toView) => {
    setSelectedDate(startOfDay(day));
    setShowDatePicker(false);
    setPanelOpen(false);
    if (toView) navigate(`/${toView}`);
  }, [navigate]);

  useEffect(() => {
    if (!showDatePicker) return undefined;
    const onDown = (e) => {
      if (datePickerRef.current && !datePickerRef.current.contains(e.target)) setShowDatePicker(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [showDatePicker]);

  const dateLabel = useMemo(() => {
    if (view === 'month') return `${cap(MESES[selectedDate.getMonth()])} ${selectedDate.getFullYear()}`;
    return rangeLabel(viewRange.from, addDays(viewRange.to, -1));
  }, [view, selectedDate, viewRange]);

  const shortDateLabel =
    view === 'month'
      ? `${cap(MESES[selectedDate.getMonth()].slice(0, 3))} ${selectedDate.getFullYear()}`
      : rangeLabel(viewRange.from, addDays(viewRange.to, -1), false);

  // ---- Creating, opening, saving, deleting ----
  const openNew = useCallback((start, { allDay = false } = {}) => {
    setPopover(null);
    setEditor({ mode: 'new', start, allDay });
  }, []);

  const openCita = useCallback((cita, rect) => {
    setPopover({ cita, rect });
  }, []);

  // Puts saved citas (one row or a list) into the loaded list, replacing
  // any with the same id. Returns them with Date fields.
  const upsert = (saved) => {
    const list = (Array.isArray(saved) ? saved : [saved]).map(withDates);
    const ids = new Set(list.map((c) => c.id_cita));
    setCitas((prev) =>
      [...prev.filter((c) => !ids.has(c.id_cita)), ...list].sort((a, b) => a.start - b.start || a.end - b.end)
    );
    return list;
  };

  const removeIds = (ids) => {
    const gone = new Set(ids);
    setCitas((prev) => prev.filter((c) => !gone.has(c.id_cita)));
  };

  const showError = (title, err) =>
    setDialog({ variant: 'error', title, message: err.message, detail: err.detail, confirmLabel: 'Entendido', cancelLabel: null });

  // Show a new/moved cita: jump to its day if it's outside the view.
  const reveal = (cita) => {
    if (cita.start < viewRange.from || cita.start >= viewRange.to) setSelectedDate(startOfDay(cita.start));
  };

  // Called by the editor; throws so the editor can stay open on failure.
  // scope 'following' applies the edit to this cita and the later ones of
  // its series (the response is then the whole series).
  const saveCita = async (body, id, scope) => {
    const query = id && scope === 'following' ? '?alcance=siguientes' : '';
    const saved = await requestJson(`${API_URL}/citas${id ? `/${id}` : ''}${query}`, {
      method: id ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const list = upsert(saved);
    const cita = list.find((c) => c.id_cita === id) || list[0];
    setEditor(null);
    showToast(id ? (scope === 'following' ? 'Cambios guardados en la serie' : 'Cambios guardados') : cita.id_pac ? 'Cita agendada' : 'Evento añadido');
    reveal(cita);
  };

  // A new repeating cita: every occurrence in one request.
  const saveSeries = async (body, ocurrencias) => {
    const saved = await requestJson(`${API_URL}/citas/serie`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...body, ocurrencias }),
    });
    const list = upsert(saved);
    setEditor(null);
    showToast(`${list.length} ${list[0]?.id_pac ? 'citas agendadas' : 'eventos añadidos'}`);
    if (list[0]) reveal(list[0]);
  };

  const setEstado = async (cita, estado) => {
    try {
      const saved = await requestJson(`${API_URL}/citas/${cita.id_cita}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(citaBody(cita, { estado })),
      });
      const [updated] = upsert(saved);
      setPopover((prev) => (prev && prev.cita.id_cita === updated.id_cita ? { ...prev, cita: updated } : prev));
    } catch (err) {
      showError('No se pudo cambiar el estado', err);
    }
  };

  const askDelete = (cita) => {
    setPopover(null);
    if (cita.serie_id) {
      setScopeDelete(cita);
      return;
    }
    setDialog({
      variant: 'danger',
      title: cita.id_pac ? 'Eliminar cita' : 'Eliminar evento',
      message: (
        <>
          ¿Eliminar {cita.id_pac ? 'la cita de' : ''} <strong>{citaName(cita)}</strong> del{' '}
          {formatLongDate(cita.start)}
          {cita.todo_el_dia ? '' : ` a las ${formatTime(cita.start)}`}?
          <br />
          {cita.id_pac
            ? 'No se podrá recuperar. Si el paciente solo canceló, puedes marcarla como cancelada.'
            : 'No se podrá recuperar.'}
        </>
      ),
      confirmLabel: 'Sí, eliminar',
      cancelLabel: 'No',
      focusCancel: true,
      busyLabel: 'Eliminando…',
      onConfirm: async () => {
        try {
          await requestJson(`${API_URL}/citas/${cita.id_cita}`, { method: 'DELETE' });
          setCitas((prev) => prev.filter((c) => c.id_cita !== cita.id_cita));
          setDialog(null);
          setEditor(null);
          showToast(cita.id_pac ? 'Cita eliminada' : 'Evento eliminado');
        } catch (err) {
          if (err.status === 404) {
            setCitas((prev) => prev.filter((c) => c.id_cita !== cita.id_cita));
            setEditor(null);
          }
          showError('No se pudo eliminar', err);
        }
      },
    });
  };

  const deleteFromSeries = async (cita, scope) => {
    setScopeBusy(true);
    try {
      const result = await requestJson(
        `${API_URL}/citas/${cita.id_cita}${scope === 'following' ? '?alcance=siguientes' : ''}`,
        { method: 'DELETE' }
      );
      removeIds(result.ids || [cita.id_cita]);
      setScopeDelete(null);
      setEditor(null);
      const n = (result.ids || []).length;
      showToast(n > 1 ? `${n} citas eliminadas` : cita.id_pac ? 'Cita eliminada' : 'Evento eliminado');
    } catch (err) {
      if (err.status === 404) removeIds([cita.id_cita]);
      setScopeDelete(null);
      showError('No se pudo eliminar', err);
    } finally {
      setScopeBusy(false);
    }
  };

  const runDialogConfirm = async () => {
    if (!dialog?.onConfirm) {
      setDialog(null);
      return;
    }
    setDialogBusy(true);
    try {
      await dialog.onConfirm();
    } finally {
      setDialogBusy(false);
    }
  };

  // "Abrir ficha": the Ficha Clinica page opens this patient (asking first
  // if it has unsaved edits).
  const openFicha = (cita) => {
    setPopover(null);
    navigate('/ClinicalHistory', {
      state: { openPatient: { id_pac: cita.id_pac, nombre: cita.nombre, apellidos: cita.apellidos } },
    });
  };

  // ---- Side panel data ----
  // Today's citas are fetched on their own, so the "Hoy" card stays right
  // whichever month or week is on screen (the loaded window may not include
  // today). Refetched whenever the loaded citas change (any save, delete or
  // move) and when the day changes at midnight.
  const [todayRows, setTodayRows] = useState(null);
  const todayKey = dayKey(now);
  useEffect(() => {
    const from = startOfDay(new Date());
    const to = addDays(from, 1);
    requestJson(`${API_URL}/citas?desde=${encodeURIComponent(from.toISOString())}&hasta=${encodeURIComponent(to.toISOString())}`)
      .then((rows) => setTodayRows(rows.map(withDates)))
      .catch(() => {
        // Keeps the last known list; the calendar shows its own load error.
      });
  }, [citas, todayKey]);

  const todayCitas = useMemo(
    () =>
      (todayRows || [])
        .filter((c) => citaOnDay(c, now) && c.estado !== 'cancelada' && !c.todo_el_dia)
        .sort((a, b) => a.start - b.start),
    [todayRows, now]
  );
  const upcomingToday = todayCitas.filter((c) => c.end > now);
  const nextCita = upcomingToday[0];

  const marks = useMemo(() => {
    const map = new Map();
    visibleCitas.forEach((c) => {
      if (c.estado === 'cancelada') return;
      const key = dayKey(c.start);
      const list = map.get(key) || [];
      list.push(categoryOf(c.categoria).color);
      map.set(key, list);
    });
    return map;
  }, [visibleCitas]);

  const countsInView = useMemo(() => {
    const counts = {};
    citas.forEach((c) => {
      if (c.start < viewRange.to && c.end > viewRange.from && (showCancelled || c.estado !== 'cancelada')) {
        counts[c.categoria] = (counts[c.categoria] || 0) + 1;
      }
    });
    return counts;
  }, [citas, viewRange, showCancelled]);

  const nextLabel = (cita) => {
    if (cita.start <= now) return 'Ahora';
    const mins = Math.round((cita.start - now) / 60000);
    if (mins < 60) return `En ${mins} min`;
    return `A las ${formatTime(cita.start)}`;
  };

  return (
    <div className="calendar-container">
      {/* Fixed top-right logo, sized/positioned to match the transition
          animation's end state so login lands here without a visible jump. */}
      <div className="brand-lockup calendar-logo-header">
        <img src={toothLogo} alt="Logo" className="calendar-tooth-logo" />
        <img src={lettersImage} alt="Letters" className="calendar-letters-logo" />
      </div>

      <div className="calendar-main">
        <div className={`cal-bar${view === 'month' ? '' : ' cal-bar--range'}`}>
          <div className="cal-bar-left">
            <button type="button" className="cal-today-btn" onClick={() => goToDay(new Date())}>
              Hoy
            </button>
            <div className="cal-arrows">
              <button type="button" onClick={() => step(-1)} aria-label="Anterior">
                <LuChevronLeft />
              </button>
              <button type="button" onClick={() => step(1)} aria-label="Siguiente">
                <LuChevronRight />
              </button>
            </div>
            <div className="cal-date-picker" ref={datePickerRef}>
              <button
                type="button"
                className={`cal-date-label${showDatePicker ? ' is-open' : ''}`}
                onClick={() => setShowDatePicker((v) => !v)}
              >
                <span className="cal-date-long">{dateLabel}</span>
                <span className="cal-date-short">{shortDateLabel}</span>
                <LuChevronDown aria-hidden="true" />
              </button>
              {showDatePicker && (
                <div className="cal-date-popover">
                  <MiniMonth value={selectedDate} onSelect={(day) => goToDay(day)} marks={marks} />
                </div>
              )}
            </div>
          </div>

          <div className="cal-bar-right">
            <nav className={`cal-views cal-views--${view}`} aria-label="Vista">
              <span className="cal-views-thumb" aria-hidden="true" />
              <NavLink to="/Week" className={({ isActive }) => (isActive ? 'is-active' : undefined)}>
                Semana
              </NavLink>
              <NavLink to="/Month" className={({ isActive }) => (isActive ? 'is-active' : undefined)}>
                Mes
              </NavLink>
              <NavLink to="/Agenda" className={({ isActive }) => (isActive ? 'is-active' : undefined)}>
                Agenda
              </NavLink>
            </nav>
            <button type="button" className="cal-new-btn" onClick={() => openNew(defaultStartFor(selectedDate))}>
              <span className="cal-new-btn-icon" aria-hidden="true">
                <LuPlus />
              </span>
              <span>
                <span className="cal-new-word">Nueva </span>
                <span className="cal-new-noun">cita</span>
              </span>
            </button>
            <button
              type="button"
              className="cal-panel-btn"
              onClick={() => setPanelOpen(true)}
              aria-expanded={panelOpen}
            >
              <LuPanelRight aria-hidden="true" />
              Resumen
            </button>
          </div>
        </div>

        <div className="calendar-view">
          {/* Slim bar sliding along the top edge while citas load (fades in
              only if loading takes more than a moment). */}
          {(status === 'loading' || status === 'refreshing') && (
            <div className="cal-loading-bar" role="progressbar" aria-label="Cargando citas">
              <span />
            </div>
          )}
          {status === 'error' && (
            <div className="cal-load-error" role="alert">
              <LuCalendarOff aria-hidden="true" />
              <div>
                <strong>No se pudieron cargar las citas</strong>
                <span>{loadError?.message}</span>
                {loadError?.detail && <small>Detalle técnico: {loadError.detail}</small>}
              </div>
              <button type="button" onClick={() => setReloadTick((t) => t + 1)}>
                Reintentar
              </button>
            </div>
          )}
          <Outlet
            context={{
              selectedDate,
              citas: visibleCitas,
              status,
              // True for a day whose citas haven't arrived yet.
              isPending: (day) =>
                status !== 'ready' && (!loadedRange || day < loadedRange.from || day >= loadedRange.to),
              now,
              agendaDays: AGENDA_DAYS,
              categories,
              onCreate: openNew,
              onOpen: openCita,
              goToDay,
            }}
          />
        </div>
      </div>

      {panelOpen && <div className="cal-panel-backdrop" onClick={() => setPanelOpen(false)} />}
      <aside className={`cal-panel${panelOpen ? ' is-open' : ''}`}>
        <section className="cal-card cal-today">
          <div className="cal-today-head">
            <span className="cal-eyebrow">Hoy</span>
            <span className="cal-today-date">{cap(formatLongDate(now))}</span>
          </div>
          <div className="cal-today-count">
            {todayRows === null ? <span className="cal-ghost cal-ghost-count" /> : <b>{todayCitas.length}</b>}
            <span>{todayCitas.length === 1 ? 'cita hoy' : 'citas hoy'}</span>
          </div>
          {/* The day at a glance: one segment per cita in its category
              color, the ones already over faded. */}
          {todayCitas.length > 0 && (
            <div className="cal-today-strip" aria-hidden="true">
              {todayCitas.map((c) => (
                <i
                  key={c.id_cita}
                  className={c.end <= now ? 'is-done' : c.start <= now ? 'is-now' : undefined}
                  style={{ background: categoryOf(c.categoria).color }}
                  title={`${formatTime(c.start)} · ${citaName(c)}`}
                />
              ))}
            </div>
          )}
          {todayRows === null ? (
            <span className="cal-ghost cal-ghost-next" aria-label="Cargando citas" />
          ) : nextCita ? (
            <button type="button" className="cal-next" onClick={(e) => openCita(nextCita, e.currentTarget.getBoundingClientRect())}>
              <span className="cal-next-when">{nextLabel(nextCita)}</span>
              <span className="cal-next-who">
                <i style={{ background: categoryOf(nextCita.categoria).color }} />
                {citaName(nextCita)}
              </span>
              <span className="cal-next-time">
                {formatTime(nextCita.start)} – {formatTime(nextCita.end)}
              </span>
            </button>
          ) : (
            <p className="cal-today-empty">
              {todayCitas.length ? 'Ya no quedan citas por hoy.' : 'No hay citas para hoy.'}
            </p>
          )}
          {upcomingToday.length > 1 && (
            <ul className="cal-today-list">
              {upcomingToday.slice(1, 4).map((c) => (
                <li key={c.id_cita}>
                  <button type="button" onClick={(e) => openCita(c, e.currentTarget.getBoundingClientRect())}>
                    <span>{formatTime(c.start)}</span>
                    <i style={{ background: categoryOf(c.categoria).color }} />
                    {citaName(c)}
                  </button>
                </li>
              ))}
              {upcomingToday.length > 4 && <li className="cal-today-more">y {upcomingToday.length - 4} más</li>}
            </ul>
          )}
        </section>

        <section className="cal-card">
          <MiniMonth value={selectedDate} onSelect={(day) => goToDay(day)} marks={marks} />
        </section>

        <section className="cal-card cal-legend">
          <div className="cal-legend-head">
            <span className="cal-eyebrow">Categorías</span>
            <small>{view === 'month' ? 'este mes' : view === 'week' ? 'esta semana' : 'estas 2 semanas'}</small>
            <button type="button" className="cal-legend-edit" onClick={() => setShowCategories(true)}>
              <LuPencil aria-hidden="true" />
              Editar
            </button>
          </div>
          <ul>
            {categories.map((cat) => {
              const on = !hidden.has(cat.id);
              return (
                <li key={cat.id}>
                  <button
                    type="button"
                    className={`cal-legend-item${on ? '' : ' is-off'}`}
                    style={{ '--cat': cat.color }}
                    onClick={() => toggleCategory(cat.id)}
                    aria-pressed={on}
                    title={on ? `Ocultar ${cat.label.toLowerCase()}` : `Mostrar ${cat.label.toLowerCase()}`}
                  >
                    <span className="cal-legend-box">{on && <LuCheck aria-hidden="true" />}</span>
                    <span className="cal-legend-label">{cat.label}</span>
                    {status === 'loading' ? (
                      <span className="cal-ghost cal-ghost-pill" />
                    ) : (
                      <span className="cal-legend-count">{countsInView[cat.id] || 0}</span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
          <button
            type="button"
            className={`cal-switch${showCancelled ? ' is-on' : ''}`}
            onClick={toggleCancelled}
            aria-pressed={showCancelled}
          >
            <span className="cal-switch-track" aria-hidden="true">
              <span />
            </span>
            Mostrar canceladas
          </button>
        </section>
      </aside>

      {popover && (
        <CitaPopover
          cita={popover.cita}
          anchor={popover.rect}
          now={now}
          onClose={() => setPopover(null)}
          onEdit={(cita) => {
            setPopover(null);
            setEditor({ mode: 'edit', cita });
          }}
          onDelete={askDelete}
          onEstado={setEstado}
          onOpenFicha={openFicha}
        />
      )}

      {editor && (
        <CitaEditor
          editor={editor}
          citas={citas}
          patients={sidebar?.patientCache || []}
          patientsStatus={sidebar?.patientCacheStatus}
          categories={categories}
          onSave={saveCita}
          onSaveSeries={saveSeries}
          onDelete={askDelete}
          onClose={() => setEditor(null)}
        />
      )}

      {toast && (
        <div key={toast.id} className="cal-toast" role="status">
          <LuCircleCheck aria-hidden="true" />
          {toast.text}
        </div>
      )}

      {showCategories && (
        <CategoriesEditor
          categories={categories}
          onClose={() => setShowCategories(false)}
          onChanged={(rows, { citasMoved }) => {
            applyCategories(rows);
            if (citasMoved) setReloadTick((t) => t + 1);
          }}
        />
      )}

      {scopeDelete && (
        <ScopeDialog
          danger
          noun={scopeDelete.id_pac ? 'cita' : 'evento'}
          title={scopeDelete.id_pac ? 'Eliminar cita que se repite' : 'Eliminar evento que se repite'}
          message={`${citaName(scopeDelete)} · ${formatLongDate(scopeDelete.start)}. No se podrá recuperar.`}
          busy={scopeBusy}
          onCancel={() => !scopeBusy && setScopeDelete(null)}
          onChoose={(scope) => deleteFromSeries(scopeDelete, scope)}
        />
      )}

      <ConfirmDialog
        open={Boolean(dialog)}
        variant={dialog?.variant}
        title={dialog?.title}
        message={dialog?.message}
        detail={dialog?.detail}
        confirmLabel={dialog?.confirmLabel}
        cancelLabel={dialog?.cancelLabel}
        busyLabel={dialog?.busyLabel}
        focusCancel={dialog?.focusCancel}
        busy={dialogBusy}
        onConfirm={runDialogConfirm}
        onCancel={() => !dialogBusy && setDialog(null)}
      />
    </div>
  );
};

export default Calendar;
