-- Separa los turnos de ingenieros de mesa y de campo.
-- Los equipos que ya existen (Mesa de servicio, Logicalis, Practicantes) quedan como 'mesa'.
ALTER TABLE equipos_turno ADD COLUMN IF NOT EXISTS tipo TEXT NOT NULL DEFAULT 'mesa';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'equipos_turno_tipo_check') THEN
    ALTER TABLE equipos_turno ADD CONSTRAINT equipos_turno_tipo_check CHECK (tipo IN ('mesa', 'campo'));
  END IF;
END $$;
