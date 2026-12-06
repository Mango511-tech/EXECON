BEGIN;

-- Historial de cambios de estatus de los ISM/MESA (una fila por cambio).
-- Lo usa el Centro de operaciones para graficar en campo / en mesa por hora.
CREATE TABLE IF NOT EXISTS public.historial_estatus (
  id SERIAL PRIMARY KEY,
  id_ingeniero INTEGER NOT NULL,
  estatus VARCHAR(30) NOT NULL,
  desde TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS historial_estatus_desde_idx
  ON public.historial_estatus (desde, id_ingeniero);

COMMIT;
