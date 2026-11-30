BEGIN;

-- Momento en que el ISM toma el incidente (pasa a EN ATENCION) y momento en que lo cierra.
-- Con ambos se calcula duracion_minutos para medir tiempos por ingeniero.
ALTER TABLE public.incidentes
  ADD COLUMN IF NOT EXISTS inicio_atencion TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS finalizado_en TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS incidentes_ism_finalizado_idx
  ON public.incidentes (id_ism_asignado, finalizado_en);

COMMIT;
