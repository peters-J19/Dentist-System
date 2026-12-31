// Cancelar / Guardar pair used on the Ficha Clinica page (patient data) and
// in the odontograma editor. Guardar carries a small tab on its top edge
// that shows the save status: "Al día" (nothing to save), "N cambios" in
// amber (hovering it lists the changed fields), "Guardado" briefly after a
// save, or a custom text such as "Paciente nuevo". Styles are in
// ClinicalHistory.css (.ficha-actions*).
import React from 'react';
import { LuUndo2, LuSave, LuCheck } from 'react-icons/lu';

// status: 'clean' | 'dirty' | 'saved'
function FichaActions({
  status,
  tabText,
  tabCheck = true,
  changedLabels = [],
  saveLabel = 'Guardar cambios',
  onCancel,
  onSave,
  disabled = false,
  className = '',
}) {
  const tip = status === 'dirty' && changedLabels.length > 0 ? `Cambiaste: ${changedLabels.join(' · ')}` : null;

  return (
    <div className={`ficha-actions ficha-actions--${status} ${className}`}>
      <button type="button" className="ficha-actions-cancel" onClick={onCancel} disabled={disabled}>
        <span className="ficha-actions-well" aria-hidden="true">
          <LuUndo2 />
        </span>
        <span className="ficha-actions-cancel-label">Cancelar</span>
      </button>
      <button type="button" className="ficha-actions-save" onClick={onSave} disabled={disabled}>
        <span className="ficha-actions-tab" role="status">
          {status === 'dirty' && <span className="ficha-actions-dot" aria-hidden="true" />}
          {status !== 'dirty' && tabCheck && <LuCheck aria-hidden="true" />}
          {tabText}
        </span>
        {tip && <span className="ficha-actions-tip">{tip}</span>}
        <span className="ficha-actions-icon" aria-hidden="true">
          {status === 'saved' ? <LuCheck /> : <LuSave />}
        </span>
        <span>{saveLabel}</span>
      </button>
    </div>
  );
}

export default FichaActions;
