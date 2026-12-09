-- Catálogo de clientes. Se puede correr varias veces.
-- Los incidentes siguen guardando el nombre del cliente como texto (compania / cliente_nombre),
-- así los incidentes anteriores conservan su cliente aunque no esté en el catálogo.
CREATE TABLE IF NOT EXISTS public.clientes (
  id SERIAL PRIMARY KEY,
  nombre VARCHAR(150) NOT NULL,
  activo BOOLEAN NOT NULL DEFAULT TRUE,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS clientes_nombre_unico ON public.clientes (LOWER(TRIM(nombre)));

-- Carga inicial con los clientes que ya existen en los incidentes (datos reales, sin el genérico).
INSERT INTO public.clientes (nombre)
SELECT DISTINCT ON (LOWER(TRIM(c))) TRIM(c)
FROM (SELECT COALESCE(NULLIF(TRIM(compania), ''), NULLIF(TRIM(cliente_nombre), '')) AS c FROM public.incidentes) t
WHERE c IS NOT NULL AND LOWER(c) <> 'cliente general'
ON CONFLICT DO NOTHING;
