// Shared HTTP helper for the backend routes (backend/routes/dataRoutes.js).
// Every page that talks to the backend uses requestJson so errors look the
// same everywhere: a Spanish message she can read, plus a short technical
// detail for server/connection failures.
import { supabase } from './supabaseClient';

export const API_URL = process.env.NODE_ENV === 'production' ? '/api' : 'http://localhost:5000/api';

const REQUEST_TIMEOUT_MS = 20000;

// fetch wrapper: returns the parsed JSON body, or
// throws an Error with `message` (Spanish, fit to show her — the backend's
// own message when there is one), `status` (HTTP status, if any) and, for
// server/connection failures only, `detail`: a short technical line (method,
// path, status, database error code) she can pass on when reporting it.
// Requests that hang are aborted after REQUEST_TIMEOUT_MS.
export async function requestJson(url, options = {}) {
  const method = options.method || 'GET';
  const path = new URL(url, window.location.origin).pathname;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  // the backend uses the login token to pick the consultorio
  const { data } = await supabase.auth.getSession();
  const headers = { ...options.headers, Authorization: `Bearer ${data.session?.access_token}` };

  let response;
  try {
    response = await fetch(url, { ...options, headers, signal: controller.signal });
  } catch (err) {
    const timedOut = err.name === 'AbortError';
    const error = new Error(
      timedOut
        ? 'El servidor tardó demasiado en responder. Espera un momento e inténtalo de nuevo.'
        : 'No se pudo conectar con el servidor. Revisa la conexión a internet e inténtalo de nuevo.'
    );
    error.detail = `${method} ${path} · ${timedOut ? 'TIMEOUT' : 'SIN CONEXIÓN'}`;
    throw error;
  } finally {
    clearTimeout(timer);
  }

  let body = null;
  try {
    body = await response.json();
  } catch {
    // Some error responses have no JSON body; the generic message covers them.
  }

  // expired or removed login: drop it so RequireAuth sends us to the start page
  if (response.status === 401) supabase.auth.signOut({ scope: 'local' });

  if (!response.ok) {
    const error = new Error(body?.message || 'Ocurrió un error inesperado. Inténtalo de nuevo.');
    error.status = response.status;
    if (response.status >= 500) {
      error.detail = `${method} ${path} · HTTP ${response.status}${body?.code ? ` · ${body.code}` : ''}`;
    }
    throw error;
  }
  return body;
}
