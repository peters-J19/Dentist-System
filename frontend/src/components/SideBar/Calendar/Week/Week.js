// Week view: Monday–Sunday columns over an hourly grid (HOUR_START to
// HOUR_END). Citas are placed by time and height = duration; citas that
// overlap share their column side by side. All-day events sit in a strip
// under the day headers. A red line marks the current time on today's
// column. Clicking an empty slot starts a new cita at that half hour;
// clicking a cita opens its details. Opens scrolled to the morning (or to
// just before now, on the current week). Days whose citas are still loading
// show a few shimmering placeholder blocks.
import React, { useEffect, useMemo, useRef } from 'react';
import { useOutletContext } from 'react-router-dom';
import { LuCheck, LuRepeat } from 'react-icons/lu';
import {
  categoryOf,
  DIAS_CORTOS,
  addDays,
  citaName,
  citaOnDay,
  formatTime,
  sameDay,
  startOfDay,
  startOfWeek,
} from '../calendarUtils';
import './Week.css';

const HOUR_START = 7;
const HOUR_END = 21;
const HOUR_H = 56;
const MIN_H = 22;

const minutesSinceStart = (date) => (date.getHours() - HOUR_START) * 60 + date.getMinutes();

// Placeholder blocks for a loading day: [start minutes after HOUR_START,
// duration], varied a little per weekday so it looks like a real week.
const GHOSTS = [
  [[120, 45], [240, 30], [480, 60]],
  [[90, 60], [330, 30]],
  [[150, 30], [210, 45], [420, 90]],
  [[60, 30], [300, 60]],
  [[120, 60], [270, 30], [450, 45]],
  [[180, 60]],
  [],
];

// Splits a day's timed citas into side-by-side lanes: each cluster of
// overlapping citas gets as many lanes as it needs at most.
function layoutDay(dayCitas, day) {
  const dayStart = startOfDay(day);
  const items = dayCitas
    .map((c) => {
      const start = c.start < dayStart ? dayStart : c.start;
      const end = c.end > addDays(dayStart, 1) ? addDays(dayStart, 1) : c.end;
      return { cita: c, start, end };
    })
    .sort((a, b) => a.start - b.start || b.end - a.end);

  const placed = [];
  let cluster = [];
  let clusterEnd = null;
  const flush = () => {
    const lanes = Math.max(...cluster.map((p) => p.lane)) + 1;
    cluster.forEach((p) => {
      p.lanes = lanes;
    });
    cluster = [];
  };
  items.forEach((item) => {
    if (clusterEnd && item.start >= clusterEnd) flush();
    const used = new Set(cluster.filter((p) => p.end > item.start).map((p) => p.lane));
    let lane = 0;
    while (used.has(lane)) lane += 1;
    const p = { ...item, lane };
    cluster.push(p);
    placed.push(p);
    clusterEnd = new Date(Math.max(...cluster.map((c) => c.end)));
  });
  if (cluster.length) flush();
  return placed;
}

