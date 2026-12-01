# Plan: api_moodle — acciones masivas sobre Moodle

Proyecto: `C:\Users\Emartinez\Desktop\proyectos\api_moodle`
Moodle: `https://campus.escueladecomercio.cl` (REST: `/webservice/rest/server.php`)

## 1. Objetivo
Aplicación local de un solo usuario (sin login) con backend FastAPI y dashboard web para aplicar acciones masivas sobre cursos de Moodle seleccionados con **macros de filtros** guardables: (1) cambiar fechas de cursos (y actividades), (2) quitar restricciones de acceso por fecha, (3) pasar cursos a formato Mosaicos (`tiles`) + tema Boost Union. Todo con dry-run, confirmación, lotes y log por curso.

## 2. Decisiones clave

### 2.1 Qué se hace con WS estándar y qué con plugin
| Necesidad | Solución | Motivo |
|---|---|---|
| Listar cursos (id, nombres, categoría, fechas, formato, visible) | `core_course_get_courses` (sin ids = todos) | Devuelve `format`, `startdate`, `enddate`, `categoryid`. |
| Árbol de categorías | `core_course_get_categories` | Para filtro "categoría + subcategorías" (usar `path`). |
| Cambiar fecha inicio/fin del curso (sin actividades) | `core_course_update_courses` (`startdate`, `enddate`) | Estándar. |
| Correr fechas de actividades | **Plugin** `local_masivo_shift_course_dates` | No existe WS estándar; cambiar `startdate` no mueve fechas de módulos. El plugin usa `reset_course_userdata()` solo con claves de fecha (mismo mecanismo que "Reiniciar curso" de Moodle, que llama a `<mod>_reset_userdata` con `timeshift`). |
| Leer availability (JSON crudo) de módulos y secciones | **Plugin** `local_masivo_get_course_availability` | `core_course_get_contents` da `availability` de módulos solo en algunos casos y de secciones solo `availabilityinfo` (HTML). No es confiable. |
| Escribir availability | **Plugin** `local_masivo_update_availability` | `core_course_edit_module` / `core_course_edit_section` solo hacen hide/show/delete/move, no editan availability. |
| Formato Mosaicos | `core_course_update_courses` con `format=tiles` (+ `courseformatoptions` opcional) | Estándar; requiere `format_tiles` instalado. |
| Tema Boost Union | `core_course_update_courses` con `forcetheme=boost_union` | Estándar; requiere en Moodle **Administración > Apariencia > Temas > "Permitir temas de curso" (`allowcoursethemes`) = Sí**. Si no, Moodle ignora/rechaza el campo. |

Conclusión: acción 3 es 100% estándar; acción 1 es estándar para fechas del curso y plugin para actividades; acción 2 requiere plugin.

### 2.2 Lógica de availability en Python, no en PHP
El plugin solo lee/escribe JSON crudo y valida. La poda de condiciones `date` vive en Python (`availability.py`) → testeable con pytest y usable en dry-run sin tocar Moodle.

Reglas del árbol de availability de Moodle (respetarlas al podar):
- Nodo árbol: `{"op": "&"|"|"|"!&"|"!|", "c": [...], "showc": [...]}` o `{"op":..., "c":[...], "show": bool}`.
- `showc` (lista paralela a `c`) se usa cuando `op` es `"&"` o `"!|"`; `show` (bool único) cuando `op` es `"|"` o `"!&"`.
- Condición fecha: `{"type": "date", "d": ">="|"<", "t": <epoch>}`.
- Al quitar un hijo de `c` con `showc`, quitar el elemento del mismo índice en `showc`.
- Subárbol que queda con `c` vacío → se elimina del padre.
- Raíz con `c` vacío → availability = `null` (sin restricciones).
- Advertencias (no bloquean, se muestran en preview): condición date dentro de `"|"` (quitarla elimina una alternativa → acceso más restrictivo) o dentro de operador negado `"!&"`/`"!|"` (cambia semántica).

### 2.3 Flujo dry-run → confirmación → ejecución
- `POST /preview` calcula por curso el estado "antes/después", lo guarda en SQLite (`previews`), devuelve `preview_id` (expira a los 30 min). **No llama ninguna función de escritura.**
- `POST /ejecutar` exige `preview_id` + `confirmacion` = cantidad de cursos (el usuario la tipea en el modal). Crea un `job`, corre en `BackgroundTasks`, en lotes (`BATCH_SIZE`, pausa `BATCH_PAUSE_SECONDS`).
- En ejecución, por cada curso se **relee el estado** y se compara con el hash del "antes" del preview; si cambió → `omitido` (no se pisa nada inesperado).
- Cada curso genera una fila de log con `antes` y `despues` (JSON) → permite **revertir** el job.

