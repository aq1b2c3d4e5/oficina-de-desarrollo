---
name: planificar
description: Armar un plan de proyecto o de una funcionalidad. Usar cuando el usuario pide "un plan", "planificá", "cómo encaro", "diseñá" o "estructurá". Orquesta explorer (contexto) y arquitecto (plan) y guarda el plan en planes/.
argument-hint: "[qué se quiere construir]"
---

# Planificar: $ARGUMENTS

1. **Contexto (explorer)**: si hay código existente relacionado, delegá a `explorer` para que devuelva un resumen corto: estructura, archivos relevantes, convenciones, cómo se corren las pruebas. Si la carpeta está vacía o el tema es nuevo, salteá este paso.
2. **Plan (arquitecto)**: delegá a `arquitecto` con el pedido del usuario + el resumen de explorer (no archivos enteros). Pedile que guarde el plan en `planes/<nombre-corto>.md` con tareas numeradas y autocontenidas.
3. **Presentar**: mostrale al usuario un resumen del plan (objetivo, decisiones clave, lista de tareas) y la ruta del archivo.
4. **Esperar aprobación**: preguntá si lo aprueba o quiere cambios. No implementes nada todavía. Si pide cambios, volvé a `arquitecto` solo con los cambios.
