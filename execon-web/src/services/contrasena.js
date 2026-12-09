// Mismas reglas que valida el servidor (execon-backend/utils/contrasena.js).
export const REGLAS_CONTRASENA = {
  es: 'Mínimo 8 caracteres, con mayúscula, minúscula y número.',
  en: 'At least 8 characters, with uppercase, lowercase and a number.',
};

export function errorContrasena(texto, tx = (es) => es) {
  const t = String(texto || '');
  if (t.length < 8) return tx('La contraseña debe tener al menos 8 caracteres.', 'Password must be at least 8 characters.');
  if (new TextEncoder().encode(t).length > 72) return tx('La contraseña es demasiado larga (máximo 72 bytes).', 'Password is too long (72 bytes max).');
  if (!/[A-ZÁÉÍÓÚÑ]/.test(t)) return tx('La contraseña debe incluir al menos una letra mayúscula.', 'Password must include an uppercase letter.');
  if (!/[a-záéíóúñ]/.test(t)) return tx('La contraseña debe incluir al menos una letra minúscula.', 'Password must include a lowercase letter.');
  if (!/[0-9]/.test(t)) return tx('La contraseña debe incluir al menos un número.', 'Password must include a number.');
  return null;
}