### 2.4 Stack y convenciones
- Python 3.11+, FastAPI, Uvicorn, httpx (sync client), pydantic v2 + pydantic-settings, sqlite3 estándar (sin ORM), pytest + respx.
- Frontend: HTML + JS vanilla + CSS en `backend/app/static/`, servido por FastAPI en `/`. Sin build.
- Servidor solo en `127.0.0.1`. El token nunca va al frontend ni a logs (enmascarar).
- Fechas: el usuario ingresa fechas locales `YYYY-MM-DD`; conversión a epoch con `TIMEZONE` del `.env` (default `America/Santiago`) usando `zoneinfo` (instalar `tzdata` en Windows).
- Idioma de código: nombres en español para dominio (`macros`, `acciones`, `filtro`), estándar en inglés para infraestructura.
- Plugin: `local_masivo`, Moodle 4.2+ (`\core_external\external_api`). Ver pregunta abierta sobre versión.

## 3. Estructura

```
api_moodle/
├─ README.md                    # instalación, uso, guía del plugin, permisos del token
├─ .env.example                 # MOODLE_URL, MOODLE_TOKEN, TIMEZONE, BATCH_SIZE, BATCH_PAUSE_SECONDS, DB_PATH, COURSE_CACHE_TTL
├─ .gitignore                   # .env, *.db, __pycache__, .venv, moodle_plugin/*.zip
├─ requirements.txt             # fastapi uvicorn[standard] httpx pydantic pydantic-settings tzdata
├─ requirements-dev.txt         # pytest respx
├─ run.ps1                      # crea venv si falta, instala, levanta uvicorn en 127.0.0.1:8000
├─ backend/
│  ├─ app/
│  │  ├─ main.py                # FastAPI app, routers, static, startup (init_db)
│  │  ├─ config.py              # Settings (pydantic-settings)
│  │  ├─ db.py                  # conexión sqlite, init_db(), helpers
│  │  ├─ moodle/
│  │  │  ├─ client.py           # MoodleClient: call(), flatten_params(), MoodleError
│  │  │  ├─ courses.py          # wrappers estándar: get_courses, get_categories, update_courses
│  │  │  └─ plugin.py           # wrappers local_masivo_*; plugin_disponible()
│  │  ├─ filtros/
│  │  │  ├─ modelos.py          # Filtro (pydantic), Macro
│  │  │  ├─ evaluador.py        # aplicar_filtro(cursos, categorias, filtro) -> list[Curso]
│  │  │  └─ cache.py            # cache en memoria de cursos/categorías con TTL
│  │  ├─ acciones/
│  │  │  ├─ base.py             # Accion (ABC), ResultadoPreview, ResultadoCurso
│  │  │  ├─ fechas.py           # AccionFechas
│  │  │  ├─ availability.py     # funciones puras de poda del árbol
│  │  │  ├─ restricciones.py    # AccionQuitarRestriccionesFecha
│  │  │  ├─ formato.py          # AccionFormatoTema
│  │  │  └─ registro.py         # ACCIONES = {"fechas": ..., "restricciones_fecha": ..., "formato_tema": ...}
│  │  ├─ jobs/
│  │  │  ├─ runner.py           # ejecutar_job(job_id), lotes, re-verificación, log
│  │  │  └─ revertir.py         # revertir_job(job_id)
│  │  ├─ routers/
│  │  │  ├─ salud.py            # /api/salud
│  │  │  ├─ cursos.py           # /api/cursos, /api/categorias, /api/cursos/filtrar
│  │  │  ├─ macros.py           # CRUD /api/macros
│  │  │  ├─ acciones.py         # /api/acciones, preview, ejecutar
│  │  │  └─ jobs.py             # /api/jobs, log, csv, revertir
│  │  └─ static/
│  │     ├─ index.html          # 3 pestañas: Cursos y macros | Acciones | Historial
│  │     ├─ app.js
│  │     └─ styles.css
│  └─ tests/
│     ├─ conftest.py            # FakeMoodle + fixture respx + app con DB temporal
│     ├─ fake_moodle.py         # Moodle en memoria que responde por wsfunction
│     ├─ test_client.py
│     ├─ test_availability.py
│     ├─ test_filtros.py
│     ├─ test_macros_api.py
│     ├─ test_accion_fechas.py
│     ├─ test_accion_restricciones.py
│     ├─ test_accion_formato.py
│     ├─ test_runner.py
│     └─ test_revertir.py
└─ moodle_plugin/
   └─ masivo/                   # se copia a <moodle>/local/masivo
      ├─ version.php
      ├─ lang/en/local_masivo.php
      ├─ lang/es/local_masivo.php
      ├─ db/services.php
      ├─ db/access.php          # (vacío o capacidad propia local/masivo:use)
      └─ classes/external/
         ├─ get_course_availability.php
         ├─ update_availability.php
         └─ shift_course_dates.php
```

