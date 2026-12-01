---
name: informe-vigilancia
description: Informe de actividad y consumo de tokens de los agentes. Usar cuando el usuario pregunta "cuánto gastó cada agente", "qué hicieron los agentes", "informe" o "estado de la oficina".
argument-hint: "[periodo opcional, ej. hoy]"
---

# Informe de vigilancia $ARGUMENTS

1. Delegá a `vigilador` para que lea `.claude/vigilancia/registro.jsonl` (filtrando por el periodo indicado, si lo hay) y arme:
   - Cantidad de encargos por agente y qué tareas fueron.
   - Tokens por agente (input, output, cache) y su peso relativo.
   - Desvíos de ruteo (por ej. Opus usado para lectura, delegaciones repetidas sobre lo mismo).
   - 2-3 recomendaciones concretas para gastar menos.
2. Mostrá el informe al usuario en una tabla.
