// Ficha Clinica page (component/directory named ClinicalHistory; the UI
// label stays "Ficha Clinica"). One page both creates and edits patients:
// - With no patient loaded it's in new-patient ("Añadiendo") mode, and Guardar adds a
//   new patient; once a patient is searched/loaded (or just added), Guardar
//   updates that patient instead. The loaded record's id_pac decides which.
// - Cancelar discards unsaved edits, Eliminar paciente deletes the loaded one;
//   every one of these goes through an in-page ConfirmDialog first.
// - The loaded patient + unsaved edits live in SideBar (see fichaSession.js),
//   so switching pages and coming back keeps them.
// Can be opened on a given patient from the calendar ("Abrir ficha").
// Layout below the top row: a patient profile column on the left (name,
// details as label/value lines, Visitas/Cobros/Saldo tiles, notes, and
// Cancelar/Guardar) and a large odontograma on the right. "Editar
// odontograma" enters focus mode: the profile folds into a slim strip and
// the odontograma editor takes the space.
// Cobros Totales, Saldo and Visitas are read-only — calculated from Citas
// data, never written here. The odontograma (chart + Observaciones) is local
// state only for now (no odontogramas table/route yet): it starts empty for
// each patient and is lost on reload.
import React, { useState, useRef, useEffect, useMemo } from 'react';
import { useLocation, useNavigate, useOutletContext } from 'react-router-dom';
import { FaUserPlus, FaUserEdit, FaWhatsapp } from 'react-icons/fa';
import { TbDeviceLandlinePhone } from 'react-icons/tb';
import {
  LuSearch,
  LuSearchX,
  LuX,
  LuLoaderCircle,
  LuCircleCheck,
  LuTriangleAlert,
  LuRefreshCw,
  LuPhone,
  LuChevronRight,
  LuScissors,
  LuArrowLeftRight,
  LuUserRoundPlus,
  LuTrash2,
  LuCake,
  LuBriefcase,
  LuMapPin,
  LuMap,
  LuMail,
} from 'react-icons/lu';
import ConfirmDialog from '../../ConfirmDialog/ConfirmDialog';
import { API_URL, requestJson } from '../../../api';
import { foldText, toSearchTokens, patientMatches, avatarFor } from '../patientSearch';
import FichaActions from './FichaActions';
import AvatarColorButton from './AvatarColorButton';
import BirthDateField from './BirthDateField/BirthDateField';
import Odontograma, { EMPTY_ODONTOGRAMA } from './Odontograma/Odontograma';
import { whatsappNumberFrom, whatsappLink } from './whatsapp';
import {
  EMPTY_FICHA_FORM,
  EMPTY_FICHA_SESSION,
  FICHA_FIELD_LABELS,
  changedFichaFields,
  formFromPatient,
  patientFullName,
  toMinimalPatient,
} from './fichaSession';
import './ClinicalHistory.css';

// Input limits matching the pacientes column sizes (notas_pac is a text
// column; its cap matches the backend's own).
const MAX_LENGTH = {
  nombre: 100,
  apellidos: 100,
  celular: 50,
  telefono: 50,
  email: 254,
  domicilio: 200,
  zona: 100,
  profesion: 200,
  notas_pac: 2000,
};

const MIN_BIRTH_DATE = '1900-01-01';

// Same loose shape check as the backend: something@something.something.
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Age in whole years as of today, accounting for whether the birthday has
// happened yet this year. There's no "edad" column in the database — age is
// always derived from fecha_nac, whether that date just came from the picker
// or from a fetched patient record, so it never goes stale.
function calculateAge(fechaNac) {
  // While she's still typing, fecha_nac holds the partial text, not a date.
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fechaNac || '')) return '';

  const birthDate = new Date(fechaNac);
  const today = new Date();
  const age = today.getFullYear() - birthDate.getFullYear();
  const hasHadBirthday =
    today.getMonth() > birthDate.getMonth() ||
    (today.getMonth() === birthDate.getMonth() && today.getDate() >= birthDate.getDate());
  const computedAge = hasHadBirthday ? age : age - 1;

  return computedAge < 0 ? '' : computedAge;
}

// Today's date in the browser's own timezone, as 'YYYY-MM-DD' (the same
// format the date input uses), for blocking future birth dates.
function todayLocalIso() {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
}

// Formats a monetary value as "$123" or "- $123" for negatives (no "-" for
// zero/positive).
function formatCurrency(num) {
  if (num == null || isNaN(num)) return '---';
  return num < 0 ? `- $${Math.abs(num)}` : `$${num}`;
}

// Saldo is green at 0 (nothing owed) or positive (patient has a credit for
// a future appointment), red when negative (patient owes money) — a "tab"
// she can track. Cobros Totales has no such logic: it's a monotonically
// increasing lifetime total that should never go negative, so it always
// displays in the default gray.
function getSaldoColorClass(num) {
  if (num == null || isNaN(num)) return '';
  return num < 0 ? 'red-text' : 'green-text';
}

// Splits text into [{ text, match }] runs, marking every occurrence of any
// search token (accent/case-insensitive) for <mark> highlighting.
function highlightParts(text, tokens) {
  const folded = foldText(text);
  const marked = new Array(text.length).fill(false);
  tokens.forEach((token) => {
    let index = folded.indexOf(token);
    while (index !== -1) {
      for (let k = index; k < index + token.length; k++) marked[k] = true;
      index = folded.indexOf(token, index + 1);
    }
  });

  const parts = [];
  for (let i = 0; i < text.length; i++) {
    const last = parts[parts.length - 1];
    if (last && last.match === marked[i]) last.text += text[i];
    else parts.push({ text: text[i], match: marked[i] });
  }
  return parts;
}

function Highlight({ text, tokens }) {
  if (!text) return null;
  return highlightParts(text, tokens).map((part, i) =>
    part.match ? <mark key={i}>{part.text}</mark> : <React.Fragment key={i}>{part.text}</React.Fragment>
  );
}

// Eliminar paciente's break animation: how long the cut + dissolve runs
// before the page clears, and how long the empty coupon takes to fade back
// in (both match the keyframes in ClinicalHistory.css).
const DELETE_BREAK_MS = 1100;
const DELETE_RETURN_MS = 450;

