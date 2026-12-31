// Turns a patient's celular, as typed, into the number a WhatsApp chat link
// (https://wa.me/<number>) needs: country code + number, digits only.
// Validation uses libphonenumber-js (Google's per-country numbering rules,
// "max" metadata so mobiles can be told from landlines). Numbers without a
// "+" / "00" prefix are read as Bolivian. This only checks that the number
// is a real, complete mobile number; whether the person actually has
// WhatsApp can't be known here — WhatsApp itself says so when the chat opens.
import { parsePhoneNumberFromString } from 'libphonenumber-js/max';

export const DEFAULT_COUNTRY = 'BO';
const DEFAULT_CALLING_CODE = '591';

function countryName(code) {
  try {
    return new Intl.DisplayNames(['es'], { type: 'region' }).of(code);
  } catch {
    return code;
  }
}

// Returns { number } ready for wa.me, or { error } with a Spanish message
// for the dentist explaining what's wrong.
export function whatsappNumberFrom(raw) {
  const text = (raw || '').trim();
  if (!text) return { error: 'Este paciente no tiene celular.' };
  if (/[a-zA-Z]/.test(text)) {
    return { error: 'El celular tiene letras. Escribe solo el número, por ejemplo 712 34 567.' };
  }

  const digits = text.replace(/\D/g, '');
  let normalized = text;
  if (text.startsWith('00')) normalized = `+${digits.slice(2)}`;
  // "591 7…" typed without the "+" still means a Bolivian number with its code.
  else if (!text.startsWith('+') && digits.length === 11 && digits.startsWith(DEFAULT_CALLING_CODE)) {
    normalized = `+${digits}`;
  }
  const international = normalized.startsWith('+');

  const phone = parsePhoneNumberFromString(normalized, DEFAULT_COUNTRY);

  if (!phone || !phone.isValid()) {
    if (!international) {
      if (digits.length === 7 && /^[67]/.test(digits)) {
        return { error: 'Al celular le falta un dígito: en Bolivia los celulares tienen 8 dígitos.' };
      }
      return {
        error:
          'Este número no parece un celular válido para WhatsApp. En Bolivia, los celulares tienen 8 dígitos y empiezan con 6 o 7. Si es de otro país, escríbelo con su código, por ejemplo +54…',
      };
    }
    const where = phone?.country ? ` de ${countryName(phone.country)}` : '';
    return {
      error: `“${text}” no es un número${where} válido. Revisa que esté completo y que el código de país sea correcto.`,
    };
  }

  if (phone.getType() === 'FIXED_LINE') {
    return { error: 'Este número es de un teléfono fijo, no de un celular, así que no puede tener WhatsApp.' };
  }

  // E.164 without the leading "+", e.g. 59171234567.
  return { number: phone.number.slice(1) };
}

export function whatsappLink(number) {
  return `https://wa.me/${number}`;
}
