import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

// Atiende una sola vez lo que otra vista mandó en navigate(ruta, { state }) y limpia el
// estado, para que al refrescar la página no se repita. `atender` debe ser estable (useCallback).
export default function useEncargo(atender) {
  const { state, pathname, search } = useLocation();
  const navigate = useNavigate();
  useEffect(() => {
    if (!state) return;
    atender(state);
    navigate({ pathname, search }, { replace: true, state: null });
  }, [state, pathname, search, atender, navigate]);
}
