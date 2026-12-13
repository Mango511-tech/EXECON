-- Cada actividad del ISM (Available, Atención Correo, Lunch…) se guarda en su propio tramo,
-- para contar su tiempo por separado aunque varias compartan el mismo estatus (mesa, comida…).
-- Se puede correr varias veces.
ALTER TABLE public.historial_estatus ADD COLUMN IF NOT EXISTS actividad VARCHAR(60);
