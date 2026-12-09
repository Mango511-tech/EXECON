-- Número de task de Ivanti (visita en sitio, tarea en análisis, etc.) y cause code del cierre.
-- Se puede correr varias veces. Los datos anteriores no se tocan.
ALTER TABLE public.incidentes ADD COLUMN IF NOT EXISTS task_ivanti VARCHAR(30);
ALTER TABLE public.incidentes ADD COLUMN IF NOT EXISTS cause_code VARCHAR(100);
