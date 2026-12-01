---
name: implementar
description: Implementar código a partir de un plan aprobado. Usar cuando el usuario dice "hacelo", "implementalo", "dale", "escribí el código" o "seguí con la tarea N". Orquesta programador (código) y vigilador (control).
argument-hint: "[ruta del plan o número de tarea]"
---

# Implementar: $ARGUMENTS

1. **Ubicar el plan**: si se indicó una ruta, usala; si no, tomá el plan más reciente de `planes/`. Si no hay plan y el cambio no es trivial, sugerí correr `/planificar` primero.
2. **Agrupar tareas**: juntá tareas chicas relacionadas en un mismo encargo; separá las grandes. Menos delegaciones = menos tokens.
3. **Programador**: delegá a `programador` cada grupo, pasándole la ruta del plan y los números de tarea (no copies el plan entero en el prompt). Pedile que corra las pruebas.
4. **Si el programador reporta un problema de diseño**: no lo resuelvas vos ni lo dejes improvisar: llevá el problema al `arquitecto`, actualizá el plan y retomá.
5. **Vigilador**: al terminar todas las tareas, delegá a `vigilador` para comparar plan vs. cambios y correr pruebas.
6. **Cierre**: informá al usuario qué se hizo, el veredicto del vigilador y lo pendiente. Si el vigilador rechazó, devolvé los problemas al `programador` (máximo 2 rondas; después consultá al usuario).
