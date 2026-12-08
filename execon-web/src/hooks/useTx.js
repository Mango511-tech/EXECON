import { useCallback } from 'react';

import { usePreferences } from '../context/PreferencesContext';

// Texto según el idioma elegido: tx('Guardar', 'Save')
export default function useTx() {
  const { preferences } = usePreferences();
  const en = preferences?.idioma === 'en-US';
  return useCallback((es, ingles) => (en ? ingles : es), [en]);
}