### 3.1 Esquema SQLite (`db.py`)
```sql
CREATE TABLE IF NOT EXISTS macros (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nombre TEXT NOT NULL UNIQUE,
  descripcion TEXT DEFAULT '',
  filtro_json TEXT NOT NULL,
  creado TEXT NOT NULL, actualizado TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS previews (
  id TEXT PRIMARY KEY,            -- uuid4
  accion TEXT NOT NULL, params_json TEXT NOT NULL,
  items_json TEXT NOT NULL,       -- lista de ResultadoPreview
  creado TEXT NOT NULL, expira TEXT NOT NULL, usado INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS jobs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  preview_id TEXT, accion TEXT NOT NULL, params_json TEXT NOT NULL,
  estado TEXT NOT NULL,           -- pendiente|ejecutando|terminado|cancelado|error
  total INTEGER, ok INTEGER DEFAULT 0, errores INTEGER DEFAULT 0, omitidos INTEGER DEFAULT 0,
  revierte_job_id INTEGER,        -- si es un job de reversión
  creado TEXT NOT NULL, terminado TEXT);
CREATE TABLE IF NOT EXISTS job_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  job_id INTEGER NOT NULL, courseid INTEGER NOT NULL, curso_nombre TEXT,
  estado TEXT NOT NULL,           -- ok|error|omitido|sin_cambios
  mensaje TEXT, antes_json TEXT, despues_json TEXT, ts TEXT NOT NULL);
```

### 3.2 Endpoints
| Método | Ruta | Descripción |
|---|---|---|
| GET | `/api/salud` | Llama `core_webservice_get_site_info`; devuelve sitio, usuario, versión Moodle, `plugin_disponible` (si `local_masivo_*` aparece en `functions`). |
| GET | `/api/categorias` | Categorías (cache). |
| GET | `/api/cursos?refrescar=false` | Todos los cursos (sin id=1), cache. |
| POST | `/api/cursos/filtrar` | Body `Filtro` → cursos que cumplen. |
| GET/POST | `/api/macros` | Listar / crear. |
| GET/PUT/DELETE | `/api/macros/{id}` | Ver / editar / borrar. |
| POST | `/api/macros/{id}/aplicar` | Ejecuta el filtro de la macro → cursos. |
| GET | `/api/acciones` | Catálogo: nombre, descripción, esquema de params, `requiere_plugin`. |
| POST | `/api/acciones/{accion}/preview` | Body `{seleccion, params}` → `{preview_id, items, resumen}`. |
| POST | `/api/acciones/ejecutar` | Body `{preview_id, confirmacion:int}` → `{job_id}` (202). |
| GET | `/api/jobs` | Historial. |
| GET | `/api/jobs/{id}` | Estado y contadores (polling cada 2 s desde UI). |
| POST | `/api/jobs/{id}/cancelar` | Marca cancelado; el runner corta al terminar el curso actual. |
| GET | `/api/jobs/{id}/log` y `/log.csv` | Log por curso. |
| POST | `/api/jobs/{id}/revertir/preview` | Preview de reversión desde `antes_json`. |

`seleccion` = `{"macro_id": int}` | `{"filtro": Filtro}` | `{"course_ids": [int]}` (exactamente uno; validar). Siempre se puede añadir `"excluir_ids": [int]` (cursos destildados en la UI).

## 4. Tareas para el programador

> Ruta base: `C:\Users\Emartinez\Desktop\proyectos\api_moodle`. Cada tarea termina con sus tests en verde (`pytest backend/tests -q` desde la raíz con el venv).

### T1. Esqueleto del proyecto
- Crear árbol de §3, `requirements*.txt`, `.gitignore`, `.env.example`, `run.ps1`, `backend/app/main.py` mínimo con `/api/salud` devolviendo `{"ok": true}` provisorio, y montaje de `static/` en `/`.
- `config.py`: `class Settings(BaseSettings)`: `moodle_url: AnyHttpUrl`, `moodle_token: SecretStr`, `timezone: str = "America/Santiago"`, `batch_size: int = 10`, `batch_pause_seconds: float = 1.0`, `db_path: str = "api_moodle.db"`, `course_cache_ttl: int = 300`, `http_timeout: float = 60`. `model_config` lee `.env` de la raíz del proyecto. `get_settings()` con `lru_cache`.
- `pytest.ini`/`pyproject` con `pythonpath = backend` y `testpaths = backend/tests`.
- **Terminado:** `run.ps1` levanta en `http://127.0.0.1:8000`, `/api/salud` responde, `pytest` corre (0 tests ok).

