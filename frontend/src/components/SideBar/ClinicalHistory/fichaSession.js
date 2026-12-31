// Shape and helpers for the Ficha Clinica "session": which patient is loaded
// (null = new-patient mode), the in-progress form (possibly unsaved), and the
// search bar text. The session itself lives in SideBar's state so it survives
// switching pages; SideBar also uses isFichaDirty to warn before a browser
// refresh or tab close would drop unsaved edits.

export const FICHA_FIELDS = [
  'nombre',
  'apellidos',
  'fecha_nac',
  'celular',
  'telefono',
  'email',
  'domicilio',
  'zona',
  'profesion',
  'notas_pac',
];

export const EMPTY_FICHA_FORM = Object.fromEntries(FICHA_FIELDS.map((field) => [field, '']));

export const EMPTY_FICHA_SESSION = {
  patient: null,
  form: EMPTY_FICHA_FORM,
  searchTerm: '',
};

// Inputs need strings, while the database returns NULL for blank columns.
export function formFromPatient(patient) {
  return Object.fromEntries(FICHA_FIELDS.map((field) => [field, patient?.[field] ?? '']));
}

// How each field is named to the user (e.g. in Guardar's "what changed" tip).
export const FICHA_FIELD_LABELS = {
  nombre: 'Nombre',
  apellidos: 'Apellidos',
  fecha_nac: 'Fecha de nacimiento',
  celular: 'Celular',
  telefono: 'Teléfono',
  email: 'Correo',
  domicilio: 'Domicilio',
  zona: 'Zona',
  profesion: 'Profesión',
  notas_pac: 'Notas',
};

// The fields whose value differs from the loaded patient (or from a blank
// form in new-patient mode). Compares trimmed values, since saving trims
// them anyway: a stray space, or typing and then deleting text, doesn't
// count as a change.
export function changedFichaFields(session) {
  const baseline = session.patient ? formFromPatient(session.patient) : EMPTY_FICHA_FORM;
  return FICHA_FIELDS.filter((field) => (session.form[field] ?? '').trim() !== baseline[field].trim());
}

export function isFichaDirty(session) {
  return changedFichaFields(session).length > 0;
}

export function patientFullName(patient) {
  return [patient?.nombre, patient?.apellidos].filter(Boolean).join(' ');
}

// Just the fields SideBar's search cache keeps per patient.
export function toMinimalPatient(patient) {
  return {
    id_pac: patient.id_pac,
    nombre: patient.nombre,
    apellidos: patient.apellidos,
    celular: patient.celular,
    telefono: patient.telefono,
    email: patient.email,
    color: patient.color,
  };
}
