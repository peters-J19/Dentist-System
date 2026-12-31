// Month view: a Monday-first grid of the weeks covering the selected month,
// each day a simple card (styles in Month.css): the number, then the citas
// as chips — time + name, tinted by category, all-day events as solid bars
// — as many as fit the day's height (measured); the rest are counted in a
// "+N más" pill beside the number, which opens that week. Weekends are gold
// cards, days of the neighbouring months slate ones (their 1st reads
// "1 Dic" so month changes are obvious); today is tinted coral and the date
// picked in the mini month blue. While a day's citas are still loading it
// shows shimmering placeholder chips instead. Clicking empty space in a day
// starts a new cita there; clicking the number opens that week; clicking a
// chip opens its details.
import React, { useEffect, useRef, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { LuPlus, LuCheck, LuRepeat } from 'react-icons/lu';
import { cap, categoryOf, DIAS_CORTOS, MESES, addDays, citaName, citaOnDay, formatTime, sameDay, startOfWeek } from '../calendarUtils';
import './Month.css';

const CHIP_H = 25; // chip height + gap
const DAY_TOP = 35; // number row + the gap below it
const DAY_BOTTOM = 5; // the card's bottom padding, minus the last chip's gap
const ROW_GAP = 7; // matches .month-grid's row gap
const GRID_TOP = 4; // matches .month-grid's top padding

// A steady number of placeholder chips per day (1–3 on weekdays, 0–1 at
// weekends), so the loading grid looks like a calendar filling in rather
// than random noise.
const ghostCount = (day, i) => (i % 7 >= 5 ? day.getDate() % 2 : 1 + ((day.getDate() * 7 + i) % 3));

const Month = () => {
  const { selectedDate, citas, now, onCreate, onOpen, goToDay, isPending } = useOutletContext();

  const monthStart = new Date(selectedDate.getFullYear(), selectedDate.getMonth(), 1);
  const gridStart = startOfWeek(monthStart);
  const monthEnd = new Date(selectedDate.getFullYear(), selectedDate.getMonth() + 1, 0);
  const weeks = Math.ceil(((monthStart.getDay() + 6) % 7 + monthEnd.getDate()) / 7);
  const days = Array.from({ length: weeks * 7 }, (_, i) => addDays(gridStart, i));

  // How many chips fit in a day cell at the current size.
  const gridRef = useRef(null);
  const [maxChips, setMaxChips] = useState(3);
  useEffect(() => {
    const el = gridRef.current;
    if (!el) return undefined;
    const measure = () => {
      const cellH = (el.clientHeight - GRID_TOP - (weeks - 1) * ROW_GAP) / weeks;
      setMaxChips(Math.max(1, Math.floor((cellH - DAY_TOP - DAY_BOTTOM) / CHIP_H)));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [weeks]);

  // Clicking a day's background (not a chip) creates a cita at 9:00 that day.
  const handleDayClick = (day) => {
    const start = new Date(day);
    start.setHours(9, 0, 0, 0);
    onCreate(start);
  };

  return (
    <div className="month-view" style={{ '--weeks': weeks }}>
      <div className="month-head">
        {DIAS_CORTOS.map((d, i) => (
          <span key={d} className={i >= 5 ? 'is-weekend' : undefined}>
            {d}
          </span>
        ))}
      </div>
      <div className="month-grid" ref={gridRef}>
        {days.map((day, i) => {
          const pending = isPending?.(day);
          const dayCitas = pending
            ? []
            : citas.filter((c) => citaOnDay(c, day)).sort((a, b) => b.todo_el_dia - a.todo_el_dia || a.start - b.start);
          const outside = day.getMonth() !== selectedDate.getMonth();
          const today = sameDay(day, now);
          const selected = sameDay(day, selectedDate) && !today;
          const past = day < now && !today;
          const extra = dayCitas.length - maxChips;
          const classes = [
            'month-day',
            outside && 'is-outside',
            today && 'is-today',
            selected && 'is-selected',
            past && 'is-past',
            i % 7 >= 5 && 'is-weekend',
          ]
            .filter(Boolean)
            .join(' ');
          return (
            <div key={day.getTime()} className={classes} onClick={() => handleDayClick(day)}>
              <div className="month-day-top">
                <button
                  type="button"
                  className="month-day-num"
                  onClick={(e) => {
                    e.stopPropagation();
                    goToDay(day, 'Week');
                  }}
                  title="Ver la semana"
                >
                  {day.getDate()}
                  {outside && day.getDate() === 1 && <small>{cap(MESES[day.getMonth()].slice(0, 3))}</small>}
                </button>
                {today && <span className="month-today-label">Hoy</span>}
                {extra > 0 ? (
                  <button
                    type="button"
                    className="month-more"
                    onClick={(e) => {
                      e.stopPropagation();
                      goToDay(day, 'Week');
                    }}
                    title={`${extra} ${extra === 1 ? 'cita más' : 'citas más'}: ver la semana`}
                  >
                    +{extra} más
                  </button>
                ) : null}
              </div>
              {/* Folded page corner; on hover it peels open and shows "+". */}
              <span className="month-day-fold" aria-hidden="true">
                <LuPlus />
              </span>
              <div className="month-chips">
                {pending &&
                  Array.from({ length: Math.min(ghostCount(day, i), maxChips) }, (_, g) => (
                    <span key={g} className="month-ghost cal-ghost" style={{ width: `${88 - ((i + g * 3) % 4) * 12}%` }} />
                  ))}
                {dayCitas.slice(0, maxChips).map((c, n) => {
                  const cat = categoryOf(c.categoria);
                  return (
                    <button
                      type="button"
                      key={c.id_cita}
                      className={`month-chip${c.todo_el_dia ? ' is-allday' : ''} is-${c.estado}`}
                      style={{ '--cat': cat.color, '--n': n }}
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpen(c, e.currentTarget.getBoundingClientRect());
                      }}
                      title={`${c.todo_el_dia ? 'Todo el día' : formatTime(c.start)} · ${citaName(c)}`}
                    >
                      {!c.todo_el_dia && <span className="month-chip-time">{formatTime(c.start)}</span>}
                      <span className="month-chip-name">{citaName(c)}</span>
                      {c.serie_id && <LuRepeat className="month-chip-repeat" aria-label="Se repite" />}
                      {c.estado === 'completada' && <LuCheck className="month-chip-done" aria-label="Completada" />}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export default Month;