### T2. Cliente Moodle (`moodle/client.py`)
- `class MoodleError(Exception)`: atributos `wsfunction`, `errorcode`, `message`, `debuginfo`.
- `def flatten_params(params: dict) -> list[tuple[str, str]]`: aplanado estilo PHP: `{"courses":[{"id":1,"courseformatoptions":[{"name":"a","value":"b"}]}]}` → `courses[0][id]=1`, `courses[0][courseformatoptions][0][name]=a`, ... Booleanos → `"1"/"0"`, `None` se omite.
- `class MoodleClient`: `__init__(base_url, token, timeout, http: httpx.Client | None = None)`; `call(wsfunction: str, **params) -> Any`: POST form a `{base_url}/webservice/rest/server.php` con `wstoken`, `wsfunction`, `moodlewsrestformat=json`. Si la respuesta JSON es dict con clave `exception` → `MoodleError`. Si HTTP != 200 → `MoodleError(errorcode="http_<code>")`. Reintento 2 veces solo en errores de red/timeout (no en `MoodleError`).
- Nunca loguear el token (logger con `wstoken=***`).
- `get_client()` dependencia FastAPI.
- **Tests (`test_client.py`, respx):** aplanado anidado; error `exception` → `MoodleError` con errorcode; respuesta `null` (update_courses devuelve `{"warnings": []}` o null) no falla; token no aparece en logs (caplog).

### T3. Wrappers estándar (`moodle/courses.py`) y salud
- `get_site_info(c) -> dict`; `get_categories(c) -> list[Categoria]` (`id, name, parent, path`); `get_courses(c) -> list[Curso]` (`id, fullname, shortname, categoryid, startdate, enddate, format, visible, theme?`) excluyendo id=1. Nota: `get_courses` no devuelve `theme`; tratar como `None` = desconocido.
- `update_courses(c, cursos: list[dict]) -> list[dict]` (devuelve warnings). Un curso por llamada en el runner para aislar errores.
- `/api/salud` real: sitio, usuario, `release`, `plugin_disponible` (busca `local_masivo_get_course_availability` en `functions` de site_info), y `allowcoursethemes` = desconocido (documentado en README).
- `filtros/cache.py`: `CacheCursos` con `obtener(client, refrescar=False)` que guarda cursos+categorías con TTL.
- **Terminado:** `/api/cursos`, `/api/categorias`, `/api/salud` funcionando contra `FakeMoodle`.

### T4. FakeMoodle para tests (`tests/fake_moodle.py`, `conftest.py`)
- Clase `FakeMoodle` con estado en memoria: `courses: dict[int, dict]`, `categories`, `availability: {courseid: {"modules": [...], "sections": [...]}}`, `calls: list[(wsfunction, params)]`, `fail_on: dict[(wsfunction, courseid), errorcode]`.
- Implementa: `core_webservice_get_site_info`, `core_course_get_categories`, `core_course_get_courses`, `core_course_update_courses`, `local_masivo_get_course_availability`, `local_masivo_update_availability`, `local_masivo_shift_course_dates`. Parsea los params aplanados (escribir `unflatten` inverso).
- Fixture `fake_moodle` que registra una ruta respx en `server.php` despachando por `wsfunction`; fixture `client` (`TestClient`) con `DB_PATH` temporal y `get_client` apuntando a la URL fake.
- Helper `fake.write_calls()` → llamadas cuyo wsfunction es de escritura (`update_courses`, `update_availability`, `shift_course_dates`).
- **Terminado:** fixtures usables por T5-T11; incluye datos semilla (3 categorías anidadas, ~8 cursos con formatos `topics`/`weeks`/`tiles`, availability variados).

### T5. Filtros y macros
- `filtros/modelos.py`:
  ```python
  class Filtro(BaseModel):
      categorias: list[int] = []
      incluir_subcategorias: bool = True
      nombre_contiene: str | None = None        # fullname o shortname, case/acentos-insensible
      nombre_regex: str | None = None           # validar que compile
      inicio_desde: date | None = None; inicio_hasta: date | None = None
      fin_desde: date | None = None;    fin_hasta: date | None = None
      formatos: list[str] = []                  # ej. ["topics","weeks"]
      visible: bool | None = None
      incluir_ids: list[int] = []               # se suman siempre
      excluir_ids: list[int] = []               # se quitan siempre
  class MacroIn(BaseModel): nombre: str; descripcion: str = ""; filtro: Filtro
  class Macro(MacroIn): id: int; creado: datetime; actualizado: datetime
  ```
