import { Navigate, Outlet } from 'react-router-dom';

function ProtectedRoute() {
  const token = sessionStorage.getItem('execon_token');

  /*
    Si NO hay token:
    - no renderiza las páginas privadas
    - envía al usuario a /login
    - no guarda la página que intentaba visitar: tras el login va a su vista general
  */
  if (!token) {
    return (
      <Navigate
        to="/login"
        replace
      />
    );
  }

  /*
    Si SÍ hay token:
    Outlet renderiza la ruta hija solicitada.
    Ejemplo:
    /dashboard -> <DashboardPage />
    /planeacion -> <PlanningPage />
  */
  return <Outlet />;
}

export default ProtectedRoute;