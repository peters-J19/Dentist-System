// Compact month calendar used in three places: the calendar's side panel,
// the date label's popover in the top bar, and the cita editor's date
// picker. Monday-first; today is ringed, the selected day filled; `marks`
// (dayKey -> list of colors) draws up to three small dots under a day that
// has citas. The shown month is its own state, starting at `value`.
import React, { useEffect, useState } from 'react';
import { LuChevronLeft, LuChevronRight } from 'react-icons/lu';
import { DIAS_CORTOS, MESES, cap, dayKey, sameDay, startOfWeek, addDays } from '../calendarUtils';
import './MiniMonth.css';

function MiniMonth({ value, onSelect, marks, onMonthChange, className = '' }) {
  const [shown, setShown] = useState(() => new Date(value.getFullYear(), value.getMonth(), 1));

  // Follow the selected date when it moves to another month from outside.
  useEffect(() => {
    setShown((prev) =>
      prev.getFullYear() === value.getFullYear() && prev.getMonth() === value.getMonth()
        ? prev
        : new Date(value.getFullYear(), value.getMonth(), 1)
    );
  }, [value]);

  const go = (step) => {
    const next = new Date(shown.getFullYear(), shown.getMonth() + step, 1);
    setShown(next);
    onMonthChange?.(next);
  };

  const today = new Date();
  const gridStart = startOfWeek(shown);
  const days = Array.from({ length: 42 }, (_, i) => addDays(gridStart, i));

  return (
    <div className={`mini-month ${className}`}>
      <div className="mini-month-head">
        <button type="button" onClick={() => go(-1)} aria-label="Mes anterior">
          <LuChevronLeft />
        </button>
        <strong>
          {cap(MESES[shown.getMonth()])} {shown.getFullYear()}
        </strong>
        <button type="button" onClick={() => go(1)} aria-label="Mes siguiente">
          <LuChevronRight />
        </button>
      </div>
      <div className="mini-month-grid">
        {DIAS_CORTOS.map((d) => (
          <span key={d} className="mini-month-dow">
            {d[0]}
          </span>
        ))}
        {days.map((day) => {
          const outside = day.getMonth() !== shown.getMonth();
          const dots = marks?.get(dayKey(day)) || [];
          const classes = [
            'mini-month-day',
            outside && 'is-outside',
            sameDay(day, today) && 'is-today',
            sameDay(day, value) && 'is-selected',
          ]
            .filter(Boolean)
            .join(' ');
          return (
            <button
              type="button"
              key={day.getTime()}
              className={classes}
              onClick={() => onSelect(day)}
              aria-label={`${day.getDate()} de ${MESES[day.getMonth()]}`}
            >
              <span>{day.getDate()}</span>
              {dots.length > 0 && (
                <i className="mini-month-dots" aria-hidden="true">
                  {dots.slice(0, 3).map((color, i) => (
                    <b key={i} style={{ background: color }} />
                  ))}
                </i>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export default MiniMonth;