- `evaluador.py`: `aplicar_filtro(cursos, categorias, filtro, tz) -> list[Curso]`. Criterios AND entre sí; dentro de listas, OR. Subcategorías vía `path` (`"/1/5/9"`). Fechas comparadas en zona `tz`; `enddate == 0` (sin fin) no cumple filtros de fin. Normalizar acentos con `unicodedata`. Orden por `fullname`.
- `routers/macros.py`: CRUD; nombre duplicado → 409; `/aplicar`.
- `routers/cursos.py`: `/api/cursos/filtrar`.
- **Tests:** cada criterio por separado, combinación, subcategorías on/off, acentos, regex inválida → 422, CRUD completo, 409.

### T6. Base de acciones y registro
- `acciones/base.py`:
  ```python
  class ResultadoPreview(BaseModel):
      courseid: int; curso: str
      estado: Literal["cambia","sin_cambios","error","advertencia"]
      antes: dict; despues: dict; advertencias: list[str] = []; hash_antes: str
  class ResultadoCurso(BaseModel):
      estado: Literal["ok","error","omitido","sin_cambios"]; mensaje: str = ""
      antes: dict | None = None; despues: dict | None = None
  class Accion(ABC):
      nombre: ClassVar[str]; descripcion: ClassVar[str]; requiere_plugin: ClassVar[bool]
      Params: ClassVar[type[BaseModel]]
      @abstractmethod
      def leer_estado(self, client, curso: Curso) -> dict: ...            # "antes" actual
      @abstractmethod
      def calcular(self, estado: dict, params, curso: Curso) -> tuple[dict, list[str]]: ...  # "despues", advertencias (PURA)
      @abstractmethod
      def aplicar(self, client, curso: Curso, antes: dict, despues: dict, params) -> None: ...
      def preview(self, client, curso, params) -> ResultadoPreview: ...   # implementado: leer_estado+calcular+hash
  ```
  `hash_antes` = sha256 de `json.dumps(antes, sort_keys=True)`.
- `registro.py`: `ACCIONES: dict[str, Accion]`.
- `routers/acciones.py`:
  - `GET /api/acciones` (incluye `Params.model_json_schema()`).
  - `POST /api/acciones/{accion}/preview`: resolver selección → cursos; si `requiere_plugin` y plugin no disponible → 412 con mensaje claro. Preview por curso (errores por curso no abortan; quedan `estado="error"`). Guardar en `previews`. Límite duro configurable `MAX_CURSOS_POR_JOB` (default 500) → 422 si se excede.
  - `POST /api/acciones/ejecutar`: valida preview existe, no expirado, no usado, `confirmacion == cantidad de items con estado cambia|advertencia`; si no → 422. Marca usado, crea job, lanza `BackgroundTasks(ejecutar_job, job_id)`, responde 202.
- **Terminado:** con una acción dummy de test, preview y ejecutar funcionan; preview no genera `write_calls`.

### T7. Runner de jobs (`jobs/runner.py`) y router de jobs
- `ejecutar_job(job_id)`: estado `ejecutando`; recorre items del preview con estado `cambia|advertencia` en lotes de `batch_size`, `time.sleep(batch_pause_seconds)` entre lotes. Por curso:
  1. Si job cancelado → cortar, estado `cancelado`.
  2. `antes_actual = accion.leer_estado(...)`; si hash ≠ `hash_antes` → log `omitido` ("el curso cambió desde la vista previa").
  3. `accion.aplicar(...)`; luego `leer_estado` de nuevo y guardar como `despues` real → `ok`. Si no coincide con lo esperado → `ok` con mensaje de advertencia.
  4. `MoodleError` u otra excepción → `error` con mensaje; seguir con el siguiente.
  - Actualizar contadores en `jobs` tras cada curso (commit por curso). Al final `terminado`.
- Usar conexión SQLite propia en el hilo del job (`check_same_thread=False` o abrir nueva).
- `routers/jobs.py`: lista, detalle, cancelar, log JSON, log CSV (`;` separador, UTF-8 con BOM para Excel).
- **Tests:** fallo en 1 de 5 cursos → 4 ok/1 error; curso modificado entre preview y ejecución → omitido; cancelación; lotes (patch de `sleep`); CSV.

