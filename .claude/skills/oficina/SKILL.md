---
name: oficina
description: Abrir la oficina virtual 3D de los agentes
---

# Oficina virtual 3D

1. Verificá si el puerto 4321 ya responde: `curl -s -o /dev/null -w "%{http_code}" http://localhost:4321/api/estado`. Si devuelve 200, no hagas nada más: el server ya está levantado.
2. Si no responde, levantá el server en segundo plano desde la raíz del proyecto: `node oficina-3d/server.js` (con `run_in_background`).
3. Dale al usuario el enlace http://localhost:4321 (o http://localhost:4321/?demo=1 para ver la demo con datos simulados).
