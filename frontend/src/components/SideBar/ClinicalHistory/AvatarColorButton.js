// The patient's initials avatar in the Ficha profile header. For a saved
// patient it's a button: clicking it opens a palette to choose the avatar
// color (or "Automático", the color picked from the patient's id), saved
// immediately through PUT /patients/:id/color — separately from Guardar,
// so it never touches unsaved form edits. The chosen color then shows
// everywhere the patient's avatar appears. Before a new patient is saved
// it's just the (non-clickable) avatar.
import React, { useEffect, useRef, useState } from 'react';
import { LuCheck, LuUserRoundPlus, LuWandSparkles } from 'react-icons/lu';
import { API_URL, requestJson } from '../../../api';
import { AVATAR_PALETTE, autoAvatarColor } from '../patientSearch';

function AvatarColorButton({ patient, avatar, showInitials, onSaved, onError }) {
  const [open, setOpen] = useState(null); // { top, left } of the palette
  const [saving, setSaving] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => ref.current && !ref.current.contains(e.target) && setOpen(null);
    const onKey = (e) => e.key === 'Escape' && setOpen(null);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const content = showInitials ? avatar.initials : <LuUserRoundPlus />;

  if (!patient) {
    return (
      <span className="ficha-profile-avatar" aria-hidden="true">
        {content}
      </span>
    );
  }

  const choose = async (color) => {
    setOpen(null);
    if ((patient.color || null) === color) return;
    setSaving(true);
    try {
      const updated = await requestJson(`${API_URL}/patients/${patient.id_pac}/color`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ color }),
      });
      onSaved(updated);
    } catch (err) {
      onError(err);
    } finally {
      setSaving(false);
    }
  };

  const current = patient.color || null;
  const auto = autoAvatarColor(patient.id_pac);

  return (
    <span className="ficha-avatar-picker" ref={ref}>
      <button
        type="button"
        className={`ficha-profile-avatar is-button${saving ? ' is-saving' : ''}`}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setOpen((v) => (v ? null : { top: r.bottom + 8, left: r.left - 4 }));
        }}
        title="Cambiar el color"
        aria-label="Cambiar el color del paciente"
        aria-expanded={Boolean(open)}
      >
        {content}
      </button>
      {open && (
        <span className="ficha-avatar-palette" style={{ top: open.top, left: open.left }} role="dialog" aria-label="Color del paciente">
          <span className="ficha-avatar-palette-title">Color del paciente</span>
          <span className="ficha-avatar-palette-grid">
            {AVATAR_PALETTE.map((c) => (
              <button
                type="button"
                key={c}
                style={{ background: c }}
                onClick={() => choose(c)}
                aria-label={`Color ${c}`}
                aria-pressed={current === c}
              >
                {current === c && <LuCheck aria-hidden="true" />}
              </button>
            ))}
          </span>
          <button
            type="button"
            className="ficha-avatar-auto"
            onClick={() => choose(null)}
            aria-pressed={current === null}
          >
            <i style={{ background: auto }} aria-hidden="true" />
            <LuWandSparkles aria-hidden="true" />
            Automático
            {current === null && <LuCheck className="ficha-avatar-auto-check" aria-hidden="true" />}
          </button>
        </span>
      )}
    </span>
  );
}

export default AvatarColorButton;