### T8. Acción 1: fechas (`acciones/fechas.py`)
- Params:
  ```python
  class ParamsFechas(BaseModel):
      modo: Literal["absoluto","desplazar"]
      inicio: date | None = None        # modo absoluto
      fin: date | None = None           # modo absoluto; None = no tocar
      quitar_fin: bool = False          # enddate = 0
      dias: int | None = None           # modo desplazar (+/-), mueve inicio y fin
      mover_actividades: bool = False   # requiere plugin
  ```
  Validaciones: absoluto requiere `inicio` o `fin`; desplazar requiere `dias != 0`; fin > inicio resultante (si no → estado `error` en preview para ese curso).
- `requiere_plugin` dinámico: True solo si `mover_actividades` (el router chequea `accion.requiere_plugin_para(params)`; agregar ese método a la base con default `requiere_plugin`).
- `leer_estado` → `{"startdate", "enddate"}` desde cache/`get_courses` del curso puntual (usar `core_course_get_courses_by_field(field="id", value=...)` para leer fresco).
- `calcular` → nuevas fechas; en absoluto, `inicio` = 00:00 local de la fecha; `fin` = 23:59:59 local... **usar 00:00 local del día siguiente − 1 s**. `despues` incluye `timeshift` = nuevo inicio − inicio actual.
- `aplicar`: si `mover_actividades` y `timeshift != 0` → `local_masivo_shift_course_dates(courseid, startdate, enddate)` (el plugin actualiza también las fechas del curso); si no → `core_course_update_courses([{id, startdate, enddate}])`.
- Preview muestra fechas legibles en `TIMEZONE` además del epoch.
- **Tests:** absoluto, desplazar negativo, fin < inicio → error, quitar_fin, mover_actividades llama plugin y no update_courses, sin plugin → 412.

### T9. Acción 2: quitar restricciones por fecha
- `acciones/availability.py` (funciones puras):
  ```python
  @dataclass
  class ResultadoPoda:
      nuevo: dict | None          # None = sin restricciones
      quitadas: int               # condiciones date eliminadas
      advertencias: list[str]
  def podar_fechas(arbol: dict | None, ruta: str = "raíz") -> ResultadoPoda
  def parse_availability(raw: str | None) -> dict | None   # "", "null", None -> None
  def dump_availability(arbol: dict | None) -> str | None  # json compacto o None
  ```
  Reglas de §2.2. Recursivo. Respetar `showc` (paralelo) vs `show`. Si en raíz con `showc` queda vacío → `None`. Si la raíz no tenía date → `nuevo` idéntico y `quitadas = 0`. Advertencias con ruta legible (ej. `"raíz > grupo 2 (O)"`).
- `acciones/restricciones.py`: `requiere_plugin = True`. Params: `incluir_modulos: bool = True`, `incluir_secciones: bool = True`. `leer_estado` → `local_masivo_get_course_availability` → `{"modules": {cmid: raw}, "sections": {sectionid: raw}}` (solo los que tienen availability no vacía). `calcular` → solo items con `quitadas > 0`, con nombre del módulo/sección para la vista previa. `aplicar` → `local_masivo_update_availability(items=[{type, id, availability}])` en una llamada por curso (string vacío = quitar todo).
- **Tests (`test_availability.py`, mínimo 10 casos):** solo date → None; date + grupo → queda grupo con `showc` correcto; dos date (rango) → None; date anidado en subárbol `&`; subárbol que queda vacío se elimina; date dentro de `|` → advertencia; `!&` con `show`; sin date → sin cambios; raw `""`/`null`; preserva campos desconocidos de otras condiciones (ej. `profile`, `completion`, `grouping`). Más test de acción con FakeMoodle.

### T10. Acción 3: formato Mosaicos + tema
- Params: `formato: str = "tiles"`, `cambiar_formato: bool = True`, `tema: str | None = "boost_union"` (None = no tocar; `""` = quitar tema forzado), `opciones_formato: dict[str, str] = {}` (→ `courseformatoptions`).
- `leer_estado` → `{"format", "theme"}` vía `core_course_get_courses_by_field` (sí devuelve `theme` cuando el usuario puede verlo; si no viene, `None`).
- `calcular`: `sin_cambios` si ya está en formato y tema destino. Advertencia en preview si `theme` no se pudo leer (no se puede detectar estado actual del tema).
- `aplicar`: `core_course_update_courses([{id, format, forcetheme, courseformatoptions}])`. Si la respuesta trae `warnings` → lanzar error con su texto (p. ej. tema no permitido).
- Post-verificación: si tras aplicar `theme` sigue distinto → `ok` con mensaje "Moodle ignoró el tema: revisar allowcoursethemes".
- **Tests:** ya en tiles → sin_cambios; cambio normal; warnings → error; solo tema.

