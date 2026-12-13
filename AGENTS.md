# Guía para agentes: todo el repositorio

Punto de entrada para cualquier agente (Codex, Claude Code u otro) que continúe este trabajo.
Léela completa antes de empezar. Idioma de trabajo: **español** (código, comentarios, mensajes de
commit en el estilo que ya usa cada proyecto y respuestas al dueño).

## 1. Qué hay aquí

El repositorio contiene **dos proyectos independientes** que no comparten código ni dependencias:

| Proyecto | Carpeta | Qué es | Tecnología | Guía detallada |
| --- | --- | --- | --- | --- |
| **Fibonacci** | `fibonacci/`, `tests/`, `scripts/`, `deploy/`, `docs/` y los archivos de la raíz | Agente personal de IA reversible («el agente que puedes deshacer»), v0.7.0 | Python 3.11+, cero dependencias en ejecución | Esta guía (§3), `CODEX.md`, `RELEASE.md`, `CONTRIBUTING.md`, `docs/ARQUITECTURA.md` |
| **AR Ciosa** | `ar-catalog/` | Web de realidad aumentada para Ciosa: catálogo de autopartes, cable THW y pedidos del WMS acomodados en tarimas | HTML + JS estático, Node 22 para herramientas, Blender opcional | `ar-catalog/AGENTS.md` |

Trabaja en uno a la vez. No mezcles dependencias: Fibonacci no debe ganar dependencias de
ejecución, y `ar-catalog/` debe poder moverse a su propio repositorio tal cual.

## 2. Estado de git

- Remoto: `https://github.com/desarrolladorgarza-pixel/fibonacci` (público).
- **No existe rama `main`.** La rama por defecto en GitHub es `claude/fibonacci-release-md-uprfrz`
  y contiene solo Fibonacci.
- La rama `claude/quirky-allen-s6z4n8` parte de la anterior y agrega todo `ar-catalog/` y estas
  guías. **Es la más completa: continúa desde ella.** No está fusionada ni tiene pull request.
- Decisión pendiente del dueño (pregúntale, no la tomes solo): crear `main` y fusionar, o
  separar `ar-catalog/` en un repositorio propio. El repositorio es público y `ar-catalog/`
  incluye un Excel de pedidos y logotipos de Ciosa; conviene que el dueño confirme si eso debe
  seguir en un repositorio público.
- No abras pull requests, no fuerces push y no publiques (GitHub release, PyPI) sin que el
  dueño lo pida de forma explícita.

## 3. Proyecto Fibonacci (Python)

### Arranque

```bash
python3 -m venv .venv && . .venv/bin/activate
pip install -e ".[dev,crypto]"
make check            # ruff + pytest
make cov              # cobertura
make preflight        # la compuerta previa a publicar (nueve verificaciones)
```

### Estado verificado (2026-12-13, Linux, Python 3.13)

- `pytest tests/`: **425 pruebas, todas en verde** (≈ 31 s).
- `pytest -m acceptance`: **36 en verde** (cada una comprueba una promesa del README).
- Cobertura: **80 %** en total. `ruff check fibonacci/ tests/`: limpio.
- `CODEX.md` y `CONTRIBUTING.md` todavía dicen «220 pruebas» y «~60 %»: están desactualizados.
  El encargo de cobertura de `CODEX.md` §3 ya está cumplido en lo esencial (`cli.py` 76 %,
  `mesh/` 79–97 %, `surfaces/live.py` 72 %). Al tocar esos documentos, corrige las cifras.
- Durante las pruebas se observaron intentos de conexión a `openrouter.ai` y `api.deepseek.com`
  (bloqueados por la red del entorno; las pruebas pasan igual). El proyecto exige que ninguna
  prueba dependa de red: **localiza qué prueba o comando los provoca** (candidato: `fib doctor`)
  y aíslalo. No se llegó a investigar.
- No se corrió `make preflight` ni el CI en esta revisión.

### Módulos con menos cobertura (siguiente trabajo de pruebas)

| Módulo | Cobertura |
| --- | --- |
| `fibonacci/tools_control.py` | 45 % |
| `fibonacci/platform.py` | 48 % |
| `fibonacci/control.py` | 54 % |
| `fibonacci/tools_api.py` | 69 % |
| `fibonacci/store.py` | 71 % |
| `fibonacci/surfaces/live.py` | 72 % |

