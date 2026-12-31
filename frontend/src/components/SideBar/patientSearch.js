// Patient search and avatar helpers shared by the Ficha Clinica search bar
// and the calendar's patient picker: accent/case-insensitive matching on
// name and phones, and a stable initials + color avatar per patient.

// Lowercases and strips accents one UTF-16 unit at a time, so the result is
// exactly as long as the input and its positions line up with the original
// text (which highlightParts relies on). "García" -> "garcia".
export function foldText(text) {
  return (text || '')
    .split('')
    .map((ch) => {
      const folded = ch.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
      return folded.length === 1 ? folded : ch;
    })
    .join('');
}

export function toSearchTokens(query) {
  return foldText(query.trim()).split(/\s+/).filter(Boolean);
}

// A patient matches when every typed word appears somewhere in their full
// name or phone numbers — so "elena garcia", "garcía elena" and "600 001"
// all work, not just a substring of one single field.
export function patientMatches(patient, tokens) {
  const haystack = foldText(
    [patient.nombre, patient.apellidos, patient.celular, patient.telefono].filter(Boolean).join(' ')
  );
  return tokens.every((token) => haystack.includes(token));
}

// Initials plus a color: the one chosen for the patient (pacientes.color,
// set by clicking the avatar on the Ficha) or, when none is chosen, one
// picked from their id, so each patient keeps the same color everywhere.
export const AVATAR_COLORS = ['#3aa585', '#2a70bf', '#8e5bd0', '#d9822b', '#c2477a', '#2b9bb3', '#6a8f2c'];

// Colors offered when choosing a patient's color.
export const AVATAR_PALETTE = [
  '#3aa585', '#2a70bf', '#8e5bd0', '#d9822b', '#c2477a', '#2b9bb3',
  '#6a8f2c', '#d9534f', '#b8860b', '#5b6ee1', '#a0522d', '#6b7f78',
];

export function autoAvatarColor(idPac) {
  let hash = 0;
  for (const ch of idPac || '') hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return AVATAR_COLORS[hash % AVATAR_COLORS.length];
}

export function avatarFor(patient) {
  const initials =
    ((patient.nombre || '').trim()[0] || '') + ((patient.apellidos || '').trim()[0] || '');
  const chosen = /^#[0-9a-fA-F]{6}$/.test(patient.color || '') ? patient.color : null;
  return { initials: initials.toUpperCase() || '?', color: chosen || autoAvatarColor(patient.id_pac) };
}