### T11. Reversión (`jobs/revertir.py`)
- `POST /api/jobs/{id}/revertir/preview`: crea un preview cuya acción interna es `"revertir"` y cuyos items toman `antes`/`despues` del `job_log` (solo `ok`). Hash esperado = hash del `despues` registrado. Luego se ejecuta con el mismo `/api/acciones/ejecutar`.
- Implementar `AccionRevertir` que delega `aplicar` a la acción original con destino = `antes`:
  - fechas: si se movieron actividades → `shift_course_dates` al inicio anterior; si no, `update_courses`.
  - restricciones: `update_availability` con los raw anteriores.
  - formato/tema: `update_courses` con format/theme anteriores.
- **Tests:** job de cada acción + reversión deja FakeMoodle igual que al inicio.

### T12. Frontend (`static/`)
- **Cabecera:** estado de conexión de `/api/salud` (sitio, usuario, versión, plugin sí/no).
- **Pestaña Cursos y macros:** formulario de filtro (selector de categorías en árbol con checkbox "incluir subcategorías", texto, regex, rangos de fechas, formatos multi-select, visible). Botones: "Buscar", "Guardar como macro", "Refrescar cursos". Lista de macros con botones Aplicar/Editar/Borrar. Tabla de resultados con checkboxes (destildar = `excluir_ids`) y contador.
- **Pestaña Acciones:** botones grandes por acción (de `/api/acciones`; deshabilitar con tooltip si requiere plugin y no está). Formulario de params según acción. Selección: macro, filtro actual o tildados. Botón "Vista previa" → tabla antes/después por curso con colores (cambia/sin cambios/error/advertencia) y detalle expandible (módulos afectados en acción 2). Botón "Ejecutar" → modal que pide tipear el número de cursos.
- **Pestaña Historial:** jobs con progreso (polling 2 s mientras `ejecutando`), botón Cancelar, ver log, descargar CSV, Revertir (abre preview de reversión).
- Sin frameworks; `fetch` + funciones por pestaña; manejar errores de API mostrando `detail`.
- **Terminado:** flujo completo manual contra FakeMoodle levantado en modo demo (ver T14) o contra Moodle real.

### T13. Plugin `local_masivo` (PHP, `moodle_plugin/masivo/`)
- `version.php`: `$plugin->component = 'local_masivo'; $plugin->version = 2026111800; $plugin->requires = 2023042400; /* 4.2 */ $plugin->maturity = MATURITY_STABLE; $plugin->release = '0.1.0';`
- `db/services.php`: tres funciones, `'type' => 'read'|'write'`, `'ajax' => false`, `'classname' => 'local_masivo\external\<clase>'`, `'methodname' => 'execute'`. Además un `$services['Masivo API'] = ['functions' => [...los 3 + estándar usados...], 'restrictedusers' => 0, 'enabled' => 1, 'shortname' => 'masivo_api']`. Funciones estándar a incluir: `core_webservice_get_site_info`, `core_course_get_categories`, `core_course_get_courses`, `core_course_get_courses_by_field`, `core_course_update_courses`.
- Cada clase extiende `\core_external\external_api` con `execute_parameters()`, `execute(...)`, `execute_returns()`; siempre `self::validate_parameters`, `self::validate_context($context)`, `require_capability`.
  1. `get_course_availability(int courseid)`: cap `moodle/course:manageactivities` en contexto curso. `get_fast_modinfo($courseid)`; devuelve `modules: [{cmid, name, modname, sectionnum, availability(raw|null)}]` (leer `$cm->availability`), `sections: [{id, section, name, availability}]` (de `$modinfo->get_section_info_all()`, `->availability`).
  2. `update_availability(int courseid, items: [{type: 'module'|'section', id, availability: string (vacío = null)}])`: caps `moodle/course:manageactivities` (módulos) y `moodle/course:update` (secciones). Verificar que cada id pertenece a `courseid`. Si no vacío: validar con `new \core_availability\tree(json_decode($json))` (try/catch → warning y saltar). `$DB->set_field('course_modules'|'course_sections', 'availability', $value, ['id'=>$id])`. Al final `rebuild_course_cache($courseid, true)`. Devuelve `{updated: int, warnings: [{item, message}]}`.
  3. `shift_course_dates(int courseid, int startdate, int enddate)`: caps `moodle/course:update` y `moodle/course:reset`. Construir `$data = (object)['id'=>$courseid, 'courseid'=>$courseid, 'reset_start_date'=>$startdate, 'reset_start_date_old'=>$course->startdate, 'reset_end_date'=>$enddate, 'reset_end_date_old'=>$course->enddate]` **sin ninguna otra clave reset_*** y llamar `reset_course_userdata($data)` (require `course/lib.php`). Devuelve `{timeshift, status: [{component, item, error}]}` desde el resultado. Documentar en el código que solo mueve fechas.
