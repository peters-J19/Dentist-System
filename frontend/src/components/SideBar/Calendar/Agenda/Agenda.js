// Agenda view: the citas of the next `agendaDays` days from the selected
// date, as a list grouped by day ("Hoy", "Mañana", then the date). Each row
// shows the time range, a card tinted by category with the name, motivo,
// category and estado, and a WhatsApp button for patients with a valid
// celular. Days without citas are skipped; an empty fortnight shows an
// invitation to add one (but while the citas are still loading, a few
// shimmering placeholder days show instead, so it never flashes "no hay
// citas"). Clicking a row opens its details.
import React from 'react';
import { useOutletContext } from 'react-router-dom';
import { FaWhatsapp } from 'react-icons/fa';
import { LuCalendarPlus, LuPlus, LuRepeat } from 'react-icons/lu';
import { whatsappLink, whatsappNumberFrom } from '../../ClinicalHistory/whatsapp';
import {
  categoryOf,
  ESTADO_BY_ID,
  addDays,
  cap,
  citaName,
  citaOnDay,
  durationLabel,
  formatLongDate,
  formatTime,
  relativeDayName,
} from '../calendarUtils';
import './Agenda.css';

const Agenda = () => {
  const { selectedDate, citas, now, agendaDays, onCreate, onOpen, isPending } = useOutletContext();
  const days = Array.from({ length: agendaDays }, (_, i) => addDays(selectedDate, i));
  const groups = days
    .map((day) => ({
      day,
      citas: citas.filter((c) => citaOnDay(c, day)).sort((a, b) => b.todo_el_dia - a.todo_el_dia || a.start - b.start),
    }))
    .filter((g) => g.citas.length > 0);

  const newOn = (day) => {
    const start = new Date(day);
    start.setHours(9, 0, 0, 0);
    onCreate(start);
  };

  if (days.some((d) => isPending?.(d))) {
    return (
      <div className="agenda-view" aria-busy="true" aria-label="Cargando citas">
        {[3, 2, 3].map((rows, d) => (
          <section key={d} className="agenda-day agenda-day--ghost">
            <header className="agenda-day-head">
              <span className="agenda-ghost-badge cal-ghost" />
              <span className="agenda-ghost-title cal-ghost" />
            </header>
            <ul>
              {Array.from({ length: rows }, (_, r) => (
                <li key={r} className="agenda-row">
                  <span className="agenda-ghost-time cal-ghost" />
                  <span className="agenda-ghost-card cal-ghost" style={{ width: `${92 - ((d + r) % 3) * 14}%` }} />
                  <span />
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    );
  }

  if (groups.length === 0) {
    return (
      <div className="agenda-view agenda-empty">
        <LuCalendarPlus aria-hidden="true" />
        <strong>No hay citas en estas dos semanas</strong>
        <span>Cuando agendes una, aparecerá aquí en orden, día por día.</span>
        <button type="button" onClick={() => newOn(selectedDate)}>
          <LuPlus aria-hidden="true" />
          Nueva cita
        </button>
      </div>
    );
  }

  return (
    <div className="agenda-view">
      {groups.map(({ day, citas: dayCitas }) => {
        const relative = relativeDayName(day, now);
        const patients = dayCitas.filter((c) => c.id_pac && c.estado !== 'cancelada').length;
        return (
          <section key={day.getTime()} className={`agenda-day${relative === 'Hoy' ? ' is-today' : ''}`}>
            <header className="agenda-day-head">
              <div className="agenda-day-date">
                <b>{day.getDate()}</b>
                <span>
                  {relative && <em>{relative}</em>}
                  {cap(formatLongDate(day).replace(/ \d+ de /, ' · '))}
                </span>
              </div>
              <span className="agenda-day-count">
                {patients} {patients === 1 ? 'paciente' : 'pacientes'}
              </span>
              <button type="button" className="agenda-day-add" onClick={() => newOn(day)} title="Nueva cita este día">
                <LuPlus aria-hidden="true" />
              </button>
            </header>
            <ul>
              {dayCitas.map((c) => {
                const cat = categoryOf(c.categoria);
                const wa = c.celular ? whatsappNumberFrom(c.celular) : null;
                const past = c.end < now;
                const current = c.start <= now && c.end > now && !c.todo_el_dia;
                return (
                  <li
                    key={c.id_cita}
                    className={`agenda-row is-${c.estado}${past ? ' is-past' : ''}${current ? ' is-current' : ''}`}
                    style={{ '--cat': cat.color }}
                  >
                    <span className="agenda-time">
                      {c.todo_el_dia ? (
                        <b>Todo el día</b>
                      ) : (
                        <>
                          <b>{formatTime(c.start)}</b>
                          <small>{durationLabel(Math.round((c.end - c.start) / 60000))}</small>
                        </>
                      )}
                    </span>
                    <button
                      type="button"
                      className="agenda-card"
                      onClick={(e) => onOpen(c, e.currentTarget.getBoundingClientRect())}
                    >
                      <span className="agenda-card-main">
                        <strong>{citaName(c)}</strong>
                        {c.id_pac && c.titulo && <span>{c.titulo}</span>}
                        {!c.id_pac && c.notas && <span>{c.notas}</span>}
                      </span>
                      <span className="agenda-card-tags">
                        {current && <span className="agenda-now">Ahora</span>}
                        {c.serie_id && <LuRepeat className="agenda-repeat" aria-label="Se repite" title="Se repite" />}
                        <span className="agenda-cat">{cat.label}</span>
                        <span className={`cita-estado cita-estado--${c.estado}`}>{ESTADO_BY_ID[c.estado]?.label}</span>
                      </span>
                    </button>
                    {wa?.number ? (
                      <a
                        className="agenda-wa"
                        href={whatsappLink(wa.number)}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={`Escribir a ${citaName(c)} por WhatsApp`}
                        aria-label={`Escribir a ${citaName(c)} por WhatsApp`}
                      >
                        <FaWhatsapp />
                      </a>
                    ) : (
                      <span className="agenda-wa is-empty" aria-hidden="true" />
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
};

export default Agenda;
