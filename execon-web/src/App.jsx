import {
  Navigate,
  Route,
  Routes,
} from 'react-router-dom';

import CentroOperacionesPage from './pages/supervisor/CentroOperacionesPage';
import TurnosPage from './pages/supervisor/TurnosPage';
import ClientesPage from './pages/supervisor/ClientesPage';
import LoginPage from './pages/LoginPage';
import OnsiteDistributionPage from './pages/OnsiteDistributionPage';
import PlanningPage from './pages/PlanningPage';
import SettingsPage from './pages/SettingsPage';
import UserManagementPage from './pages/UserManagementPage';
import WorkHoursPage from './pages/WorkHoursPage';

import DistributorOverviewPage from './pages/distribuidor/DistributorOverviewPage';

import SesionModal from './components/auth/SesionModal';
import IsmMesaDashboardPage from './pages/ism/IsmMesaDashboardPage';
import IsmMisTareasPage from './pages/ism/IsmMisTareasPage';

// Configuración de roles autorizados
const ROLES_SUPERVISOR = ['supervisor', 'admin'];
const ROLES_DISTRIBUIDOR = ['distribuidor', 'distribuidoronsite', 'distribuidor_onsite'];
// Mesa e ICM (ingeniero de campo) comparten las pantallas de /ism; cada una se adapta al perfil.
const ROLES_ISM = ['ism/mesa', 'ism_mesa', 'ingeniero', 'ism', 'icm'];

function obtenerSesion() {
  const token = sessionStorage.getItem('execon_token');

  try {
    const usuario = JSON.parse(
      sessionStorage.getItem('execon_usuario') || 'null',
    );

    return {
      token,
      usuario,
      rol: String(usuario?.rol || '').trim().toLowerCase(),
    };
  } catch {
    return {
      token,
      usuario: null,
      rol: '',
    };
  }
}

function obtenerRutaInicial(rol) {
  if (ROLES_ISM.includes(rol)) {
    return '/ism';
  }

  if (ROLES_DISTRIBUIDOR.includes(rol)) {
    return '/distribuidor';
  }

  if (ROLES_SUPERVISOR.includes(rol)) {
    return '/dashboard';
  }

  return '/sin-acceso';
}

function RutaProtegida({ children, rolesPermitidos }) {
  const { token, usuario, rol } = obtenerSesion();

  if (!token || !usuario || !rol) {
    return (
      <Navigate
        to="/login"
        replace
      />
    );
  }

  if (!rolesPermitidos.includes(rol)) {
    return (
      <Navigate
        to={obtenerRutaInicial(rol)}
        replace
      />
    );
  }

  return children;
}

function RutaPublica({ children }) {
  const { token, usuario, rol } = obtenerSesion();

  if (token && usuario && rol) {
    return (
      <Navigate
        to={obtenerRutaInicial(rol)}
        replace
      />
    );
  }

  return children;
}

function RedireccionInicial() {
  const { token, usuario, rol } = obtenerSesion();

  return (
    <Navigate
      to={
        token && usuario && rol
          ? obtenerRutaInicial(rol)
          : '/login'
      }
      replace
    />
  );
}

function SinAccesoPage() {
  const { token, usuario, rol } = obtenerSesion();

  if (!token || !usuario || !rol) {
    return <Navigate to="/login" replace />;
  }

  if (
    ROLES_SUPERVISOR.includes(rol) ||
    ROLES_DISTRIBUIDOR.includes(rol) ||
    ROLES_ISM.includes(rol)
  ) {
    return (
      <Navigate
        to={obtenerRutaInicial(rol)}
        replace
      />
    );
  }

  const cerrarSesion = () => {
    sessionStorage.removeItem('execon_token');
    sessionStorage.removeItem('execon_usuario');
    window.location.replace('/login');
  };

  return (
    <main style={{ padding: 32, fontFamily: 'sans-serif' }}>
      <h1>Sin acceso al portal web</h1>
      <p>
        Tu rol no tiene una vista web habilitada. Contacta al administrador si necesitas acceso.
      </p>
      <button
        type="button"
        onClick={cerrarSesion}
        style={{
          padding: '8px 16px',
          backgroundColor: '#003359',
          color: '#FFFFFF',
          border: 'none',
          borderRadius: '4px',
          cursor: 'pointer',
          fontWeight: 700,
        }}
      >
        Cerrar sesión
      </button>
    </main>
  );
}

