-- Persona de Mesa que apoya al ingeniero de campo (ICM) en un incidente (opcional).
-- Idempotente: se puede correr más de una vez.
ALTER TABLE public.incidentes
  ADD COLUMN IF NOT EXISTS id_mesa_apoyo INTEGER REFERENCES public.usuarios(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_incidentes_mesa_apoyo ON public.incidentes (id_mesa_apoyo);
