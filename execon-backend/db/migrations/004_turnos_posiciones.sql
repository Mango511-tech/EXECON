BEGIN;

-- Turnos por posiciones (mesa de servicio, Logicalis, practicantes).
-- Cada equipo tiene posiciones numeradas; cada posición tiene su horario por día
-- de la semana y su hora de comida. Las personas se asignan a una posición por
-- periodo de rotación (≈4 semanas). Las posiciones fijas no rotan.

CREATE TABLE IF NOT EXISTS public.equipos_turno (
  id SERIAL PRIMARY KEY,
  nombre TEXT NOT NULL UNIQUE,
  -- Orden de rotación: al pasar al siguiente periodo, quien está en orden[i]
  -- pasa a orden[i+1] (y el último pasa al primero). NULL = equipo de turnos fijos.
  orden_rotacion INTEGER[],
  semanas_periodo INTEGER NOT NULL DEFAULT 4 CHECK (semanas_periodo BETWEEN 1 AND 12),
  orden INTEGER NOT NULL DEFAULT 0,
  activo BOOLEAN NOT NULL DEFAULT TRUE,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.posiciones_turno (
  id SERIAL PRIMARY KEY,
  id_equipo INTEGER NOT NULL REFERENCES public.equipos_turno(id) ON DELETE CASCADE,
  numero INTEGER NOT NULL,
  fija BOOLEAN NOT NULL DEFAULT FALSE,
  comida_inicio TIME,
  comida_fin TIME,
  UNIQUE (id_equipo, numero)
);

-- Horario de cada posición por día (1 = lunes ... 7 = domingo, ISODOW).
-- hora_fin menor que hora_inicio = el turno termina al día siguiente (22:00–06:00).
CREATE TABLE IF NOT EXISTS public.posicion_horarios (
  id SERIAL PRIMARY KEY,
  id_posicion INTEGER NOT NULL REFERENCES public.posiciones_turno(id) ON DELETE CASCADE,
  dia_semana SMALLINT NOT NULL CHECK (dia_semana BETWEEN 1 AND 7),
  hora_inicio TIME NOT NULL,
  hora_fin TIME NOT NULL,
  UNIQUE (id_posicion, dia_semana)
);

-- Periodos de rotación. fecha_fin NULL = vigente sin fecha de término (equipos fijos).
CREATE TABLE IF NOT EXISTS public.rotacion_periodos (
  id SERIAL PRIMARY KEY,
  id_equipo INTEGER NOT NULL REFERENCES public.equipos_turno(id) ON DELETE CASCADE,
  fecha_inicio DATE NOT NULL,
  fecha_fin DATE,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (fecha_fin IS NULL OR fecha_fin >= fecha_inicio),
  UNIQUE (id_equipo, fecha_inicio)
);

-- Quién ocupa cada posición en un periodo. id_usuario se liga cuando la persona
-- existe en usuarios; nombre guarda el texto original (por ejemplo, del PDF).
CREATE TABLE IF NOT EXISTS public.rotacion_asignaciones (
  id SERIAL PRIMARY KEY,
  id_periodo INTEGER NOT NULL REFERENCES public.rotacion_periodos(id) ON DELETE CASCADE,
  id_posicion INTEGER NOT NULL REFERENCES public.posiciones_turno(id) ON DELETE CASCADE,
  id_usuario INTEGER REFERENCES public.usuarios(id) ON DELETE SET NULL,
  nombre TEXT,
  UNIQUE (id_periodo, id_posicion)
);

CREATE INDEX IF NOT EXISTS rotacion_asignaciones_usuario_idx
  ON public.rotacion_asignaciones (id_usuario);

-- Qué posición atiende cada canal (correo, WhatsApp, Logged...) por franja y día.
-- responsable se usa cuando no es una posición (por ejemplo "Practicante").
CREATE TABLE IF NOT EXISTS public.actividades_turno (
  id SERIAL PRIMARY KEY,
  id_equipo INTEGER NOT NULL REFERENCES public.equipos_turno(id) ON DELETE CASCADE,
  canal TEXT NOT NULL,
  orden_canal INTEGER NOT NULL DEFAULT 0,
  dia_semana SMALLINT NOT NULL CHECK (dia_semana BETWEEN 1 AND 7),
  hora_inicio TIME NOT NULL,
  hora_fin TIME NOT NULL,
  id_posicion INTEGER REFERENCES public.posiciones_turno(id) ON DELETE SET NULL,
  responsable TEXT,
  UNIQUE (id_equipo, canal, dia_semana, hora_inicio)
);

COMMIT;