const Week = () => {
  const { selectedDate, citas, now, onCreate, onOpen, goToDay, isPending } = useOutletContext();
  const scrollRef = useRef(null);
  const weekStart = startOfWeek(selectedDate);
  const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
  const hours = Array.from({ length: HOUR_END - HOUR_START }, (_, i) => HOUR_START + i);
  const isThisWeek = days.some((d) => sameDay(d, now));

  const weekEnd = addDays(weekStart, 7);
  const allDay = useMemo(
    () => citas.filter((c) => c.todo_el_dia && c.start < weekEnd && c.end > weekStart),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [citas, weekStart.getTime()]
  );
  const timed = useMemo(() => citas.filter((c) => !c.todo_el_dia), [citas]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const target = isThisWeek ? Math.max(minutesSinceStart(now) - 60, 60) : 60;
    el.scrollTop = (target / 60) * HOUR_H;
    // Only when the week changes, not on every minute tick.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [weekStart.getTime()]);

  const handleSlotClick = (e, day) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const minutes = ((e.clientY - rect.top) / HOUR_H) * 60;
    const snapped = Math.floor(minutes / 30) * 30;
    const start = startOfDay(day);
    start.setMinutes(HOUR_START * 60 + snapped);
    onCreate(start);
  };

  return (
    <div className="week-view">
      <div className="week-head">
        <span className="week-gutter" />
        {days.map((day, i) => (
          <button
            type="button"
            key={day.getTime()}
            className={`week-day-head${sameDay(day, now) ? ' is-today' : ''}${i >= 5 ? ' is-weekend' : ''}`}
            onClick={() => goToDay(day, 'Agenda')}
            title="Ver en la agenda"
          >
            <span>{DIAS_CORTOS[i]}</span>
            <b>{day.getDate()}</b>
          </button>
        ))}
      </div>

      {allDay.length > 0 && (
        <div className="week-allday">
          <span className="week-gutter week-allday-label">Todo el día</span>
          {days.map((day) => (
            <div key={day.getTime()} className="week-allday-cell">
              {allDay
                .filter((c) => citaOnDay(c, day))
                .map((c) => (
                  <button
                    type="button"
                    key={c.id_cita}
                    className="week-allday-chip"
                    style={{ '--cat': categoryOf(c.categoria).color }}
                    onClick={(e) => onOpen(c, e.currentTarget.getBoundingClientRect())}
                  >
                    {citaName(c)}
                  </button>
                ))}
            </div>
          ))}
        </div>
      )}

      <div className="week-scroll" ref={scrollRef}>
        <div className="week-body" style={{ height: hours.length * HOUR_H }}>
          <div className="week-gutter week-hours">
            {hours.map((h) => (
              <span key={h} style={{ top: (h - HOUR_START) * HOUR_H }}>
                {h}:00
              </span>
            ))}
          </div>
          {days.map((day, i) => {
            const today = sameDay(day, now);
            const pending = isPending?.(day);
            const placed = pending ? [] : layoutDay(timed.filter((c) => citaOnDay(c, day)), day);
            return (
              <div
                key={day.getTime()}
                className={`week-col${today ? ' is-today' : ''}${i >= 5 ? ' is-weekend' : ''}`}
                onClick={(e) => handleSlotClick(e, day)}
                style={{ '--hour-h': `${HOUR_H}px` }}
              >
                {pending &&
                  GHOSTS[i].map(([from, length]) => (
                    <span
                      key={from}
                      className="week-ghost cal-ghost"
                      style={{ top: (from / 60) * HOUR_H, height: (length / 60) * HOUR_H - 4 }}
                      aria-hidden="true"
                    />
                  ))}
                {placed.map(({ cita, start, end, lane, lanes }) => {
                  const cat = categoryOf(cita.categoria);
                  const top = Math.max(0, (minutesSinceStart(start) / 60) * HOUR_H);
                  const bottom = Math.min(hours.length * HOUR_H, (minutesSinceStart(end) / 60) * HOUR_H);
                  const height = Math.max(MIN_H, bottom - top - 2);
                  const short = height < 40;
                  return (
                    <button
                      type="button"
                      key={cita.id_cita}
                      className={`week-event is-${cita.estado}${short ? ' is-short' : ''}`}
                      style={{
                        '--cat': cat.color,
                        top,
                        height,
                        left: `calc(${(lane / lanes) * 100}% + 2px)`,
                        width: `calc(${100 / lanes}% - 4px)`,
                      }}
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpen(cita, e.currentTarget.getBoundingClientRect());
                      }}
                      title={`${formatTime(cita.start)} – ${formatTime(cita.end)} · ${citaName(cita)}`}
                    >
                      <span className="week-event-name">
                        {cita.estado === 'completada' && <LuCheck aria-hidden="true" />}
                        {citaName(cita)}
                        {cita.serie_id && <LuRepeat className="week-event-repeat" aria-label="Se repite" />}
                      </span>
                      <span className="week-event-time">
                        {short ? formatTime(cita.start) : `${formatTime(cita.start)} – ${formatTime(cita.end)}`}
                      </span>
                      {!short && cita.id_pac && cita.titulo && <span className="week-event-motivo">{cita.titulo}</span>}
                    </button>
                  );
                })}
                {today && now.getHours() >= HOUR_START && now.getHours() < HOUR_END && (
                  <span className="week-now" style={{ top: (minutesSinceStart(now) / 60) * HOUR_H }} aria-hidden="true" />
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

export default Week;