- `lang/en` y `lang/es`: `pluginname`.
- **Terminado:** `php -l` sin errores en todos los archivos (si PHP no está instalado localmente, dejarlo indicado), estructura válida de plugin local.

### T14. README, modo demo y criterios finales
- `README.md`: requisitos; instalación (`run.ps1`); `.env`; **guía del plugin**: (1) comprimir `moodle_plugin/masivo` como `masivo.zip` con carpeta raíz `masivo/` y subir en *Administración > Extensiones > Instalar complementos* (o copiar a `<moodle>/local/masivo`), (2) completar la actualización, (3) habilitar servicios web y protocolo REST, (4) verificar que el servicio "Masivo API" está activo, (5) crear token para el usuario gestor en ese servicio (*Administración > Servidor > Servicios web > Gestionar tokens*), (6) activar `allowcoursethemes` y confirmar `format_tiles` y `theme_boost_union` instalados; uso de cada acción; recomendación de probar primero en 1-2 cursos de prueba y con reversión; troubleshooting de errores comunes (`invalidtoken`, `accessexception`, `webservicesnotenabled`, función no en el servicio).
- Script opcional `backend/demo.py`: levanta la app usando `FakeMoodle` (sin red) para probar la UI.
- **Terminado:** todos los tests verdes; README permite instalar desde cero.

## 5. Criterios de aceptación
1. Con `.env` válido, `/api/salud` muestra sitio, usuario y si el plugin está.
2. Se puede crear, editar, aplicar y borrar una macro; persiste tras reiniciar.
3. Ninguna vista previa invoca funciones de escritura (test con `write_calls() == []`).
4. Ejecutar exige confirmación con el número exacto de cursos; un preview no se puede ejecutar dos veces ni tras 30 min.
5. Un error en un curso no detiene el job; todo queda en el log con antes/después; CSV descargable.
6. Acción 2 deja intactas las condiciones no-fecha (grupo, finalización, perfil, etc.) y respeta `showc`.
7. Acción 3 deja cursos en `tiles` + `boost_union`, o informa por curso por qué no.
8. Cada job `ok` es reversible.
9. El token no aparece en respuestas de la API, frontend ni logs.

## 6. Riesgos y pruebas
| Riesgo | Mitigación |
|---|---|
| `reset_course_userdata` con solo claves de fecha podría tocar algo más en algún módulo de terceros. | Probar en un curso copia; revisar log `status` devuelto; recomendar en README; dejar `mover_actividades` desactivado por default. |
| `reset_course_userdata` no mueve fechas de condiciones de availability tipo date. | Documentarlo; si se necesitan, combinar con acción 2 o futura acción "desplazar fechas de restricciones". |
| `forcetheme` ignorado si `allowcoursethemes` está desactivado. | Post-verificación y mensaje; checklist en README. |
| Cambiar a `tiles` puede alterar la presentación (secciones, imágenes). | Probar en 1 curso; reversión disponible. |
| Volumen grande de cursos / timeouts. | Lotes, pausa, una llamada por curso, timeout 60 s, límite `MAX_CURSOS_POR_JOB`. |
| Quitar date dentro de OR/negación cambia semántica. | Advertencia visible en preview. |
| Concurrencia (alguien edita en Moodle entre preview y ejecución). | Re-lectura y hash → `omitido`. |
| Versión de Moodle < 4.2 rompe el plugin (`\core_external`). | Confirmar versión (pregunta abierta); para 4.0/4.1 usar `external_api` de `lib/externallib.php`. |
| Cache de modinfo desactualizada tras escribir availability. | `rebuild_course_cache` en el plugin. |

Pruebas manuales en Moodle real (después de los tests): 1 curso de prueba por acción → verificar en la UI de Moodle → revertir → verificar.

## 7. Preguntas abiertas
1. Versión exacta de Moodle (para `requires` y API externa del plugin).
2. ¿`format_tiles` y `theme_boost_union` ya están instalados? ¿`allowcoursethemes` activo?
3. Acción 1: ¿mover fechas de actividades debe ser por desplazamiento proporcional al cambio de inicio (lo planificado) o también fijar fechas absolutas de actividades? ¿Se deben desplazar también las fechas de restricciones `date`?
4. ¿Hay opciones de formato Mosaicos específicas a fijar (`courseformatoptions`) o se usan los defaults del sitio?
5. Cantidad aproximada de cursos (para ajustar `BATCH_SIZE` y el límite).
