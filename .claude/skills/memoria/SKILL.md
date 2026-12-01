---
name: memoria
description: Ver, ordenar o limpiar el cerebro de memoria de los agentes. Usar cuando el usuario dice "qué recuerdan los agentes", "mostrá la memoria", "limpiá la memoria", "olvidá X" o "recordá que...".
argument-hint: "[ver | limpiar | agente: dato a recordar | olvidar X]"
---

# Memoria de agentes: $ARGUMENTS

Cada agente tiene su memoria en `.claude/agent-memory/<agente>/MEMORY.md` (explorer, arquitecto, programador, vigilador). Las primeras líneas se cargan automáticamente cuando el agente arranca, así que debe ser **corta**.

- **ver** (o sin argumentos): leé los cuatro MEMORY.md y mostrá un resumen por agente.
- **limpiar**: en cada memoria, quitá duplicados, datos obsoletos o que contradicen el código actual (verificá con `explorer` si hace falta) y dejá cada archivo por debajo de ~150 líneas. Mostrá qué se quitó.
- **`<agente>: <dato>`**: agregá el dato en la sección que corresponda del MEMORY.md de ese agente, sin duplicar.
- **olvidar X**: buscá X en las memorias y eliminalo, confirmando antes con el usuario.

Estas ediciones de memoria son chicas: hacelas directamente, sin delegar.
