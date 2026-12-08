-- Distribuidor que apoya en un incidente (opcional).
ALTER TABLE public.incidentes ADD COLUMN IF NOT EXISTS id_distribuidor_apoyo INTEGER REFERENCES public.usuarios(id);
