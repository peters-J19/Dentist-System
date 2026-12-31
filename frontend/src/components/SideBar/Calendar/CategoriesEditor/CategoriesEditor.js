// Pop-up to manage the calendar's cita categories, opened from the side
// panel's legend ("Editar"). Every change is saved right away:
// - rename (saved when the name field loses focus or on Enter),
// - change color (palette of CATEGORY_COLORS),
// - switch between "Paciente" (citas with a patient) and "Evento",
// - reorder with the arrows,
// - delete: a category still used by citas first asks where to move them,
// - add a new one at the bottom.
// The backend keeps at least one patient and one event category. After a
// change, onChanged(rows, { citasMoved }) passes the fresh list up (and
// whether citas changed category, so the calendar reloads them).
import React, { useEffect, useRef, useState } from 'react';
import { LuX, LuChevronUp, LuChevronDown, LuTrash2, LuPlus, LuTriangleAlert, LuCheck } from 'react-icons/lu';
import { API_URL, requestJson } from '../../../../api';
import { CATEGORY_COLORS } from '../calendarUtils';
import './CategoriesEditor.css';

const JSON_HEADERS = { 'Content-Type': 'application/json' };

// The palette is fixed-positioned under the dot (the list scrolls, which
// would clip it otherwise): `open` holds its { top, left } or null.
function ColorPicker({ value, onPick, label }) {
  const [open, setOpen] = useState(null);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => ref.current && !ref.current.contains(e.target) && setOpen(null);
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);
  return (
    <span className="catd-color" ref={ref}>
      <button
        type="button"
        className="catd-swatch"
        style={{ background: value }}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setOpen((v) => (v ? null : { top: r.bottom + 6, left: r.left - 6 }));
        }}
        aria-label={label}
        title="Cambiar color"
      />
      {open && (
        <span className="catd-palette" role="listbox" aria-label="Colores" style={{ top: open.top, left: open.left }}>
          {CATEGORY_COLORS.map((c) => (
            <button
              type="button"
              key={c}
              role="option"
              aria-selected={c === value}
              style={{ background: c }}
              onClick={() => {
                onPick(c);
                setOpen(null);
              }}
            >
              {c === value && <LuCheck aria-hidden="true" />}
            </button>
          ))}
        </span>
      )}
    </span>
  );
}

function KindSwitch({ value, onChange }) {
  return (
    <span className="catd-kind" role="radiogroup" aria-label="Para">
      <button type="button" role="radio" aria-checked={value} onClick={() => !value && onChange(true)}>
        Paciente
      </button>
      <button type="button" role="radio" aria-checked={!value} onClick={() => value && onChange(false)}>
        Evento
      </button>
    </span>
  );
}

