// The app's own in-page dialog, used instead of the browser's window.confirm /
// window.alert: a dimmed overlay with a centered card, a colored icon, large
// text and large buttons. With cancelLabel={null} it's a one-button notice.
// While `busy` (a request in flight) it shows a moving progress bar and a
// spinner in the confirm button. `detail` is an optional small technical line
// (error code etc.) for the user to pass on when reporting a problem.
// It only closes through its buttons or Escape — not by clicking the overlay,
// so a double-click on the button that opened it can't dismiss it instantly.
import React, { useEffect, useRef } from 'react';
import {
  FaQuestionCircle,
  FaExclamationTriangle,
  FaTrashAlt,
  FaInfoCircle,
  FaTimesCircle,
} from 'react-icons/fa';
import './ConfirmDialog.css';

const VARIANT_ICONS = {
  question: FaQuestionCircle,
  warning: FaExclamationTriangle,
  danger: FaTrashAlt,
  info: FaInfoCircle,
  error: FaTimesCircle,
};

function ConfirmDialog({
  open,
  variant = 'question',
  title,
  message,
  detail,
  confirmLabel = 'Aceptar',
  cancelLabel = 'Cancelar',
  busy = false,
  busyLabel = 'Un momento…',
  focusCancel = false,
  onConfirm,
  onCancel,
}) {
  const confirmRef = useRef(null);
  const cancelRef = useRef(null);

  // Destructive dialogs start focused on the safe button, so pressing Enter
  // by habit doesn't delete or discard anything.
  useEffect(() => {
    if (!open) return;
    const target = focusCancel && cancelRef.current ? cancelRef.current : confirmRef.current;
    target?.focus();
  }, [open, focusCancel]);

  useEffect(() => {
    if (!open) return undefined;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && !busy) {
        (cancelLabel ? onCancel : onConfirm)?.();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, busy, cancelLabel, onCancel, onConfirm]);

  if (!open) return null;

  const Icon = VARIANT_ICONS[variant] || FaInfoCircle;

  return (
    <div className="confirm-dialog-overlay">
      <div
        className={`confirm-dialog confirm-dialog--${variant}${busy ? ' confirm-dialog--busy' : ''}`}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-dialog-title"
        aria-busy={busy}
      >
        {busy && <div className="confirm-dialog-progress" />}
        <div className="confirm-dialog-icon">
          <Icon />
        </div>
        <h2 id="confirm-dialog-title" className="confirm-dialog-title">
          {title}
        </h2>
        {message && <div className="confirm-dialog-message">{message}</div>}
        {detail && <div className="confirm-dialog-detail">Detalle técnico: {detail}</div>}
        <div className="confirm-dialog-actions">
          {cancelLabel && (
            <button
              type="button"
              ref={cancelRef}
              className="confirm-dialog-btn confirm-dialog-btn--secondary"
              onClick={onCancel}
              disabled={busy}
            >
              {cancelLabel}
            </button>
          )}
          <button
            type="button"
            ref={confirmRef}
            className="confirm-dialog-btn confirm-dialog-btn--confirm"
            onClick={onConfirm}
            disabled={busy}
          >
            {busy ? (
              <>
                <span className="confirm-dialog-spinner" aria-hidden="true" />
                {busyLabel}
              </>
            ) : (
              confirmLabel
            )}
          </button>
        </div>
      </div>
    </div>
  );
}

export default ConfirmDialog;