// The small pieces the coupon dissolves into: a 10 x 3 grid whose inner
// points are nudged a little (fixed pseudo-random values, so it looks the
// same every time), giving irregular pieces that still tile the button
// exactly. Each piece drifts a few px away from the cut line (at ~19% of
// the width, between stub and label), shrinks and fades; pieces nearer the
// cut go first, so the coupon dissolves outward from where it was cut.
const DELETE_SHARDS = (() => {
  const COLS = 10;
  const ROWS = 3;
  const CUT = 19;
  const rand = (seed) => {
    const x = Math.sin(seed * 12.9898) * 43758.5453;
    return x - Math.floor(x);
  };
  const point = (c, r) => {
    const x = (c / COLS) * 100 + (c > 0 && c < COLS ? (rand(c * 7 + r * 13) - 0.5) * 5 : 0);
    const y = (r / ROWS) * 100 + (r > 0 && r < ROWS ? (rand(c * 11 + r * 17) - 0.5) * 16 : 0);
    return [x, y];
  };
  const shards = [];
  for (let r = 0; r < ROWS; r += 1) {
    for (let c = 0; c < COLS; c += 1) {
      const corners = [point(c, r), point(c + 1, r), point(c + 1, r + 1), point(c, r + 1)];
      const cx = corners.reduce((sum, [x]) => sum + x, 0) / 4;
      const cy = corners.reduce((sum, [, y]) => sum + y, 0) / 4;
      const seed = r * COLS + c + 1;
      const side = cx < CUT ? -1 : 1;
      shards.push({
        clip: corners.map(([x, y]) => `${x.toFixed(1)}% ${y.toFixed(1)}%`).join(', '),
        origin: `${cx.toFixed(1)}% ${cy.toFixed(1)}%`,
        dx: Math.round(side * (6 + rand(seed) * 14)),
        dy: Math.round(-8 + rand(seed + 50) * 14),
        rot: Math.round((rand(seed + 100) - 0.5) * 50),
        delay: Math.round(200 + (Math.abs(cx - CUT) / 100) * 380 + rand(seed + 150) * 50),
      });
    }
  }
  return shards;
})();