function CategoriesEditor({ categories, onChanged, onClose }) {
  const [names, setNames] = useState(() => Object.fromEntries(categories.map((c) => [c.id, c.label])));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [deleting, setDeleting] = useState(null); // { id, moveTo }
  const [draft, setDraft] = useState({ nombre: '', color: CATEGORY_COLORS[6], con_paciente: true });

  // Keep typed names in sync when the list changes (another row saved).
  useEffect(() => {
    setNames((prev) => Object.fromEntries(categories.map((c) => [c.id, prev[c.id] ?? c.label])));
  }, [categories]);

  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && !busy && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [busy, onClose]);

  // Runs a request, then reloads the list and passes it up.
  const run = async (request, { citasMoved = false } = {}) => {
    setBusy(true);
    setError(null);
    try {
      await request();
      const rows = await requestJson(`${API_URL}/categorias`);
      onChanged(rows, { citasMoved });
      return true;
    } catch (err) {
      setError(err);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const save = (cat, changes) =>
    run(() =>
      requestJson(`${API_URL}/categorias/${cat.id}`, {
        method: 'PUT',
        headers: JSON_HEADERS,
        body: JSON.stringify({ nombre: cat.label, color: cat.color, con_paciente: cat.patient, ...changes }),
      })
    );

  const saveName = (cat) => {
    const nombre = (names[cat.id] || '').trim();
    if (!nombre) {
      setNames((prev) => ({ ...prev, [cat.id]: cat.label }));
      return;
    }
    if (nombre !== cat.label) save(cat, { nombre });
  };

  const move = (index, dir) => {
    const ids = categories.map((c) => c.id);
    const target = index + dir;
    if (target < 0 || target >= ids.length) return;
    [ids[index], ids[target]] = [ids[target], ids[index]];
    run(() => requestJson(`${API_URL}/categorias/orden`, { method: 'PUT', headers: JSON_HEADERS, body: JSON.stringify({ ids }) }));
  };

  const confirmDelete = async () => {
    const cat = categories.find((c) => c.id === deleting.id);
    const query = cat.citas > 0 ? `?mover_a=${encodeURIComponent(deleting.moveTo)}` : '';
    const ok = await run(() => requestJson(`${API_URL}/categorias/${cat.id}${query}`, { method: 'DELETE' }), {
      citasMoved: cat.citas > 0,
    });
    if (ok) setDeleting(null);
  };

  const add = async () => {
    if (!draft.nombre.trim()) {
      setError({ message: 'Escribe un nombre para la nueva categoría.' });
      return;
    }
    const ok = await run(() =>
      requestJson(`${API_URL}/categorias`, { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(draft) })
    );
    if (ok) setDraft((d) => ({ ...d, nombre: '' }));
  };

  return (
    <div className="catd-backdrop">
      <div className="catd" role="dialog" aria-modal="true" aria-labelledby="catd-title">
        <div className="catd-head">
          <div>
            <h2 id="catd-title">Categorías</h2>
            <p>Los cambios se guardan al momento.</p>
          </div>
          <button type="button" className="catd-close" onClick={onClose} aria-label="Cerrar" disabled={busy}>
            <LuX />
          </button>
        </div>

        {error && (
          <div className="catd-error" role="alert">
            <LuTriangleAlert aria-hidden="true" />
            <span>
              {error.message}
              {error.detail && <small>Detalle técnico: {error.detail}</small>}
            </span>
          </div>
        )}

        <ul className={`catd-list${busy ? ' is-busy' : ''}`}>
          {categories.map((cat, i) => (
            <li key={cat.id} style={{ '--cat': cat.color }}>
              <div className="catd-row">
                <span className="catd-order">
                  <button type="button" onClick={() => move(i, -1)} disabled={busy || i === 0} aria-label="Subir">
                    <LuChevronUp />
                  </button>
                  <button
                    type="button"
                    onClick={() => move(i, 1)}
                    disabled={busy || i === categories.length - 1}
                    aria-label="Bajar"
                  >
                    <LuChevronDown />
                  </button>
                </span>
                <ColorPicker value={cat.color} onPick={(color) => save(cat, { color })} label={`Color de ${cat.label}`} />
                <input
                  className="catd-name"
                  value={names[cat.id] ?? cat.label}
                  maxLength={40}
                  onChange={(e) => setNames((prev) => ({ ...prev, [cat.id]: e.target.value }))}
                  onBlur={() => saveName(cat)}
                  onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
                  aria-label="Nombre"
                />
                <KindSwitch value={cat.patient} onChange={(con_paciente) => save(cat, { con_paciente })} />
                <span className="catd-count">{cat.citas ?? 0} citas</span>
                <button
                  type="button"
                  className="catd-delete"
                  onClick={() => {
                    const other = categories.find((c) => c.id !== cat.id && c.patient === cat.patient) || categories.find((c) => c.id !== cat.id);
                    setDeleting({ id: cat.id, moveTo: other?.id });
                    setError(null);
                  }}
                  disabled={busy}
                  aria-label={`Eliminar ${cat.label}`}
                  title="Eliminar"
                >
                  <LuTrash2 />
                </button>
              </div>
              {deleting?.id === cat.id && (
                <div className="catd-confirm">
                  {cat.citas > 0 ? (
                    <>
                      <span>
                        <strong>{cat.label}</strong> tiene {cat.citas} {cat.citas === 1 ? 'cita' : 'citas'}. Pasarlas a:
                      </span>
                      <select value={deleting.moveTo} onChange={(e) => setDeleting((d) => ({ ...d, moveTo: e.target.value }))}>
                        {categories
                          .filter((c) => c.id !== cat.id)
                          .map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.label}
                            </option>
                          ))}
                      </select>
                    </>
                  ) : (
                    <span>
                      ¿Eliminar <strong>{cat.label}</strong>?
                    </span>
                  )}
                  <button type="button" className="catd-confirm-yes" onClick={confirmDelete} disabled={busy}>
                    {cat.citas > 0 ? 'Mover y eliminar' : 'Sí, eliminar'}
                  </button>
                  <button type="button" className="catd-confirm-no" onClick={() => setDeleting(null)} disabled={busy}>
                    No
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>

        <div className="catd-add" style={{ '--cat': draft.color }}>
          <span className="catd-add-label">Nueva</span>
          <ColorPicker value={draft.color} onPick={(color) => setDraft((d) => ({ ...d, color }))} label="Color de la nueva categoría" />
          <input
            className="catd-name"
            value={draft.nombre}
            maxLength={40}
            placeholder="Nombre, p. ej. Ortodoncia"
            onChange={(e) => {
              setDraft((d) => ({ ...d, nombre: e.target.value }));
              setError(null);
            }}
            onKeyDown={(e) => e.key === 'Enter' && add()}
            aria-label="Nombre de la nueva categoría"
          />
          <KindSwitch value={draft.con_paciente} onChange={(con_paciente) => setDraft((d) => ({ ...d, con_paciente }))} />
          <button type="button" className="catd-add-btn" onClick={add} disabled={busy}>
            <LuPlus aria-hidden="true" />
            Añadir
          </button>
        </div>
      </div>
    </div>
  );
}

export default CategoriesEditor;
