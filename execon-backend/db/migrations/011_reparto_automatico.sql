-- Reparto automático de incidentes (ICM + Mesa de apoyo). Se puede correr varias veces.
-- Nace apagado: lo prende el supervisor en Incidentes y Onsites. Los incidentes anteriores no se tocan.
CREATE TABLE IF NOT EXISTS public.ajustes (
  clave VARCHAR(60) PRIMARY KEY,
  valor VARCHAR(200) NOT NULL,
  actualizado_por INTEGER,
  actualizado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
INSERT INTO public.ajustes (clave, valor) VALUES ('reparto_automatico', 'no') ON CONFLICT (clave) DO NOTHING;

-- Persona de Mesa que apoya (igual que la migración 010, por si no se ha corrido)
ALTER TABLE public.incidentes
  ADD COLUMN IF NOT EXISTS id_mesa_apoyo INTEGER REFERENCES public.usuarios(id) ON DELETE SET NULL;

-- reparto_auto: el reparto se encarga de este incidente. asignado_en: última asignación.
ALTER TABLE public.incidentes
  ADD COLUMN IF NOT EXISTS reparto_auto BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS asignado_en TIMESTAMPTZ;