function ClinicalHistory() {
  const {
    patientCache,
    patientCacheStatus,
    reloadPatientCache,
    addPatientToCache,
    updatePatientInCache,
    removePatientFromCache,
    fichaSession,
    setFichaSession,
  } = useOutletContext();

  const { patient, form, searchTerm } = fichaSession;
  const changedFields = changedFichaFields(fichaSession);
  const isDirty = changedFields.length > 0;
  const edad = calculateAge(form.fecha_nac);

  const [showDropdown, setShowDropdown] = useState(false);
  const [loadingStatus, setLoadingStatus] = useState('');

  // Which required fields failed the last save attempt (outlined in red
  // until edited again).
  const [fieldErrors, setFieldErrors] = useState({});

  // The open ConfirmDialog's settings (null = closed). onConfirm may be async;
  // dialogBusy covers the request it makes, and the ref blocks a second click
  // landing before the busy state has re-rendered.
  const [dialog, setDialog] = useState(null);
  const [dialogBusy, setDialogBusy] = useState(false);
  const dialogBusyRef = useRef(false);

  // Short confirmation message shown just above Guardar/Cancelar.
  const [toast, setToast] = useState(null);

  // Each patient fetch gets a number; a response is only applied if no newer
  // fetch started meanwhile, so clicking two patients quickly can't let the
  // slower first response overwrite the second.
  const loadRequestRef = useRef(0);

  // The profile column, so its inputs' scroll positions can be reset to the
  // start after a patient loads (see the patient effect below), and so
  // "Paciente nuevo" can put the cursor in Nombre.
  const infoContainerRef = useRef(null);

  // notas_pac's own vertical scroll, reset the same way.
  const notasPacRef = useRef(null);

  // Odontograma chart + Observaciones (local only, see the top comment), and
  // whether its editor is open (focus mode).
  const [odontograma, setOdontograma] = useState(EMPTY_ODONTOGRAMA);
  const [odontogramaEditing, setOdontogramaEditing] = useState(false);

  // Guardar's tab says "Guardado" for a moment after a successful save.
  const [justSaved, setJustSaved] = useState(false);

  // Filters the already-loaded patient cache client-side as the user types,
  // rather than hitting the backend on every keystroke.
  const searchTokens = useMemo(() => toSearchTokens(searchTerm), [searchTerm]);
  const filteredPatients = useMemo(
    () => (searchTokens.length ? patientCache.filter((p) => patientMatches(p, searchTokens)) : []),
    [searchTokens, patientCache]
  );

  // Which result the arrow keys / hover have highlighted (Enter opens it).
  const [activeIndex, setActiveIndex] = useState(0);
  const resultsListRef = useRef(null);

  // With a patient open, the search bar shows their card instead of the
  // input, until "Cambiar paciente" reopens the input (searchOpen). With no
  // patient it's always the input.
  const [searchOpen, setSearchOpen] = useState(false);
  const searchInputRef = useRef(null);
  const showPatientCard = Boolean(patient) && !searchOpen;

  useEffect(() => {
    if (searchOpen) searchInputRef.current?.focus();
  }, [searchOpen]);

  // Eliminar paciente's animation phase: 'armed' (scissors held at the
  // bottom of the cut line while the confirmation is open), 'breaking' (the
  // scissors cut back up and the coupon dissolves after a confirmed delete), 'returning' (the
  // empty-state coupon fading back in), or null.
  const [deletePhase, setDeletePhase] = useState(null);

  // Closing the confirmation without deleting puts the scissors back.
  useEffect(() => {
    if (!dialog) setDeletePhase((phase) => (phase === 'armed' ? null : phase));
  }, [dialog]);

  useEffect(() => {
    setActiveIndex(0);
  }, [searchTerm]);

  useEffect(() => {
    resultsListRef.current?.children[activeIndex]?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex]);

  // Runs whenever a different patient is loaded or cleared (not on typing):
  // the search bar goes back to showing the (new) patient's card.
  useEffect(() => {
    setSearchOpen(false);
    searchInputRef.current?.blur();
    if (infoContainerRef.current) {
      infoContainerRef.current.querySelectorAll('input').forEach((input) => {
        input.scrollLeft = 0;
      });
    }
    if (notasPacRef.current) {
      notasPacRef.current.scrollTop = 0;
    }
  }, [patient]);

  // A different patient (or closing the file) clears the odontograma and
  // closes its editor. Going from no patient to a newly added one keeps it,
  // so a chart drawn while adding the patient isn't thrown away on save.
  const lastPatientIdRef = useRef(patient?.id_pac ?? null);
  useEffect(() => {
    const id = patient?.id_pac ?? null;
    const previous = lastPatientIdRef.current;
    lastPatientIdRef.current = id;
    if (previous !== null && previous !== id) {
      setOdontograma(EMPTY_ODONTOGRAMA);
      setOdontogramaEditing(false);
    }
  }, [patient]);

  useEffect(() => {
    if (!justSaved) return undefined;
    const timer = setTimeout(() => setJustSaved(false), 2500);
    return () => clearTimeout(timer);
  }, [justSaved]);

  useEffect(() => {
    if (!toast) return undefined;
    const timer = setTimeout(() => setToast(null), 3000);
    return () => clearTimeout(timer);
  }, [toast]);

  const showToast = (type, text) => setToast({ type, text, id: Date.now() });

  const showErrorDialog = (title, message, detail) =>
    setDialog({ variant: 'error', title, message, detail, confirmLabel: 'Entendido', cancelLabel: null });

  const closeDialog = () => {
    if (!dialogBusyRef.current) setDialog(null);
  };

  const runDialogConfirm = async () => {
    if (dialogBusyRef.current) return;
    if (!dialog?.onConfirm) {
      setDialog(null);
      return;
    }
    dialogBusyRef.current = true;
    setDialogBusy(true);
    try {
      await dialog.onConfirm();
    } finally {
      dialogBusyRef.current = false;
      setDialogBusy(false);
    }
  };

  const setSearchTerm = (value) => setFichaSession((prev) => ({ ...prev, searchTerm: value }));

  // Replaces the loaded patient (or clears it with null) and resets the form
  // to match it.
  const applyPatient = (record) => {
    setFichaSession(
      record
        ? { patient: record, form: formFromPatient(record), searchTerm: patientFullName(record) }
        : EMPTY_FICHA_SESSION
    );
    setFieldErrors({});
  };

  // Runs `action` right away if nothing is unsaved; otherwise asks first
  // whether to throw the unsaved edits away.
  const confirmDiscardThen = (action) => {
    if (!isDirty) {
      action();
      return;
    }
    setDialog({
      variant: 'warning',
      title: 'Cambios sin guardar',
      message: 'Tienes cambios que todavía no has guardado. Si continúas, se perderán.',
      confirmLabel: 'Descartar cambios',
      cancelLabel: 'Seguir editando',
      focusCancel: true,
      onConfirm: () => {
        setDialog(null);
        action();
      },
    });
  };

  const handleFichaFieldChange = (e) => {
    const { name, value } = e.target;
    setFichaSession((prev) => ({ ...prev, form: { ...prev.form, [name]: value } }));
    if (fieldErrors[name]) {
      setFieldErrors((prev) => ({ ...prev, [name]: false }));
    }
  };

  // A field left mid-scroll (from typing past the visible edge) snaps back
  // to showing its start once the user clicks away, rather than staying
  // wherever the caret happened to leave it.
  const resetScrollOnBlur = (e) => {
    e.target.scrollLeft = 0;
  };

  const handleSearchChange = (e) => {
    const { value } = e.target;
    setSearchTerm(value);
    setShowDropdown(value.trim().length >= 1);
  };

  // The cache only has minimal fields, so picking a patient triggers a
  // fetch for their full record; the status icon reflects how that went.
  const loadPatient = async (cached) => {
    const requestId = ++loadRequestRef.current;
    setShowDropdown(false);
    setSearchTerm(patientFullName(cached));
    setLoadingStatus('loading');

    let status;
    try {
      const record = await requestJson(`${API_URL}/patients/${cached.id_pac}`);
      if (requestId !== loadRequestRef.current) return;
      applyPatient(record);
      status = 'success';
    } catch (err) {
      if (requestId !== loadRequestRef.current) return;
      console.error('Error fetching patient:', err);
      applyPatient(null);
      status = 'error';
      if (err.status === 404) {
        removePatientFromCache(cached.id_pac);
        showErrorDialog(
          'Paciente no encontrado',
          'Este paciente ya no existe en la base de datos. Puede que se haya borrado.'
        );
      } else {
        showErrorDialog('No se pudo abrir el paciente', err.message, err.detail);
      }
    }

    setLoadingStatus(status);
    setTimeout(() => {
      if (requestId === loadRequestRef.current) setLoadingStatus('');
    }, 3000);
  };

  // Arriving from the calendar's "Abrir ficha" (router state openPatient):
  // open that patient, asking first if this file has unsaved edits. The
  // state is cleared right away so a refresh or Back doesn't reopen it.
  const location = useLocation();
  const navigate = useNavigate();
  useEffect(() => {
    const target = location.state?.openPatient;
    if (!target) return;
    navigate(location.pathname, { replace: true, state: null });
    if (patient?.id_pac === target.id_pac) return;
    confirmDiscardThen(() => loadPatient(target));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.state]);

  // Picking the patient who's already open (with nothing unsaved) just closes
  // the list instead of re-fetching them.
  const handleSelectPatient = (cached) => {
    setShowDropdown(false);
    if (patient?.id_pac === cached.id_pac && !isDirty) {
      setSearchTerm(patientFullName(patient));
      setSearchOpen(false);
      return;
    }
    confirmDiscardThen(() => loadPatient(cached));
  };

  // Standard list behavior, with no on-screen hints (the end user isn't a
  // keyboard-shortcut person): ↑/↓ move through the results, Enter opens
  // the highlighted one, Escape closes the list (and, with a patient open,
  // goes back to their card).
  const handleSearchKeyDown = (e) => {
    const count = filteredPatients.length;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!count) return;
      e.preventDefault();
      setShowDropdown(true);
      setActiveIndex((i) => (e.key === 'ArrowDown' ? (i + 1) % count : (i - 1 + count) % count));
    } else if (e.key === 'Enter' && count > 0) {
      handleSelectPatient(filteredPatients[Math.min(activeIndex, count - 1)]);
    } else if (e.key === 'Escape') {
      setShowDropdown(false);
      e.target.blur();
    }
  };

  // Leaving the search field closes its panel; with a patient open it also
  // turns back into their card. The delay lets a click inside the panel
  // land first.
  const handleSearchBlur = () => {
    setTimeout(() => {
      setShowDropdown(false);
      setSearchOpen(false);
    }, 150);
  };

  // "Cambiar paciente": swaps the patient card for the search field, empty
  // and focused (the focus effect above), with the "paciente nuevo" option
  // showing. The current patient stays loaded until another is picked.
  const handleCambiarPaciente = () => {
    setSearchTerm('');
    setSearchOpen(true);
    setShowDropdown(true);
  };

  // The ✕ inside the search field only clears the typed text.
  const handleClearSearch = () => {
    setSearchTerm('');
    searchInputRef.current?.focus();
  };

  // Closes the open patient's file and starts a blank new one ("Cerrar
  // ficha" on the card, "Paciente nuevo" in the search panel), asking first
  // if there are unsaved edits. Puts the cursor in Nombre.
  const startNewPatient = () => {
    setShowDropdown(false);
    setSearchOpen(false);
    confirmDiscardThen(() => {
      loadRequestRef.current += 1;
      setLoadingStatus('');
      applyPatient(null);
      setTimeout(() => infoContainerRef.current?.querySelector('[name="nombre"]')?.focus(), 0);
    });
  };

  // "No encontrado → Añadir": switches to new-patient mode with the searched
  // text split into nombre (first word) and apellidos (the rest), then puts
  // the cursor in the first name field that still needs filling.
  const handleAddFromSearch = () => {
    const words = searchTerm.trim().split(/\s+/);
    const prefill = { nombre: words[0] || '', apellidos: words.slice(1).join(' ') };
    setShowDropdown(false);

    confirmDiscardThen(() => {
      loadRequestRef.current += 1;
      setLoadingStatus('');
      setFichaSession({
        patient: null,
        form: { ...EMPTY_FICHA_FORM, ...prefill },
        searchTerm: '',
      });
      setFieldErrors({});
      setTimeout(() => {
        const field = prefill.apellidos ? 'fecha_nac' : 'apellidos';
        infoContainerRef.current?.querySelector(`[name="${field}"]`)?.focus();
      }, 0);
    });
  };

  const handleGuardar = () => {
    if (!isDirty) {
      showToast('info', 'No hay cambios para guardar');
      return;
    }

    const payload = Object.fromEntries(
      Object.entries(form).map(([field, value]) => [field, value.trim()])
    );

    const missing = { nombre: !payload.nombre, apellidos: !payload.apellidos };
    if (missing.nombre || missing.apellidos) {
      setFieldErrors(missing);
      showErrorDialog(
        'Faltan datos',
        'El nombre y los apellidos son obligatorios para guardar un paciente.'
      );
      return;
    }

    if (payload.email && !EMAIL_PATTERN.test(payload.email)) {
      setFieldErrors({ email: true });
      showErrorDialog(
        'Correo electrónico no válido',
        'Revisa el correo: debe tener la forma nombre@ejemplo.com. Si no lo sabes, puedes dejarlo vacío.'
      );
      return;
    }

    if (payload.fecha_nac && !/^\d{4}-\d{2}-\d{2}$/.test(payload.fecha_nac)) {
      setFieldErrors({ fecha_nac: true });
      showErrorDialog(
        'Fecha de nacimiento incompleta',
        'Escribe la fecha completa como día/mes/año (por ejemplo 01/12/1988), o elígela con el botón del calendario.'
      );
      return;
    }

    if (payload.fecha_nac && (payload.fecha_nac > todayLocalIso() || payload.fecha_nac < MIN_BIRTH_DATE)) {
      setFieldErrors({ fecha_nac: true });
      showErrorDialog(
        'Fecha de nacimiento no válida',
        payload.fecha_nac < MIN_BIRTH_DATE
          ? 'La fecha de nacimiento es demasiado antigua. Revísala antes de guardar.'
          : 'La fecha de nacimiento no puede estar en el futuro. Revísala antes de guardar.'
      );
      return;
    }

    const requestOptions = (method) => ({
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    if (!patient) {
      setDialog({
        variant: 'question',
        title: 'Paciente no registrado',
        message: (
          <>
            Este paciente no está registrado.
            <br />
            ¿Añadir a <strong>{patientFullName(payload)}</strong>?
          </>
        ),
        confirmLabel: 'Añadir paciente',
        cancelLabel: 'Cancelar',
        busyLabel: 'Guardando…',
        onConfirm: async () => {
          try {
            const created = await requestJson(`${API_URL}/add-patient`, requestOptions('POST'));
            addPatientToCache(toMinimalPatient(created));
            applyPatient(created);
            setDialog(null);
            setJustSaved(true);
            showToast('success', 'Paciente añadido');
          } catch (err) {
            showErrorDialog('No se pudo añadir el paciente', err.message, err.detail);
          }
        },
      });
      return;
    }

    const savedName = patientFullName(patient);
    setDialog({
      variant: 'question',
      title: 'Guardar cambios',
      message: (
        <>
          ¿Guardar cambios para <strong>{savedName}</strong>?
        </>
      ),
      confirmLabel: 'Guardar cambios',
      cancelLabel: 'Cancelar',
      busyLabel: 'Guardando…',
      onConfirm: async () => {
        try {
          const updated = await requestJson(`${API_URL}/patients/${patient.id_pac}`, requestOptions('PUT'));
          updatePatientInCache(toMinimalPatient(updated));
          applyPatient(updated);
          setDialog(null);
          setJustSaved(true);
          showToast('success', 'Cambios guardados');
        } catch (err) {
          if (err.status === 404) {
            // Deleted elsewhere: keep her edits on screen in new-patient
            // mode, so a second Guardar can add them back as a new patient.
            removePatientFromCache(patient.id_pac);
            setFichaSession((prev) => ({ ...prev, patient: null, searchTerm: '' }));
            showErrorDialog(
              'Este paciente ya no existe',
              'Puede que se haya borrado. Los datos siguen en pantalla: pulsa Guardar si quieres añadirlo como paciente nuevo.'
            );
          } else {
            showErrorDialog('No se pudieron guardar los cambios', err.message, err.detail);
          }
        }
      },
    });
  };

  const handleCancelar = () => {
    if (!isDirty) {
      showToast('info', 'No hay cambios para descartar');
      return;
    }
    setDialog({
      variant: 'warning',
      title: 'Descartar cambios',
      message: patient ? (
        <>
          Se perderán los cambios sin guardar de <strong>{patientFullName(patient)}</strong>.
        </>
      ) : (
        'Se borrarán los datos del paciente nuevo que todavía no has guardado.'
      ),
      confirmLabel: 'Descartar cambios',
      cancelLabel: 'Seguir editando',
      focusCancel: true,
      onConfirm: () => {
        setFichaSession((prev) => ({
          ...prev,
          form: prev.patient ? formFromPatient(prev.patient) : EMPTY_FICHA_FORM,
        }));
        setFieldErrors({});
        setDialog(null);
        showToast('info', 'Cambios descartados');
      },
    });
  };

  // With a patient open, the scissors stay down at the bottom of the cut
  // line while the confirmation is open. With none, only the "select a
  // patient first" notice opens.
  const handleEliminarClick = () => {
    if (deletePhase === 'breaking' || deletePhase === 'returning') return;
    if (patient) setDeletePhase('armed');
    handleEliminar();
  };

  // After a confirmed delete: the coupon is cut and dissolves (DELETE_BREAK_MS), then the
  // page clears to an empty file and the coupon fades back in.
  const playDeleteBreak = () => {
    setDeletePhase('breaking');
    setTimeout(() => {
      applyPatient(null);
      setDeletePhase('returning');
      showToast('success', 'Paciente eliminado');
      setTimeout(() => setDeletePhase(null), DELETE_RETURN_MS);
    }, DELETE_BREAK_MS);
  };

  const handleEliminar = () => {
    if (!patient) {
      setDialog({
        variant: 'info',
        title: 'Ningún paciente seleccionado',
        message: 'Busca y selecciona primero el paciente que quieres eliminar.',
        confirmLabel: 'Entendido',
        cancelLabel: null,
      });
      return;
    }

    const target = patient;
    setDialog({
      variant: 'danger',
      title: 'Eliminar paciente',
      message: (
        <>
          ¿Seguro que quieres eliminar a <strong>{patientFullName(target)}</strong>?
          <br />
          Se eliminará toda su información y no se podrá recuperar.
        </>
      ),
      confirmLabel: 'Sí, eliminar',
      cancelLabel: 'Cancelar',
      focusCancel: true,
      busyLabel: 'Eliminando…',
      onConfirm: async () => {
        try {
          await requestJson(`${API_URL}/patients/${target.id_pac}`, { method: 'DELETE' });
          removePatientFromCache(target.id_pac);
          setDialog(null);
          playDeleteBreak();
        } catch (err) {
          if (err.status === 404) {
            removePatientFromCache(target.id_pac);
            applyPatient(null);
            showErrorDialog('Este paciente ya no existía', 'Puede que ya se hubiera eliminado antes.');
          } else {
            showErrorDialog('No se pudo eliminar el paciente', err.message, err.detail);
          }
        }
      },
    });
  };

  // Guardar odontograma only updates the page's local copy (see the top
  // comment); Cancelar / ✕ ask first when there are changes to throw away.
  const handleOdontogramaSave = (next, changed) => {
    setOdontograma(next);
    setOdontogramaEditing(false);
    if (changed) showToast('success', 'Odontograma actualizado');
  };

  const handleOdontogramaCancel = (hasChanges) => {
    if (!hasChanges) {
      setOdontogramaEditing(false);
      return;
    }
    setDialog({
      variant: 'warning',
      title: 'Descartar cambios',
      message: 'Se perderán los cambios que hiciste en el odontograma.',
      confirmLabel: 'Descartar cambios',
      cancelLabel: 'Seguir editando',
      focusCancel: true,
      onConfirm: () => {
        setDialog(null);
        setOdontogramaEditing(false);
      },
    });
  };

  // Opens a WhatsApp chat with the celular as currently typed (saved or
  // not), in a new tab; wa.me then offers WhatsApp Desktop or WhatsApp Web.
  // A malformed number gets an explanation instead.
  const handleWhatsApp = () => {
    const { number, error } = whatsappNumberFrom(form.celular);
    if (error) {
      setDialog({
        variant: 'info',
        title: 'No se puede abrir WhatsApp',
        message: error,
        confirmLabel: 'Entendido',
        cancelLabel: null,
      });
      return;
    }
    window.open(whatsappLink(number), '_blank', 'noopener,noreferrer');
  };

  const isLoadingPatient = loadingStatus === 'loading';
  const showNoMatches =
    showDropdown && searchTerm.trim().length >= 1 && filteredPatients.length === 0;

  // Profile avatar: initials follow what's typed; the color is the one
  // chosen for the patient (click the avatar to change it), or the one
  // picked from their id (the first palette color while adding a new one).
  const profileAvatar = avatarFor({ ...form, id_pac: patient?.id_pac, color: patient?.color });

  // Guardar's status tab.
  let saveStatus = 'clean';
  let saveTab = patient ? 'Al día' : 'Paciente nuevo';
  if (isDirty) {
    saveStatus = 'dirty';
    saveTab = changedFields.length === 1 ? '1 cambio' : `${changedFields.length} cambios`;
  } else if (justSaved) {
    saveStatus = 'saved';
    saveTab = 'Guardado';
  }

  const rowClass = (field) => `ficha-row${fieldErrors[field] ? ' is-invalid' : ''}`;

  // One label/value line of the profile: icon, label, and a borderless input
  // that shows its box on hover/focus.
  const profileRow = (field, label, Icon, placeholder, inputMode) => (
    <div className={rowClass(field)}>
      <Icon className="ficha-row-icon" aria-hidden="true" />
      <label htmlFor={`ficha-${field}`}>{label}</label>
      <input
        id={`ficha-${field}`}
        type="text"
        inputMode={inputMode}
        name={field}
        placeholder={placeholder}
        maxLength={MAX_LENGTH[field]}
        value={form[field] ?? ''}
        onChange={handleFichaFieldChange}
        onBlur={resetScrollOnBlur}
      />
    </div>
  );

  return (
    <div className={`ClinicalHistory${odontogramaEditing ? ' is-odontograma-focus' : ''}`}>
      <section className="search-bar-container">
        {/* Mode badge: fixed short wording (the loaded patient's name is
            already in the search bar beside it, so it never has to fit a long
            name here). Blue = new patient, green = editing; a separate amber
            "Sin guardar" chip sits beside it while there are unsaved edits. */}
        <div
          className={`ficha-status ${patient ? 'ficha-status--editing' : 'ficha-status--new'}`}
          title={patient ? `Editando a ${patientFullName(patient)}` : 'Los datos se guardarán como un paciente nuevo'}
        >
          {/* Keyed by mode so the tag re-mounts on a mode change, replaying
              its one-time shine sweep. */}
          <span className="ficha-status-tag">
            <span className="ficha-status-mode" key={patient ? 'editing' : 'new'}>
              <span className="ficha-status-stitch" aria-hidden="true" />
              <span className="ficha-status-icon">{patient ? <FaUserEdit /> : <FaUserPlus />}</span>
              <span className="ficha-status-label">{patient ? 'Editando' : 'Añadiendo'}</span>
            </span>
          </span>
          {isDirty && (
            <span className="ficha-unsaved-chip" role="status" title="Cambios sin guardar">
              <span className="ficha-unsaved-dot" />
              <span className="ficha-unsaved-text">Sin guardar</span>
            </span>
          )}
        </div>

        {/* Search shaped like a magnifying glass: a round glass lens (with a
            short handle) overlapping the left end of the bar. With a patient
            open, the lens shows their initials and the bar becomes their
            card; "Cambiar paciente" turns it back into the search field. */}
        <div
          className={`ficha-search${showDropdown ? ' ficha-search--open' : ''}${
            showPatientCard ? ' ficha-search--card' : ''
          }`}
          style={patient ? { '--patient-color': avatarFor(patient).color } : undefined}
        >
          <div className="ficha-search-field">
            <span
              className="ficha-lens"
              aria-hidden="true"
              onClick={showPatientCard ? handleCambiarPaciente : () => searchInputRef.current?.focus()}
            >
              <span className="ficha-lens-handle" />
              <span className="ficha-lens-glass">
                <LuSearch className="ficha-lens-icon" />
                {patient && <span className="ficha-lens-avatar">{avatarFor(patient).initials}</span>}
              </span>
            </span>

            <div className="ficha-search-body">
              {showPatientCard ? (
                <div className="ficha-search-card">
                  <span className="ficha-search-card-who">
                    <strong>{patientFullName(patient)}</strong>
                    <small>
                      {patient.celular && (
                        <span>
                          <LuPhone aria-hidden="true" />
                          {patient.celular}
                        </span>
                      )}
                      {patient.email ? (
                        <span>
                          <LuMail aria-hidden="true" />
                          {patient.email}
                        </span>
                      ) : (
                        patient.telefono && (
                          <span>
                            <TbDeviceLandlinePhone aria-hidden="true" />
                            {patient.telefono}
                          </span>
                        )
                      )}
                      {!patient.celular && !patient.telefono && !patient.email && <span>Sin contacto</span>}
                    </small>
                  </span>
                  {isLoadingPatient && (
                    <LuLoaderCircle className="ficha-search-status ficha-search-status--loading" title="Cargando…" />
                  )}
                  <button type="button" className="ficha-search-change" onClick={handleCambiarPaciente}>
                    <LuArrowLeftRight aria-hidden="true" />
                    Cambiar paciente
                  </button>
                  <button
                    type="button"
                    className="ficha-search-close"
                    onClick={startNewPatient}
                    title="Cerrar ficha"
                    aria-label="Cerrar ficha"
                  >
                    <LuX />
                  </button>
                </div>
              ) : (
                <>
                  <input
                    ref={searchInputRef}
                    type="text"
                    className="ficha-search-input"
                    placeholder={patient ? 'Buscar otro paciente por nombre o teléfono…' : '¿A quién atendemos hoy?'}
                    aria-label="Buscar paciente"
                    value={searchTerm}
                    onChange={handleSearchChange}
                    onKeyDown={handleSearchKeyDown}
                    maxLength={100}
                    onFocus={() => (searchTerm.trim().length >= 1 || patient) && setShowDropdown(true)}
                    onBlur={handleSearchBlur}
                  />
                  <span className="ficha-search-trailing">
                    {loadingStatus === 'loading' && (
                      <LuLoaderCircle className="ficha-search-status ficha-search-status--loading" title="Cargando…" />
                    )}
                    {loadingStatus === 'error' && (
                      <LuTriangleAlert className="ficha-search-status ficha-search-status--error" />
                    )}
                    {searchTerm && (
                      <button
                        type="button"
                        className="ficha-search-clear"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={handleClearSearch}
                        title="Borrar la búsqueda"
                        aria-label="Borrar la búsqueda"
                      >
                        <LuX />
                      </button>
                    )}
                  </span>
                </>
              )}
            </div>
          </div>

          {/* With a patient open and nothing typed yet (after "Cambiar
              paciente"): a hint plus the way to start a blank file. */}
          {showDropdown && !searchTerm.trim() && patient && (
            <div className="ficha-search-panel ficha-search-idle" onMouseDown={(e) => e.preventDefault()}>
              <p className="ficha-search-idle-hint">
                <LuSearch aria-hidden="true" />
                Escribe el nombre o el teléfono del paciente que buscas.
              </p>
              <button type="button" className="ficha-search-new" onClick={startNewPatient}>
                <span className="ficha-search-new-icon">
                  <LuUserRoundPlus aria-hidden="true" />
                </span>
                <span className="ficha-search-new-text">
                  <strong>Paciente nuevo</strong>
                  <small>Cerrar la ficha de {patientFullName(patient)} y empezar una en blanco</small>
                </span>
              </button>
            </div>
          )}

          {/* Panels below the field. preventDefault on mousedown keeps the
              input focused, so the panel doesn't vanish before a click lands.
              With no matches, what shows depends on whether the patient list
              actually loaded: "Añadir" is only offered when it did, so a
              failed load can't lead to re-adding existing patients. */}
          {showDropdown && filteredPatients.length > 0 && (
            <div className="ficha-search-panel" onMouseDown={(e) => e.preventDefault()}>
              <div className="ficha-search-panel-header">
                {filteredPatients.length} {filteredPatients.length === 1 ? 'paciente' : 'pacientes'}
              </div>
              <ul className="ficha-search-results" ref={resultsListRef} role="listbox">
                {filteredPatients.map((p, i) => {
                  const avatar = avatarFor(p);
                  const isOpen = patient?.id_pac === p.id_pac;
                  return (
                    <li
                      key={p.id_pac}
                      role="option"
                      aria-selected={i === activeIndex}
                      className={`ficha-search-result${i === activeIndex ? ' is-active' : ''}`}
                      onMouseEnter={() => setActiveIndex(i)}
                      onClick={() => handleSelectPatient(p)}
                    >
                      <span className="ficha-search-avatar" style={{ backgroundColor: avatar.color }}>
                        {avatar.initials}
                      </span>
                      <span className="ficha-search-result-main">
                        <span className="ficha-search-result-name">
                          <Highlight text={patientFullName(p)} tokens={searchTokens} />
                        </span>
                        <span className="ficha-search-result-meta">
                          {p.celular && (
                            <span>
                              <LuPhone aria-hidden="true" />
                              <Highlight text={p.celular} tokens={searchTokens} />
                            </span>
                          )}
                          {p.telefono && (
                            <span>
                              <TbDeviceLandlinePhone aria-hidden="true" />
                              <Highlight text={p.telefono} tokens={searchTokens} />
                            </span>
                          )}
                          {!p.celular && !p.telefono && <span>Sin teléfono</span>}
                        </span>
                      </span>
                      {isOpen ? (
                        <span className="ficha-search-open-badge">Abierto</span>
                      ) : (
                        <LuChevronRight className="ficha-search-enter" aria-hidden="true" />
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {showNoMatches && patientCacheStatus === 'ready' && (
            <div className="ficha-search-panel ficha-search-empty" onMouseDown={(e) => e.preventDefault()}>
              <span className="ficha-search-empty-icon">
                <LuSearchX />
              </span>
              <p className="ficha-search-empty-title">Sin resultados para “{searchTerm.trim()}”</p>
              <p className="ficha-search-empty-text">
                Revisa cómo está escrito o, si es su primera visita, añádelo como paciente nuevo.
              </p>
              <button type="button" className="ficha-search-add-btn" onClick={handleAddFromSearch}>
                <LuUserRoundPlus aria-hidden="true" />
                <span>Añadir “{searchTerm.trim()}”</span>
              </button>
            </div>
          )}

          {showNoMatches && patientCacheStatus === 'loading' && (
            <div className="ficha-search-panel ficha-search-empty" onMouseDown={(e) => e.preventDefault()}>
              <span className="ficha-search-empty-icon">
                <LuLoaderCircle className="ficha-search-spin" />
              </span>
              <p className="ficha-search-empty-title">Cargando pacientes…</p>
            </div>
          )}

          {showNoMatches && patientCacheStatus === 'error' && (
            <div
              className="ficha-search-panel ficha-search-empty ficha-search-empty--error"
              onMouseDown={(e) => e.preventDefault()}
            >
              <span className="ficha-search-empty-icon">
                <LuTriangleAlert />
              </span>
              <p className="ficha-search-empty-title">No se pudo cargar la lista de pacientes</p>
              <p className="ficha-search-empty-text">Revisa la conexión a internet e inténtalo de nuevo.</p>
              <button type="button" className="ficha-search-retry-btn" onClick={reloadPatientCache}>
                <LuRefreshCw aria-hidden="true" />
                <span>Reintentar</span>
              </button>
            </div>
          )}
        </div>

        {/* A cut-out coupon: trash stub and label separated by a zig-zag cut
            line, with scissors that run down the line on hover and snip
            through on click before the confirmation opens. */}
        <button
          type="button"
          className={`ficha-delete${patient && deletePhase !== 'returning' ? '' : ' is-idle'}${
            deletePhase ? ` is-${deletePhase}` : ''
          }`}
          onClick={handleEliminarClick}
          disabled={isLoadingPatient || deletePhase === 'breaking'}
          title={patient ? `Eliminar a ${patientFullName(patient)}` : 'Selecciona un paciente para eliminarlo'}
        >
          <span className="ficha-delete-scissors" aria-hidden="true">
            <LuScissors />
          </span>
          <span className="ficha-delete-stub" aria-hidden="true">
            <LuTrash2 />
          </span>
          <span className="ficha-delete-body">Eliminar paciente</span>
          {deletePhase === 'breaking' && (
            <span className="ficha-delete-shards" aria-hidden="true">
              {DELETE_SHARDS.map((shard, i) => (
                <span
                  key={i}
                  className="ficha-delete-shard"
                  style={{
                    clipPath: `polygon(${shard.clip})`,
                    transformOrigin: shard.origin,
                    '--dx': `${shard.dx}px`,
                    '--dy': `${shard.dy}px`,
                    '--rot': `${shard.rot}deg`,
                    '--delay': `${shard.delay}ms`,
                  }}
                >
                  <span className="ficha-delete-stub">
                    <LuTrash2 />
                  </span>
                  <span className="ficha-delete-body">Eliminar paciente</span>
                </span>
              ))}
            </span>
          )}
        </button>
      </section>

      <div className="ficha-main">
        {/* Patient profile: name in the header, then one line per detail.
            The values look like text and become a field on hover/click. */}
        <aside className="ficha-profile" ref={infoContainerRef}>
          <div className="ficha-profile-head" style={{ '--patient-color': profileAvatar.color }}>
            <AvatarColorButton
              patient={patient}
              avatar={profileAvatar}
              showInitials={Boolean(form.nombre.trim() || form.apellidos.trim())}
              onSaved={(updated) => {
                // Only the color changes: the form (and any unsaved edits) stays.
                setFichaSession((prev) => ({ ...prev, patient: { ...prev.patient, color: updated.color } }));
                updatePatientInCache(toMinimalPatient(updated));
              }}
              onError={(err) => showErrorDialog('No se pudo cambiar el color', err.message, err.detail)}
            />
            <div className="ficha-profile-name">
              <input
                type="text"
                name="nombre"
                aria-label="Nombre"
                placeholder="Nombre"
                className={fieldErrors.nombre ? 'is-invalid' : undefined}
                maxLength={MAX_LENGTH.nombre}
                value={form.nombre}
                onChange={handleFichaFieldChange}
                onBlur={resetScrollOnBlur}
              />
              <input
                type="text"
                name="apellidos"
                aria-label="Apellidos"
                placeholder="Apellidos"
                className={fieldErrors.apellidos ? 'is-invalid' : undefined}
                maxLength={MAX_LENGTH.apellidos}
                value={form.apellidos}
                onChange={handleFichaFieldChange}
                onBlur={resetScrollOnBlur}
              />
            </div>
          </div>

          <div className="ficha-profile-body">
            <div className="ficha-rows">
              <div className={rowClass('fecha_nac')}>
                <LuCake className="ficha-row-icon" aria-hidden="true" />
                <label htmlFor="ficha-fecha_nac">Nacimiento</label>
                <BirthDateField
                  id="ficha-fecha_nac"
                  name="fecha_nac"
                  value={form.fecha_nac}
                  onChange={handleFichaFieldChange}
                  invalid={fieldErrors.fecha_nac}
                />
              </div>
              {profileRow('profesion', 'Profesión', LuBriefcase, 'Añadir profesión')}
              <div className={rowClass('celular')}>
                <LuPhone className="ficha-row-icon" aria-hidden="true" />
                <label htmlFor="ficha-celular">Celular</label>
                <span className="ficha-row-with-action">
                  <input
                    id="ficha-celular"
                    type="text"
                    inputMode="tel"
                    name="celular"
                    placeholder="Añadir celular"
                    maxLength={MAX_LENGTH.celular}
                    value={form.celular}
                    onChange={handleFichaFieldChange}
                    onBlur={resetScrollOnBlur}
                  />
                  <button
                    type="button"
                    className="ficha-whatsapp"
                    onClick={handleWhatsApp}
                    disabled={!form.celular.trim()}
                    title={form.celular.trim() ? 'Escribir por WhatsApp' : 'Añade un celular para escribir por WhatsApp'}
                    aria-label="Escribir por WhatsApp"
                  >
                    <FaWhatsapp />
                  </button>
                </span>
              </div>
              {profileRow('telefono', 'Teléfono', TbDeviceLandlinePhone, 'Añadir teléfono')}
              {profileRow('email', 'Correo', LuMail, 'Añadir correo', 'email')}
              {profileRow('domicilio', 'Domicilio', LuMapPin, 'Añadir domicilio')}
              {profileRow('zona', 'Zona', LuMap, 'Añadir zona')}
            </div>

            {/* Read-only figures (calculated from Citas, never edited here). */}
            <div className="ficha-tiles">
              <div className="ficha-tile">
                <span>Visitas</span>
                <b>{patient?.visitas ?? '—'}</b>
              </div>
              <div className="ficha-tile">
                <span>Cobros</span>
                <b>{patient ? formatCurrency(patient.cobros_totales) : '—'}</b>
              </div>
              <div className={`ficha-tile${patient && Number(patient.saldo) < 0 ? ' is-negative' : ''}`}>
                <span>Saldo</span>
                <b className={patient ? getSaldoColorClass(Number(patient.saldo)) : undefined}>
                  {patient ? formatCurrency(Number(patient.saldo)) : '—'}
                </b>
              </div>
            </div>

            <div className="ficha-notes">
              <label htmlFor="ficha-notas_pac">Notas del paciente</label>
              <textarea
                id="ficha-notas_pac"
                ref={notasPacRef}
                name="notas_pac"
                placeholder="Preferencias, avisos, cualquier cosa a recordar…"
                maxLength={MAX_LENGTH.notas_pac}
                value={form.notas_pac}
                onChange={handleFichaFieldChange}
                onBlur={(e) => { e.target.scrollTop = 0; }}
              />
            </div>
          </div>

          <div className="ficha-profile-foot">
            <FichaActions
              status={saveStatus}
              tabText={saveTab}
              tabCheck={saveStatus === 'saved' || Boolean(patient)}
              changedLabels={changedFields.map((field) => FICHA_FIELD_LABELS[field])}
              saveLabel={patient ? 'Guardar cambios' : 'Añadir paciente'}
              onCancel={handleCancelar}
              onSave={handleGuardar}
              disabled={isLoadingPatient}
            />
          </div>
        </aside>

        <Odontograma
          value={odontograma}
          editing={odontogramaEditing}
          patientLabel={
            patient
              ? `${patientFullName(patient)}${edad !== '' ? ` · ${edad} años` : ''}`
              : 'Paciente nuevo'
          }
          onEdit={() => setOdontogramaEditing(true)}
          onSave={handleOdontogramaSave}
          onCancel={handleOdontogramaCancel}
        />
      </div>

      {toast && (
        <div key={toast.id} className={`ficha-toast ficha-toast--${toast.type}`} role="status">
          {toast.type === 'success' ? <LuCircleCheck aria-hidden="true" /> : null}
          {toast.text}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(dialog)}
        variant={dialog?.variant}
        title={dialog?.title}
        message={dialog?.message}
        detail={dialog?.detail}
        confirmLabel={dialog?.confirmLabel}
        cancelLabel={dialog?.cancelLabel}
        busyLabel={dialog?.busyLabel}
        focusCancel={dialog?.focusCancel}
        busy={dialogBusy}
        onConfirm={runDialogConfirm}
        onCancel={closeDialog}
      />
    </div>
  );
}

export default ClinicalHistory;
