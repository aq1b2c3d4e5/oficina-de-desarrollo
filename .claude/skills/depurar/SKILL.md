---
name: depurar
description: Encontrar y arreglar un bug o error. Usar cuando el usuario reporta que algo falla, tira error, no anda o se comporta raro. Orquesta explorer, arquitecto (solo si es difícil), programador y vigilador.
argument-hint: "[descripción del error o mensaje]"
---

# Depurar: $ARGUMENTS

1. **Ubicar (explorer)**: delegá a `explorer` para encontrar el código involucrado, el mensaje de error y los archivos relacionados.
2. **Diagnóstico**:
   - Causa evidente (typo, import faltante, dato mal pasado) → seguí al paso 3 directo.
   - Causa no obvia, que involucra varios módulos, concurrencia o estado → delegá a `arquitecto` con el resumen de explorer para que diagnostique y proponga el arreglo.
3. **Arreglo (programador)**: delegá a `programador` con el diagnóstico; pedile una prueba que reproduzca el bug y que pase después del arreglo.
4. **Verificación (vigilador)**: delegá a `vigilador` para confirmar que el arreglo resuelve la causa y no rompe otra cosa.
5. Informá causa, arreglo y resultado de las pruebas.
