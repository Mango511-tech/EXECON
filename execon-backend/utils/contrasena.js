// Reglas de contraseña: mínimo 8 caracteres, con mayúscula, minúscula y número.
// bcrypt solo usa los primeros 72 bytes, por eso se limita el largo.
function errorContrasena(contrasena) {
  const texto = String(contrasena || '');
  if (texto.length < 8) return 'La contraseña debe tener al menos 8 caracteres.';
  if (Buffer.byteLength(texto, 'utf8') > 72) return 'La contraseña es demasiado larga. Usa como máximo 72 bytes.';
  if (!/[A-ZÁÉÍÓÚÑ]/.test(texto)) return 'La contraseña debe incluir al menos una letra mayúscula.';
  if (!/[a-záéíóúñ]/.test(texto)) return 'La contraseña debe incluir al menos una letra minúscula.';
  if (!/[0-9]/.test(texto)) return 'La contraseña debe incluir al menos un número.';
  return null;
}

module.exports = { errorContrasena };
