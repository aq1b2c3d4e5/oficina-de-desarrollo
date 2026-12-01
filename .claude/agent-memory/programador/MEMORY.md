# Memoria de programador
Cómo trabajar en este proyecto sin perder tiempo.

## Comandos (build / test / lint)
- Chequeo: `node --check oficina-3d/server.js` y `chat.js`; el módulo del HTML se extrae con sed a un .mjs en el scratchpad.
- Probar chat sin claude real: `PORT=4399 CLAUDE_PROJECT_DIR=<scratch> CLAUDE_BIN=<fake.js> node oficina-3d/server.js &` y curl con `-H "X-Oficina: 1"`. CLAUDE_BIN acepta .js (se corre con process.execPath).

## Trampas conocidas
- El puerto 4321 lo usa otro server del usuario: no matarlo.
- server.js honra `CLAUDE_PROJECT_DIR` como raíz del chat (para no ensuciar .claude/vigilancia/chat.json real).
- No usar shell:true al spawnear claude (el texto del usuario iría sin escapar).
