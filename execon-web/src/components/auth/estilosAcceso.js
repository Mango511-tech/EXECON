// Estilos compartidos por el login y el pop-up de sesión expirada
export const AZUL = '#004E72';
export const AZUL_OSCURO = '#00324B';
export const VERDE = '#8ADB65';
export const GRIS = '#4A6472';
export const ERROR = '#B3261E';

// Render apaga el servidor tras un rato sin uso; pasado este tiempo se avisa de la espera
export const MS_AVISO_ESPERA = 4000;

export const estiloCampo = {
  '& .MuiInputBase-root': { bgcolor: '#FFFFFF', color: AZUL_OSCURO, borderRadius: '6px', height: 48, fontSize: '0.94rem' },
  '& .MuiInputBase-input::placeholder': { color: '#5B7482', opacity: 1 },
  '& input:-webkit-autofill': { WebkitBoxShadow: '0 0 0 100px #FFFFFF inset', WebkitTextFillColor: AZUL_OSCURO },
  '& fieldset': { borderColor: '#9DB6C2 !important', borderWidth: '1.5px !important' },
  '& .MuiInputBase-root:hover:not(.Mui-error) fieldset': { borderColor: `${AZUL} !important` },
  '& .Mui-focused:not(.Mui-error)': { boxShadow: `0 0 0 3px ${VERDE}66` },
  '& .Mui-focused:not(.Mui-error) fieldset': { borderColor: `${AZUL} !important` },
  '& .Mui-error fieldset': { borderColor: `${ERROR} !important` },
  '& .MuiFormHelperText-root': { mx: 0, mt: 1, fontSize: '0.85rem', color: GRIS },
  '& .MuiFormHelperText-root.Mui-error': { color: ERROR },
};