### Reglas que no se negocian (vienen de `CONTRIBUTING.md`, `CODEX.md` y `RELEASE.md`)

1. **Una herramienta mutante no se registra sin declarar su inverso** (`undo`). Lo irreversible
   se marca `reversible=False` y siempre pide confirmación. No finjas reversibilidad.
2. **Cero dependencias en tiempo de ejecución.** `cryptography` es la única excepción, opcional.
3. Ninguna prueba toca red externa, el home real ni requiere un modelo vivo. Usa las fixtures
   de `tests/conftest.py` (`isolate`, `fake_model`, `agent`, `journal`, `http_server`…).
4. Si encuentras un bug al escribir pruebas: arréglalo, añade la prueba y anótalo en
   `CHANGELOG.md`. **Nunca ajustes una aserción a lo que hace el código.**
5. Si una prueba de aceptación no puede pasar, se quita la promesa del README; no se suaviza
   la prueba. No suavices tampoco `README.md` ni `SECURITY.md`: documentan límites reales.
6. Cambios al modelo de autorización, al journal o a cualquier compuerta de seguridad: primero
   consulta al dueño.
7. No inventes credenciales ni tokens. No quites la atribución de `NOTICE`.
8. Nombres de prueba en español y descriptivos; una aserción conceptual por prueba.

### Pendientes de Fibonacci, en orden

1. Averiguar y aislar los intentos de red de la suite (ver arriba).
2. Subir la cobertura de los módulos de la tabla, empezando por `tools_control.py`, `platform.py`
   y `control.py`.
3. Poner al día las cifras de `CODEX.md`, `CONTRIBUTING.md` y `README.md` (pruebas y cobertura).
4. `make preflight` en verde. Si falla, la tabla de `RELEASE.md` §2 dice qué hacer en cada caso.
5. Funcionalidad pendiente de `CODEX.md` §4: snapshots incrementales del journal (hoy copia el
   archivo entero en cada escritura).
6. Publicación (`RELEASE.md` §3): **solo si el dueño la pide**. `RELEASE.md` nombra como destino
   `Chronoshg/fibonacci` mientras que el remoto actual es `desarrolladorgarza-pixel/fibonacci`;
   confirma el destino con el dueño antes de ejecutar `scripts/publish.sh`.
7. Documentación en inglés (el README la anuncia como parte del roadmap).

## 4. Proyecto AR Ciosa

Todo está en `ar-catalog/AGENTS.md`: arranque, arquitectura de las tres piezas, decisiones,
qué está probado, límites y la lista de pendientes en orden. Resumen para orientarse:

```bash
cd ar-catalog && npm ci && npm run serve     # http://localhost:8080  y  /wms/
```

- Las tres piezas funcionan y están probadas en navegador sin ventana.
- **Lo primero que falta: validar la realidad aumentada con cámara en teléfonos reales.** Nadie
  la ha visto funcionar todavía.

## 5. Cómo trabajar

1. Antes de cambiar nada, corre la línea base del proyecto que vayas a tocar (`make check` o
   `npm run wms:packing && npm run wms:test`). Si algo falla de entrada, detente y repórtalo.
2. Cambios pequeños, un commit por cambio coherente, con las pruebas corridas antes de cada uno.
3. Di siempre qué probaste y qué no. No declares probado algo que no viste funcionar (en
   especial la AR con cámara y cualquier cosa contra un modelo de lenguaje vivo).
4. Lo que sea decisión del dueño (publicar, fusionar ramas, cambiar seguridad, hosting, datos
   reales del WMS) se pregunta; lo demás se resuelve y se informa.
5. Trata como privados los datos del dueño y de Ciosa: no los envíes a servicios externos.

## 6. Encargo para arrancar

Copia esto como primera instrucción al agente:

> Lee `AGENTS.md` y `ar-catalog/AGENTS.md` completos. Corre la línea base de los dos proyectos y
> dime si todo sigue en verde. Después continúa con los pendientes en el orden en que están
> escritos (§3 de `AGENTS.md` para Fibonacci y §7 de `ar-catalog/AGENTS.md` para AR Ciosa),
> empezando por AR Ciosa, que es la línea activa. Pregúntame solo las decisiones marcadas como
> del dueño; en lo demás avanza y repórtame qué hiciste, qué probaste y qué no.
