// Asks whether a change to a repeating cita applies to "Solo esta cita" or
// "Esta y las siguientes" (the later citas of the same series). Used when
// saving edits and when deleting. Styled like ConfirmDialog and stacked
// above the cita editor.
import React, { useEffect } from 'react';
import { LuRepeat, LuCalendarCheck2, LuCalendarRange } from 'react-icons/lu';
import './ScopeDialog.css';

function ScopeDialog({ title, message, noun = 'cita', danger = false, busy = false, onChoose, onCancel }) {
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && !busy && onCancel();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [busy, onCancel]);

  return (
    <div className="scope-backdrop">
      <div className={`scope-dialog${danger ? ' is-danger' : ''}`} role="dialog" aria-modal="true" aria-labelledby="scope-title">
        <span className="scope-icon" aria-hidden="true">
          <LuRepeat />
        </span>
        <h3 id="scope-title">{title}</h3>
        <p>{message}</p>
        <div className="scope-options">
          <button type="button" onClick={() => onChoose('only')} disabled={busy}>
            <LuCalendarCheck2 aria-hidden="true" />
            <span>
              <strong>Solo {noun === 'cita' ? 'esta cita' : 'este evento'}</strong>
              <small>Las demás de la serie no cambian</small>
            </span>
          </button>
          <button type="button" onClick={() => onChoose('following')} disabled={busy}>
            <LuCalendarRange aria-hidden="true" />
            <span>
              <strong>{noun === 'cita' ? 'Esta y las siguientes' : 'Este y los siguientes'}</strong>
              <small>{noun === 'cita' ? 'También todas las que vienen después en la serie' : 'También todos los que vienen después en la serie'}</small>
            </span>
          </button>
        </div>
        <button type="button" className="scope-cancel" onClick={onCancel} disabled={busy}>
          {busy ? 'Un momento…' : 'Volver'}
        </button>
      </div>
    </div>
  );
}

export default ScopeDialog;
