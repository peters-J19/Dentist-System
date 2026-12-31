// Details card for one cita, opened by clicking it anywhere in the calendar.
// Placed beside the clicked element (flipping to stay on screen). Shows the
// category, patient or event name, when, the estado with one-click changes
// (Confirmar / Completada / No asistió), the patient's phone with a WhatsApp
// button, notes, and Abrir ficha / Editar / Eliminar. Escape or a click
// outside closes it.
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { FaWhatsapp } from 'react-icons/fa';
import {
  LuX,
  LuClock,
  LuPhone,
  LuStickyNote,
  LuPencil,
  LuTrash2,
  LuFileUser,
  LuCheck,
  LuCircleCheckBig,
  LuUserX,
  LuRotateCcw,
  LuRepeat,
} from 'react-icons/lu';
import { whatsappLink, whatsappNumberFrom } from '../../ClinicalHistory/whatsapp';
import {
  categoryOf,
  ESTADO_BY_ID,
  cap,
  citaName,
  durationLabel,
  formatLongDate,
  formatTime,
  relativeDayName,
  sameDay,
} from '../calendarUtils';
import './CitaPopover.css';

const WIDTH = 340;
const GAP = 10;

function CitaPopover({ cita, anchor, now, onClose, onEdit, onDelete, onEstado, onOpenFicha }) {
  const ref = useRef(null);
  const [pos, setPos] = useState({ left: -9999, top: 0 });
  const category = categoryOf(cita.categoria);
  const estado = ESTADO_BY_ID[cita.estado];
  const isPast = cita.end < now;

  // Beside the anchor if there's room, otherwise below/above it; always
  // kept inside the window.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !anchor) return;
    const h = el.offsetHeight;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    let left = anchor.right + GAP;
    if (left + WIDTH > vw - 12) left = anchor.left - WIDTH - GAP;
    if (left < 12) left = Math.min(Math.max(anchor.left, 12), vw - WIDTH - 12);
    let top = anchor.top;
    if (left === Math.min(Math.max(anchor.left, 12), vw - WIDTH - 12)) top = anchor.bottom + GAP;
    if (top + h > vh - 12) top = Math.max(12, vh - h - 12);
    setPos({ left, top });
  }, [anchor, cita]);

  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    const onDown = (e) => ref.current && !ref.current.contains(e.target) && onClose();
    document.addEventListener('keydown', onKey);
    // Next tick, so the click that opened it doesn't close it again.
    const timer = setTimeout(() => document.addEventListener('mousedown', onDown), 0);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onDown);
    };
  }, [onClose]);

  const relative = relativeDayName(cita.start, now);
  const multiDay = !sameDay(cita.start, new Date(cita.end.getTime() - 1));
  let when;
  if (cita.todo_el_dia) {
    when = multiDay
      ? `${cap(formatLongDate(cita.start))} – ${formatLongDate(new Date(cita.end.getTime() - 1))}`
      : `${relative ? `${relative}, ` : ''}${relative ? formatLongDate(cita.start) : cap(formatLongDate(cita.start))} · Todo el día`;
  } else {
    const day = relative ? `${relative}, ${formatLongDate(cita.start)}` : cap(formatLongDate(cita.start));
    when = `${day} · ${formatTime(cita.start)} – ${formatTime(cita.end)}`;
  }

  const phone = cita.celular || cita.telefono;
  const wa = cita.celular ? whatsappNumberFrom(cita.celular) : null;

  // Quick estado changes that make sense right now.
  const actions = [];
  if (cita.estado === 'programada') actions.push({ id: 'confirmada', label: 'Confirmar', Icon: LuCheck });
  if (['programada', 'confirmada'].includes(cita.estado) && cita.start <= now) {
    actions.push({ id: 'completada', label: 'Completada', Icon: LuCircleCheckBig });
    if (cita.id_pac) actions.push({ id: 'no_asistio', label: 'No asistió', Icon: LuUserX });
  }
  if (['completada', 'no_asistio', 'cancelada'].includes(cita.estado)) {
    actions.push({ id: 'programada', label: 'Volver a programada', Icon: LuRotateCcw });
  }

  return (
    <div
      ref={ref}
      className="cita-pop"
      role="dialog"
      aria-label={citaName(cita)}
      style={{ left: pos.left, top: pos.top, width: WIDTH, '--cat': category.color }}
    >
      <div className="cita-pop-band">
        <span className="cita-pop-cat">{category.label}</span>
        <span className={`cita-estado cita-estado--${cita.estado}`}>{estado?.label}</span>
        <button type="button" className="cita-pop-close" onClick={onClose} aria-label="Cerrar">
          <LuX />
        </button>
      </div>

      <div className="cita-pop-body">
        <h3 className={cita.estado === 'cancelada' ? 'is-cancelled' : undefined}>{citaName(cita)}</h3>
        {cita.id_pac && cita.titulo && <p className="cita-pop-motivo">{cita.titulo}</p>}

        <p className="cita-pop-line">
          <LuClock aria-hidden="true" />
          <span>
            {when}
            {!cita.todo_el_dia && (
              <small> ({durationLabel(Math.round((cita.end - cita.start) / 60000))})</small>
            )}
          </span>
        </p>

        {cita.serie_id && (
          <p className="cita-pop-line">
            <LuRepeat aria-hidden="true" />
            <span>Se repite: forma parte de una serie</span>
          </p>
        )}

        {phone && (
          <p className="cita-pop-line">
            <LuPhone aria-hidden="true" />
            <span>{phone}</span>
            {wa?.number && (
              <a
                className="cita-pop-wa"
                href={whatsappLink(wa.number)}
                target="_blank"
                rel="noopener noreferrer"
                title="Escribir por WhatsApp"
              >
                <FaWhatsapp aria-hidden="true" />
                WhatsApp
              </a>
            )}
          </p>
        )}

        {cita.notas && (
          <p className="cita-pop-line cita-pop-notes">
            <LuStickyNote aria-hidden="true" />
            <span>{cita.notas}</span>
          </p>
        )}

        {actions.length > 0 && (
          <div className="cita-pop-actions">
            {isPast && cita.estado === 'programada' && <span className="cita-pop-hint">¿Cómo fue esta cita?</span>}
            <div>
              {actions.map(({ id, label, Icon }) => (
                <button type="button" key={id} className={`cita-pop-estado-btn is-${id}`} onClick={() => onEstado(cita, id)}>
                  <Icon aria-hidden="true" />
                  {label}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="cita-pop-foot">
        {cita.id_pac && (
          <button type="button" className="cita-pop-link" onClick={() => onOpenFicha(cita)}>
            <LuFileUser aria-hidden="true" />
            Abrir ficha
          </button>
        )}
        <span className="cita-pop-spacer" />
        <button type="button" className="cita-pop-icon-btn is-danger" onClick={() => onDelete(cita)} title="Eliminar" aria-label="Eliminar">
          <LuTrash2 />
        </button>
        <button type="button" className="cita-pop-edit" onClick={() => onEdit(cita)}>
          <LuPencil aria-hidden="true" />
          Editar
        </button>
      </div>
    </div>
  );
}

export default CitaPopover;
