---
name: project-api-moodle
description: Decisiones de arquitectura de api_moodle (FastAPI + plugin local_masivo) para acciones masivas en Moodle campus.escueladecomercio.cl
metadata:
  type: project
---

Plan en `planes/api-moodle.md` (2026-11-18). Proyecto en `C:\Users\Emartinez\Desktop\proyectos\api_moodle`.

Decisiones:
- Formato tiles + tema boost_union: WS estándar `core_course_update_courses` (`format`, `forcetheme`; requiere `allowcoursethemes`). Sin plugin.
- Availability de módulos/secciones y desplazar fechas de actividades: plugin propio `local_masivo` (WS estándar no edita availability). El plugin solo lee/escribe JSON crudo; la poda de condiciones `date` está en Python (testeable, dry-run sin Moodle).
- Shift de fechas de actividades vía `reset_course_userdata()` con solo claves de fecha (riesgo a validar en curso copia).
- Flujo: preview persistido (hash del "antes") -> confirmación tipeando cantidad -> job en lotes con re-lectura (si cambió, `omitido`) -> log antes/después -> reversión.
- Stack: FastAPI, httpx, sqlite3 sin ORM, pydantic v2, frontend vanilla en static/, tests con respx + FakeMoodle.

**Why:** usuario tiene admin en Moodle y aceptó instalar plugin; quiere seguridad (dry-run, confirmación) en acciones masivas.
**How to apply:** si se extiende el proyecto (nuevas acciones), seguir la interfaz `Accion` (leer_estado/calcular puro/aplicar) y el mismo flujo preview->job. Preguntas abiertas: versión Moodle (plugin asume 4.2+), plugins tiles/boost_union instalados.
