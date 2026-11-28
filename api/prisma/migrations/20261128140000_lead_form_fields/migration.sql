-- Resto del formulario del sitio (decisión de José y del cliente, 2026-11-28):
-- país, nombre del proyecto, rol, enlaces y el consentimiento para recibir
-- novedades. Solo agrega columnas: no toca filas ni rompe el código que sigue
-- corriendo durante el despliegue.
BEGIN;
ALTER TABLE "leads"
  ADD COLUMN "country" VARCHAR(100),
  ADD COLUMN "project_name" VARCHAR(200),
  ADD COLUMN "project_role" VARCHAR(120),
  ADD COLUMN "links" VARCHAR(1000),
  ADD COLUMN "marketing_consent" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "marketing_consent_version" VARCHAR(20),
  -- La versión del texto aceptado va siempre con el consentimiento.
  ADD CONSTRAINT "leads_marketing_consent_version_check" CHECK (
    ("marketing_consent" AND "marketing_consent_version" IS NOT NULL)
    OR (NOT "marketing_consent" AND "marketing_consent_version" IS NULL)
  );
COMMIT;
