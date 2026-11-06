# 01 · Prompts para DeepSeek

> Copiá y pegá. Lo que está entre `<>` lo reemplazás vos.
> Regla de oro: **una tarea por conversación** (o por sesión). DeepSeek rinde mejor con contexto chico y un objetivo claro.
> Si tu harness lee `AGENTS.md` solo, igual dejá la primera línea de cada prompt: no hace daño.

---

## 1. Primera sesión (una sola vez)

```text
Sos el desarrollador principal de GymBrOS, un SaaS para gimnasios de Argentina.
Vas a construir la versión 1.0 siguiendo un paquete de instrucciones que ya está escrito y probado.

Las instrucciones están en: D:\Claude Code\GymBrOS\implementacion-v1\
(en la tarea T00 vas a copiar esa carpeta a gymbros\docs\implementacion-v1\ y AGENTS.md a la raíz de gymbros;
desde ese momento usá las copias del repo).

Antes de escribir código:
1. Leé AGENTS.md completo. Son reglas permanentes: si algo de una tarea las contradice, gana AGENTS.md.
2. Leé 00_LEEME.md y 04_PLAN_DE_TAREAS.md (solo la tabla resumen y la fase F0).
3. Respondeme en 10 líneas como máximo:
   - qué entendiste del producto;
   - las 5 reglas de seguridad que te parecen más importantes;
   - qué necesitás de mí para hacer T00, T01 y T02 (cuentas, Docker, etc.).
No empieces a programar hasta que te diga "dale".
```

## 2. Prompt de cada tarea (el que vas a usar siempre)

```text
Tarea: <T16 · Socios: lista, alta y ficha>.

1. Leé AGENTS.md y, de docs/implementacion-v1/, solo lo que la tarea indica en "Leer"
   y las secciones de 03_BASE_DE_DATOS_Y_RPC.md y 05_PANTALLAS_Y_FLUJOS.md que la tarea nombra.
2. Antes de tocar archivos, escribí un plan corto: archivos a crear o modificar, RPC y migraciones,
   tests que vas a agregar y qué podría romperse. Esperá mi "ok" si el plan toca migraciones ya
   aplicadas en staging, agrega dependencias o cambia algo de seguridad. Si no, seguí.
3. Implementá con el cambio más chico que cumpla TODOS los criterios de "Terminado cuando".
4. Corré: pnpm lint && pnpm typecheck && pnpm test, y si tocaste la base,
   pnpm db:reset && pnpm db:test && pnpm db:types.
   Si algo falla, arreglalo. No desactives tests ni reglas para que pase.
5. Commit en español con el formato de AGENTS.md §3.
6. Reporte final (máximo 15 líneas):
   - qué hiciste (archivos principales);
   - cómo lo probaste (comandos y resultados);
   - cada criterio de "Terminado cuando" con ✅ o ❌;
   - qué salteaste o no verificaste, y qué riesgo tengo que conocer.
```

## 3. Revisión después de cada tarea (pegalo en la misma conversación)

```text
Revisá tu propio cambio como un revisor exigente:
1. Seguridad: ¿alguna escritura sin RPC? ¿Alguna RPC sin assert_gym_role, sin validar parámetros,
   sin search_path = '' o sin auditar? ¿Algún dato personal en logs, errores, URLs o push?
   ¿Algún import de server/privileged fuera de lugar?
2. Aislamiento: ¿hay un test que pruebe que otro gimnasio NO puede leer ni escribir esto?
3. Dinero: ¿algún cálculo de montos en JavaScript? ¿Algún update o delete sobre tablas inmutables?
4. Sobrante: ¿hay código, opciones o abstracciones que la tarea no pidió? Borralos.
5. UI: ¿estados de carga, vacío y error? ¿Textos en voseo? ¿El semáforo con ícono y texto?
Listá lo que encontraste y arreglalo. Si no encontraste nada, decí "sin hallazgos" y por qué.
```

## 4. Cuando algo sale mal

**Se trabó o da vueltas:**

```text
Pará. Resumime en 5 líneas: qué intentaste, qué error exacto da (copialo), y dos hipótesis.
No cambies más código hasta que elijamos una.
```

**Quiere cambiar una regla o sumar una librería:**

```text
No. Releé AGENTS.md §5 y §6. Proponé cómo hacerlo con lo que ya está instalado
o con la plataforma (Postgres, Next.js, Web APIs). Si de verdad no se puede, explicame por qué en 3 líneas.
```

**Falla un test de acceso cruzado:**

```text
Esto es crítico. No toques el test. Mostrame la política RLS o la RPC involucrada,
explicá por qué deja pasar el acceso y proponé la corrección mínima. Agregá un test que lo cubra.
```

**Hay que corregir una migración ya aplicada en staging o producción:**

```text
No edites la migración vieja. Creá una migración nueva que corrija (create or replace / alter),
con su test, y explicá cómo impacta en los datos que ya existen.
```

## 5. Cierre de fase (al terminar F0, F1, F2 y el pre-piloto)

```text
Terminamos la fase <F1>. Hacé un cierre:
1. Corré todo: lint, typecheck, test, db:reset, db:test, build y (si ya existen) los e2e. Pegá el resumen.
2. Recorré la lista de tareas de la fase y marcá ✅ o ❌ cada criterio de "Terminado cuando".
3. Buscá en el código: "atajo:", "TODO", "FIXME", "console.log" y "any". Listalos con archivo:línea.
4. Revisá que ninguna función admin_* toque tablas del dinero de los socios.
5. Escribí docs/cambios/<fase>.md: qué se construyó, decisiones tomadas, deuda pendiente y riesgos.
```

## 6. Para pedir algo que no está en el plan

```text
Quiero agregar: <descripción>.
Antes de programar: decime en qué tarea o fase encaja, qué tablas, RPC y pantallas toca,
qué riesgo de seguridad tiene y si choca con alguna decisión de docs/ (WhatsApp, cobros, Admin sin dinero de socios).
Proponé la versión más chica que sirva. No programes hasta que te diga "dale".
```
