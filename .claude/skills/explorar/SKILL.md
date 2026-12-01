---
name: explorar
description: Leer, revisar o entender archivos y código existente. Usar cuando el usuario pide "revisá", "leé", "fijate", "dónde está", "cómo funciona" o "explicame este proyecto". Delega en explorer (Haiku).
argument-hint: "[qué buscar o entender]"
---

# Explorar: $ARGUMENTS

1. Delegá a `explorer` con una pregunta concreta y el alcance (carpetas o archivos si se conocen).
2. Si la pregunta es amplia, dividila en 2-3 preguntas independientes y lanzá varios `explorer` en paralelo.
3. Respondé al usuario con el resumen (rutas como enlaces). No releas vos los archivos que explorer ya resumió.
4. Si la respuesta revela que hace falta diseñar algo, ofrecé `/planificar`.