function App() {
  return (
    <>
    <Routes>
      <Route
        path="/login"
        element={
          <RutaPublica>
            <LoginPage />
          </RutaPublica>
        }
      />

      {/* =========================================================
          1. VISTAS DEL SUPERVISOR / ADMINISTRADOR
          ========================================================= */}
      <Route
        path="/dashboard"
        element={
          <RutaProtegida rolesPermitidos={ROLES_SUPERVISOR}>
            <CentroOperacionesPage />
          </RutaProtegida>
        }
      />

      <Route
        path="/dashboard/tendencias"
        element={
          <RutaProtegida rolesPermitidos={ROLES_SUPERVISOR}>
            <CentroOperacionesPage vista="tendencias" />
          </RutaProtegida>
        }
      />

      <Route
        path="/distribucion-onsite"
        element={
          <RutaProtegida rolesPermitidos={ROLES_SUPERVISOR}>
            <OnsiteDistributionPage />
          </RutaProtegida>
        }
      />

      <Route
        path="/horas-jornada"
        element={
          <RutaProtegida rolesPermitidos={ROLES_SUPERVISOR}>
            <WorkHoursPage />
          </RutaProtegida>
        }
      />

      <Route
        path="/planeacion"
        element={
          <RutaProtegida rolesPermitidos={ROLES_SUPERVISOR}>
            <PlanningPage />
          </RutaProtegida>
        }
      />

      <Route
        path="/planeacion/resumen"
        element={
          <RutaProtegida rolesPermitidos={ROLES_SUPERVISOR}>
            <PlanningPage vista="resumen" />
          </RutaProtegida>
        }
      />

      <Route path="/turnos" element={<Navigate to="/turnos/mesa" replace />} />
      <Route
        path="/turnos/:tipo"
        element={
          <RutaProtegida rolesPermitidos={ROLES_SUPERVISOR}>
            <TurnosPage />
          </RutaProtegida>
        }
      />

      <Route
        path="/usuarios"
        element={
          <RutaProtegida rolesPermitidos={ROLES_SUPERVISOR}>
            <UserManagementPage />
          </RutaProtegida>
        }
      />

      <Route
        path="/clientes"
        element={
          <RutaProtegida rolesPermitidos={ROLES_SUPERVISOR}>
            <ClientesPage />
          </RutaProtegida>
        }
      />

      <Route
        path="/configuracion"
        element={
          <RutaProtegida rolesPermitidos={ROLES_SUPERVISOR}>
            <SettingsPage />
          </RutaProtegida>
        }
      />

      {/* =========================================================
          2. VISTAS DEL DISTRIBUIDOR
          ========================================================= */}
      <Route
        path="/distribuidor"
        element={
          <RutaProtegida rolesPermitidos={ROLES_DISTRIBUIDOR}>
            <DistributorOverviewPage />
          </RutaProtegida>
        }
      />

      <Route
        path="/distribuidor/incidentes"
        element={
          <RutaProtegida rolesPermitidos={ROLES_DISTRIBUIDOR}>
            <OnsiteDistributionPage />
          </RutaProtegida>
        }
      />

      <Route
        path="/distribuidor/onsite"
        element={<Navigate to="/distribuidor/incidentes" replace />}
      />

      <Route
        path="/distribuidor/en-atencion"
        element={<Navigate to="/distribuidor/incidentes" replace />}
      />

      <Route
        path="/distribuidor/turnos"
        element={<Navigate to="/distribuidor" replace />}
      />

      <Route
        path="/distribuidor/configuracion"
        element={
          <RutaProtegida rolesPermitidos={ROLES_DISTRIBUIDOR}>
            <SettingsPage layout="distributor" />
          </RutaProtegida>
        }
      />

      {/* =========================================================
          3. VISTAS DE ISM / MESA (NUEVAS)
          ========================================================= */}
      <Route
        path="/ism"
        element={
          <RutaProtegida rolesPermitidos={ROLES_ISM}>
            <IsmMesaDashboardPage />
          </RutaProtegida>
        }
      />

      <Route
        path="/ism/tareas"
        element={
          <RutaProtegida rolesPermitidos={ROLES_ISM}>
            <IsmMisTareasPage />
          </RutaProtegida>
        }
      />

      <Route
        path="/ism/incidentes"
        element={<Navigate to="/ism" replace />}
      />

      <Route
        path="/ism/turnos"
        element={<Navigate to="/ism" replace />}
      />

      <Route
        path="/ism/duracion"
        element={<Navigate to="/ism" replace />}
      />

      <Route
        path="/ism/configuracion"
        element={
          <RutaProtegida rolesPermitidos={ROLES_ISM}>
            <SettingsPage layout="ism" />
          </RutaProtegida>
        }
      />

      {/* =========================================================
          4. REDIRECCIONES Y FALLBACKS
          ========================================================= */}
      <Route path="/sin-acceso" element={<SinAccesoPage />} />
      <Route path="/" element={<RedireccionInicial />} />
      <Route path="*" element={<RedireccionInicial />} />
    </Routes>
    {/* Pop-up para volver a entrar cuando la sesión expira (todos los roles) */}
    <SesionModal />
    </>
  );
}

export default App;