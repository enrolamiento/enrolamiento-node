# Desarrollo

Cómo trabajar en este repositorio. Para publicar una versión, vea [RELEASING.md](RELEASING.md).

```sh
npm ci --ignore-scripts   # instala las dependencias de desarrollo, sin scripts de instalación
npm test                  # pruebas unitarias
npm run typecheck         # tipos del código, de las pruebas y de los scripts
npm run test:smoke        # cada método contra Prism, que sirve el contrato de ejemplo
npm run test:package      # el paquete empaquetado y los bloques de código de README.md y docs/*.md
npm run check:package     # publint --strict y attw --profile esm-only
ENROLAMIENTO_VECTORES=../sdk-conformance/vectors npm run test:conformance  # vectores de enrolamiento/sdk-conformance
npm run contract:pull     # baja el contrato publicado a contract/openapi.json
npm run generate          # regenera src/generated y los ejemplos del humo desde el contrato
npm run respaldo:armar    # rearma assets/respaldo-de-ejemplo.zip, el respaldo que entrega `webhooks enviar`
npm run respaldo:armar -- --todos  # además, uno por RUT sintético en assets/respaldos-de-ejemplo/
npm run preparar -- X.Y.Z  # prepara una versión: el paso 1 de RELEASING.md
```

## El CHANGELOG

`CHANGELOG.md` siempre tiene arriba una sección `## Sin publicar`: cada cambio que note quien usa el paquete agrega
ahí su entrada, en el mismo commit. Entre versiones puede estar vacía. Al preparar una versión,
`npm run preparar -- X.Y.Z` la fecha como `## X.Y.Z - AAAA-MM-DD` y deja otra `## Sin publicar` vacía arriba.

## La documentación

El `README.md` es corto: va en el paquete y npmjs.com lo muestra. La referencia está en `docs/`, que no viaja en
el paquete; por eso el README la enlaza con direcciones absolutas de GitHub, y entre páginas de `docs/` los enlaces
son relativos. `npm run test:package` compila cada bloque `ts` y `js` del README y de `docs/*.md` contra los tipos
del paquete (un bloque incompleto a propósito lleva `<!-- no-check -->` en la línea anterior), comprueba que cada
método nombrado exista y que el README no pase de 250 líneas.

## Los respaldos de ejemplo

`respaldo:armar -- --todos` escribe, además del respaldo de siempre, el mismo respaldo con cada RUT sintético que
la API acepta en una sesión de prueba (`11111111-1`, `44444444-4` a `99999999-9` y `12345678-5`), en
`assets/respaldos-de-ejemplo/mipyme-backup-<RUT>.zip`: la empresa cambia de RUT en todo (la carpeta, los nombres,
los JSON, los XML y los PDF). Esos archivos quedan en el repositorio y no viajan en el paquete publicado: el
paquete trae solo `assets/respaldo-de-ejemplo.zip`. Desde código, `armar({ rut })` del mismo script devuelve los
bytes de uno.

## El código generado

`src/generated/**` y `contract/openapi.json` no se editan a mano: salen de `npm run contract:pull` y
`npm run generate`, y la integración continua falla si regenerar produce un diff. Cuando el contrato cambia,
corra los dos, revise el diff y publique una versión con su entrada en `CHANGELOG.md`.

## Prism y `overrides`

`@stoplight/prism-cli` está fijado en 5.14.2 y sus paquetes internos (`@stoplight/prism-core`,
`@stoplight/prism-http` y `@stoplight/prism-http-server`) en `overrides`: sin eso, npm resuelve versiones que
exigen Node 24.18 o posterior, y `npm ci` en Node 22 imprime advertencias `EBADENGINE`. `overrides` rige solo en
este repositorio, no en quien instala el paquete.

## Dependencias retenidas

`.github/dependabot.yml` excluye estas subidas. Cuando se cumpla la condición, quite la exclusión del archivo y la
fila de esta tabla en el mismo cambio.

| Paquete | Se queda en | Motivo | Se levanta cuando |
|---|---|---|---|
| `typescript` | 5.x | `openapi-typescript` 7 declara `typescript` `^5.x` como peer: con un major, `npm ci` falla con `ERESOLVE`. | Una versión de `openapi-typescript` acepte ese major. |
| `@types/node` | 22.x | Los tipos siguen al piso de `engines.node` (`>=22.12`): con un major más nuevo, el código compilaría contra APIs que Node 22 no tiene. | Suba el piso de `engines.node`; entonces se retiene en el major del piso nuevo. |
| `@stoplight/prism-*` | 5.14.2 y los `overrides` | Ver «Prism y `overrides`». | El piso de `engines.node` llegue a 24.18, o Prism vuelva a funcionar en Node 22. |

## Pruebas de mutación

`src/json.ts` (la lectura tolerante del JSON, U3) tiene pruebas de mutación con Stryker: el flujo `Mutation`
corre en cada pull request que toca ese archivo, sus pruebas (`test/json.test.ts` y las de conformidad), la
configuración (`stryker.config.mjs`, `vitest.stryker.config.mjs`), `package-lock.json` o el propio flujo, y a mano desde **Actions**,
con otro umbral en `umbral`. Corta si el puntaje de mutación baja de 90; el puntaje queda en el resumen del job.

```sh
ENROLAMIENTO_VECTORES=../sdk-conformance/vectors npx stryker run   # reporte en reports/mutation/
UMBRAL_DE_MUTACION=95 npx stryker run                               # otro umbral (entero de 0 a 100)
```

Sin `ENROLAMIENTO_VECTORES` las pruebas de conformidad se saltan y el puntaje puede bajar. Las de rendimiento de
`test/json.test.ts` no corren bajo Stryker: la instrumentación cambia los tiempos. Un mutante que sobrevive se mata
con una prueba; no se excluye para llegar al número, salvo que sea equivalente y lo diga un comentario.

Stryker 10.1.1 fija `minimatch` ~10.2 y, por `typed-rest-client`, `qs` 6.15.1, las dos con avisos de seguridad sin
corrección en esas líneas. `overrides` las lleva a `minimatch` 11.0.12 (solo dentro de `@stryker-mutator/core`) y a
`qs` 6.17.1. Se quitan cuando Stryker publique una versión que ya las traiga; al subir Stryker, se comprueba que el
puntaje no cambie.

## La integración continua

Los pasos de verificación están una sola vez, en `.github/workflows/verify.yml`, un flujo reutilizable
(`workflow_call`) que recibe la versión de Node. `ci.yml` lo llama en cada push y pull request, una vez por cada
versión de su matriz (22.12.0, el piso de `engines.node`, 22, 24 y 26); el humo, las comprobaciones del paquete y
la conformidad corren solo en Node 22. Un paso nuevo de verificación va en `verify.yml`, no en `ci.yml`.

## Flujos programados

El flujo semanal `Contract drift` compara el contrato publicado con la copia del repositorio. GitHub desactiva los
flujos programados de un repositorio público sin actividad durante 60 días: si eso pasa, reactívelo en la pestaña
**Actions**.
