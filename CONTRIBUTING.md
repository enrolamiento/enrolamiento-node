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
```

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

## Flujos programados

El flujo semanal `Contract drift` compara el contrato publicado con la copia del repositorio. GitHub desactiva los
flujos programados de un repositorio público sin actividad durante 60 días: si eso pasa, reactívelo en la pestaña
**Actions**.
