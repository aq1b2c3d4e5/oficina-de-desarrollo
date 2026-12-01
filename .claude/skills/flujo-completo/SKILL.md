---
name: flujo-completo
description: Llevar un proyecto o funcionalidad de punta a punta - explorar, planificar, implementar y vigilar. Usar cuando el usuario pide "hacé todo", "armá el proyecto completo" o "de principio a fin".
argument-hint: "[qué se quiere construir]"
---

# Flujo completo: $ARGUMENTS

Seguí estas fases en orden, mostrando al usuario una línea de estado al pasar de una a otra.

1. **Exploración** → `explorer` (si hay código existente).
2. **Plan** → `arquitecto`, guardado en `planes/`. **Punto de control obligatorio:** mostrá el plan y esperá la aprobación del usuario antes de seguir.
3. **Implementación** → `programador`, por grupos de tareas (ver skill `implementar`).
4. **Vigilancia** → `vigilador` compara plan vs. resultado y corre pruebas. Si rechaza, hasta 2 rondas de corrección con `programador`.
5. **Memoria** → cada agente actualiza su memoria con lo aprendido al cerrar su encargo; si alguno no lo hizo, recordáselo en el próximo encargo.
6. **Entrega** → resumen final: qué se construyó, cómo se usa/prueba, pendientes, y el informe de tokens del vigilador.
