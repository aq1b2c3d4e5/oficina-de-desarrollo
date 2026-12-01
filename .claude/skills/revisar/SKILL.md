---
name: revisar
description: Revisar la calidad de cambios o de código ya escrito y verificar que cumple el plan. Usar cuando el usuario pide "revisá lo que se hizo", "controlá", "¿está bien esto?" o "code review". Delega en vigilador.
argument-hint: "[archivos, plan o alcance a revisar]"
---

# Revisar: $ARGUMENTS

1. Delegá a `vigilador` indicando qué revisar: los cambios actuales (`git diff`), archivos puntuales o el plan de `planes/` contra el que comparar.
2. Mostrá al usuario el veredicto y los problemas ordenados por gravedad.
3. Preguntá si quiere que se corrijan. Si dice que sí: problemas de código → `programador`; problemas de diseño → `arquitecto`.
