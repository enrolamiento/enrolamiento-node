# Registro de cambios

Todos los cambios relevantes de este paquete se anotan aquí. El formato sigue
[Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/) y las versiones siguen
[Versionado Semántico](https://semver.org/lang/es/).

## Sin publicar

## 0.13.0 - 2026-12-30

Generada de la versión **1.24.0** del contrato OpenAPI de la API de Enrolamiento (la 0.12.0, de la 1.23.0). Los
mismos métodos y parámetros que la 0.12.0.

### Agregado

- El código `ALTA_EN_CURSO` de `certificaciones.v1.crear` y `certificaciones.v2.crear` (contrato 1.24.0), con HTTP
  429: ya hay otro `crear` en curso para el mismo RUT. Llega como `ErrorDeNegocio`. El SDK **lo reintenta solo**,
  tras los segundos de `Retry-After` (hoy 30), porque ese pedido no se ejecutó.

### Cambiado

- Dos `crear` simultáneos del mismo RUT ya no crean dos certificaciones (contrato 1.24.0): la API los atiende de a
  uno, y el segundo espera al primero hasta 90 segundos. Esa espera puede pasar de los 60 segundos en que la capa de
  entrada corta el pedido: entonces llega `ErrorDeTiempoAgotado`, que el SDK **no reintenta** en `crear`. Repita el
  mismo `crear` pasados 30 segundos: si la certificación ya está en curso en su cuenta, la API la devuelve sin crear
  otra.
- `certificaciones.v2.crear` devuelve la certificación en curso de su cuenta, del mismo tipo (DTE o boleta), sin
  validar el certificado ni los sets del pedido (contrato 1.24.0).

## 0.12.0 - 2026-12-16

Generada de la versión **1.23.0** del contrato OpenAPI de la API de Enrolamiento (la 0.11.2, de la 1.21.2). Los
mismos métodos, tipos y parámetros que la 0.11.2.

### Agregado

- El código `AUT_TIPO_DOCUMENTO_DENEGADO` de `caf.descargar` (contrato 1.23.0): el SII no tiene habilitado ese tipo
  de documento para la empresa. Llega como `ErrorDeNegocio`, con `reintentable` en `"no"`: no lo repita, la empresa
  tiene que revisarlo en el SII. Hasta la API anterior, ese caso llegaba como `UKN`.

### Cambiado

- `caf.anulacionMasivaAnular` (contrato 1.23.0): cuando falla la conexión con el SII, llega el código de esa falla
  (`CNX_HTTP_ERROR_CLOSED`, `CNX_HTTP_ERROR_TIMEOUT`, `CNX_HTTP_ERROR_SSLTLS`, `CNX_HTTP_ERROR_REMOTE` o
  `CNX_HTTP_ERROR_500`), con `reintentable` en `"si"`, en vez de `UKN`. El SDK **no lo reintenta solo**, porque la
  anulación es irreversible y pudo haberse hecho antes del corte: vuelva a listar los folios con
  `caf.anulacionMasivaListar` antes de repetirla.
- El contrato dice ahora el origen de cada código de error (plataforma, SII, cliente o indeterminado), en la guía de
  errores de la documentación (contrato 1.22.0). No viaja en la respuesta ni cambia el SDK.

## 0.11.2 - 2026-12-14

Generada de la versión **1.21.2** del contrato OpenAPI de la API de Enrolamiento (la 0.11.1, de la 1.21.1).

### Cambiado

- Contrato 1.21.2, solo texto: la documentación de los tipos generados de `portabilidad.sesiones` anota un requisito
  más de las sesiones reales, **que todavía no se exige**: el plan de Portabilidad vigente, que se contrata en Mi
  plan. Cuando se exija, sin el plan saldrá el `403` `FUNCION_NO_CONTRATADA` de siempre, con la función
  `portabilidad` en el mensaje (no se reintenta), y si la API no puede verificarlo, el `503`
  `FUNCION_NO_VERIFICABLE` (reintentable). No lo piden las sesiones de prueba ni `portabilidad.estado`. Sin
  cambios en la API del SDK: hoy la operación responde como hasta ahora.

## 0.11.1 - 2026-12-13

Generada de la versión **1.21.1** del contrato OpenAPI de la API de Enrolamiento (la 0.11.0, de la 1.21.0).

### Cambiado

- Contrato 1.21.1: el parámetro `rut` de `portabilidad.estado` trae un ejemplo (`11111111-1`), que se ve en la
  documentación de los tipos generados. Los demás cambios del contrato son de texto. Sin cambios en la API del SDK.
  El contrato sigue marcando `rut` como opcional, pero la operación lo exige: sin él responde el error
  `ERROR_GENERAL` de RUT. Páselo siempre.

## 0.11.0 - 2026-12-13

Generada de la versión **1.21.0** del contrato OpenAPI de la API de Enrolamiento (la 0.10.0, de la 1.20.0).

### Agregado

- `portabilidad.estado({ rut })` (contrato 1.21.0, `GET /v1/portabilidad/estado`): en qué va la portabilidad de una
  empresa, por RUT, lo mismo que le muestra el widget, con o sin el widget abierto. Devuelve `paso`, `pantalla`,
  `etapas`, `accion`, `avance` (la copia de los documentos desde el SII, cuando `pantalla` es `'respaldando'`),
  `finalizada`, `resolucion`, `resumen`, `siguiente_consulta_en` (cuántos segundos esperar antes de volver a
  consultar) y `actualizado`; el tipo es `RespuestaDe<'portabilidad_v1_estado'>`. Solo lee: no crea sesiones ni
  consulta al SII. `FUNCION_NO_VERIFICABLE` se reintenta solo, respetando `Retry-After`; `FUNCION_NO_CONTRATADA` y
  `PRODUCCION_NO_HABILITADA` (403) nunca, y `ERROR_GENERAL` (sin `rut` o con uno inválido) tampoco: corrija el RUT.
  El contrato no marca `rut` como obligatorio y el SDK no lo exige, pero páselo siempre. Ver
  [Uso avanzado](https://github.com/enrolamiento/enrolamiento-node/blob/main/docs/avanzado.md#el-estado-de-la-portabilidad).

## 0.10.0 - 2026-12-11

Generada de la versión **1.20.0** del contrato OpenAPI de la API de Enrolamiento (la 0.9.0, de la 1.19.0).

### Agregado

- El código `SII_TIMBRAJE_NO_DISPONIBLE` de `caf.descargar` (contrato 1.20.0): el SII no pudo completar la solicitud
  de timbraje, con su página «No ha sido posible completar su solicitud. Inténtelo más tarde» o con la página de la
  solicitud incompleta. Llega como `ErrorDeNegocio` con su `codigo` y `reintentable` en `'si'`. El SDK no lo
  reintenta solo, porque `caf.descargar` nunca se repite sin que usted lo decida: espere los segundos de `Retry-After`
  (en `cabeceras`) y repita, con espera creciente. El mensaje trae el código que el SII pide informar a su Mesa de
  Ayuda, si la página lo trae. Hasta la API anterior, ese caso llegaba como `UKN`.
- El código `AUT_FOLIOS_SUFICIENTES` de `caf.descargar` (contrato 1.20.0): el SII no autoriza timbrar más folios de
  ese tipo porque la empresa tiene folios suficientes sin usar. Llega como `ErrorDeNegocio`, con `reintentable` en
  `'no'`, y el SDK no lo reintenta. Hasta la API anterior, ese caso llegaba como `AUT_DOCTYPE_NOT_AUTHORIZED`.

## 0.9.0 - 2026-12-10

Las conductas que fijan las pautas comunes de los SDK oficiales con los vectores `vectors-v4`
([GUIDELINES.md](https://github.com/enrolamiento/sdk-conformance/blob/vectors-v4/GUIDELINES.md)), iguales en todos los SDK.

### Cambiado

- **El `User-Agent` de `cabeceras` ya no reemplaza el del SDK**: va detrás, separado por un espacio
  (`enrolamiento-node/<VERSION> mi-erp/2.3`), sin el espacio ni los tabuladores de los extremos; vacío, no agrega
  nada. Hasta la 0.8.0 lo reemplazaba. Sección 11 de las pautas.
- **`null` es un valor ausente en la query, en las cabeceras y en `ambiente`.** Un parámetro de cabecera en `null`
  (`consultarSii: null`) y una de las `cabeceras` en `null` no se envían; hasta la 0.8.0 lanzaban
  `ErrorDeConfiguracion`. Un `ambiente: null`, en la llamada o en el cliente, toma el otro o, si no hay, lanza el
  `ErrorDeConfiguracion` de siempre por falta de ambiente; hasta la 0.8.0 lanzaba por un valor inválido. Nunca sale un
  pedido sin ambiente. En el cuerpo, `null` sigue yendo como `null`, y una clave desconocida en `null` sigue siendo un
  error. Sección 3 de las pautas, «Ausente y nulo».
- **`webhooks.verificar` rechaza una fecha que no está en el calendario**: el 30 de febrero, el 29 de febrero de un
  año que no es bisiesto, el 31 de noviembre, las `24:00`. Hasta la 0.8.0, `Date.parse` la corría a otra (el 30 de
  febrero, al 2 de marzo) y la entrega pasaba si esa caía en la ventana. Sección 7 de las pautas.
- **`webhooks.verificar` rechaza un surrogate escapado sin pareja** (`"\ud800"`) en cualquier parte del cuerpo, con
  `ErrorDeFirma`, como ya rechazaba un byte que no es UTF-8 válido. Hasta la 0.8.0 lo devolvía crudo en el evento. Un
  par válido y `"\\ud800"` (la barra escapada) no cambian. Sección 7 de las pautas.

### Repositorio

- El ejecutor de conformidad lee el formato 2 de `parametros.json` (las `cabeceras` de las opciones,
  `queryCodificada` y `userAgentDelIntegrador`) y el formato 3 de `reintentos.json` (`sinDatos`), y compara la query
  sin decodificar y el `User-Agent`. La CI lo corre contra un commit de la rama `vectors-v4` de sdk-conformance, hasta
  que exista la etiqueta.
- `npm run preparar -- X.Y.Z` prepara una versión: sube la versión en `package.json`, `package-lock.json` y
  `src/version.ts`, pone la fecha en la sección de lo pendiente del CHANGELOG y deja otra vacía arriba. No cambia el paquete.

## 0.8.0 - 2026-12-09

### Cambiado

- **Un surrogate escapado sin pareja se lee como U+FFFD.** En un texto o una clave del JSON de una respuesta 2xx, cada
  escape `\uD800`–`\uDFFF` sin pareja (`"\ud800"`, un bajo suelto, un par invertido, un alto al final) llega como
  U+FFFD; hasta la 0.7.0 llegaba crudo, como un texto mal formado que, por ejemplo, `encodeURIComponent` rechaza. Un
  par alto y bajo (`"\ud83d\ude00"`) sigue siendo su carácter, y `"\\ud800"` (la barra escapada) sigue siendo el
  texto literal `\ud800`. Lo mismo en el `Message` de `ErrorDeFramework` y de `ErrorDeAutenticacion`. Nunca vuelve
  error una respuesta que era éxito ni cambia la familia de un error, y `cuerpo` sigue trayendo el cuerpo tal como
  llegó. Es la regla U3 de la sección 5 de las pautas de
  [enrolamiento/sdk-conformance](https://github.com/enrolamiento/sdk-conformance/blob/main/GUIDELINES.md), la misma
  para todos los SDK oficiales.

### Repositorio

- El ejecutor de conformidad lee el formato 2 de los vectores (`cuerpoBase64` y `esperado.datos`), rechaza una
  `version` o una clave que no conoce, y corre el corpus de UTF-8 (`utf8-corpus.json`) contra el decodificador del
  SDK. La CI lo corre contra un commit de `main` de sdk-conformance, hasta que exista la etiqueta `vectors-v3`.
- Pruebas de propiedades con [fast-check](https://fast-check.dev), fijado como dependencia de desarrollo. No cambia
  el paquete.

## 0.7.0 - 2026-12-06

### Cambiado

- **Un 2xx cuyo cuerpo no es JSON pasa de éxito a error.** Hasta la 0.6.1, el método resolvía con el texto del
  cuerpo: la página HTML de un firewall o de un proxy llegada con status 200 se entregaba como si fueran los datos,
  por ejemplo en lugar de un CAF. Ahora lanza `ErrorDeApi`, la clase base (`name` igual a `'ErrorDeApi'`), con el
  `status` 2xx recibido, `codigo`, `subcodigo` y `reintentable` en `null`, y la respuesta completa en `cabeceras` y
  `cuerpo`. Nunca se reintenta, en ninguna operación: la operación pudo realizarse. Un JSON escalar (`"texto"`,
  `true`, `42`, `null`) sigue siendo éxito. Un cuerpo vacío o con solo un BOM sigue resolviendo con `undefined`, y
  ahora también uno con solo blanco de JSON (espacio, `\t`, `\n`, `\r`), que antes resolvía con ese texto. Se
  ignora un BOM al comienzo, uno solo.
- **`mensaje` nunca trae HTML.** Si el texto que iba a quedar en `mensaje` es HTML o XML, en su lugar va un texto
  fijo: `El mensaje del error viene en HTML y no se muestra aquí; la respuesta completa está en el error.` si la API
  lo escribió (con código, o en el `Message` de `ErrorDeFramework`), y `La API respondió con una página HTML y no con
  un error de la API; puede venir de un intermediario, como un firewall o un proxy.` en un `ErrorDeNegocio` sin
  código. El 409 sin código y el 401 usan su texto por omisión de siempre, y el 504 sin código no cambia. El HTML
  sigue entero en `cuerpo`.
- **La clasificación de errores recorta otro blanco.** En `X-Codigo-Error`, en `X-Reintentable`, en el cuerpo y en
  la revisión de un mensaje vacío, el blanco es ahora el espacio, `\t`, `\n`, `\r`, `\v`, `\f`, NUL, U+00A0 y el
  BOM, y ningún otro carácter. Antes era el `trim()` de JavaScript: NUL no se recortaba, y U+2003, U+2028 y los demás
  espacios de Unicode sí. Un cuerpo de solo U+2003, por ejemplo, ya no da el mensaje por omisión: es el mensaje.
- **El cuerpo de la respuesta se lee con su BOM.** `cuerpo` conserva un BOM al comienzo, que antes se perdía. En un
  error, un cuerpo que empieza con BOM ya no se lee como `CODIGO:…` ni como JSON con `Message`; en un 2xx, el BOM
  se ignora como antes.
- **El cuerpo se lee como bytes, con `arrayBuffer()`.** Un `fetch` propio cuya `Response` no tiene `arrayBuffer()`
  ahora falla con `ErrorDeConexion`; antes bastaba con `text()`.

Las reglas son las de la sección 5 de las pautas de
[enrolamiento/sdk-conformance](https://github.com/enrolamiento/sdk-conformance/blob/main/GUIDELINES.md), las mismas
para todos los SDK oficiales.

### Repositorio

- El SDK pasa los vectores de conformidad `vectors-v1` de
  [enrolamiento/sdk-conformance](https://github.com/enrolamiento/sdk-conformance), los mismos que correrán los
  demás SDK oficiales; la CI los corre en cada cambio (`npm run test:conformance`). No cambia el paquete.

## 0.6.1 - 2026-12-02

### Cambiado

- «Soporte» en el README: las dudas de integración van a las
  [Discussions](https://github.com/orgs/enrolamiento/discussions) de la organización y los errores del SDK a un issue,
  con un formulario que pide la versión del SDK, la de Node, la operación y el código de error. Lo de la cuenta sigue
  en soporte@enrolamiento.cl y las vulnerabilidades se reportan en privado. El código no cambia.

## 0.6.0 - 2026-12-02

### Agregado

- `URL_DEL_SANDBOX` (`https://sandbox.enrolamiento.cl`), para pasar como `urlBase` y probar el SDK sin cuenta. El
  sandbox responde los ejemplos del contrato, sin estado, y acepta cualquier credencial Basic bien formada; nunca
  devuelve datos reales.

## 0.5.0 - 2026-11-30

### Agregado

- `--env-file <ruta>` en todos los comandos de `enrolamiento`, en cualquier posición y también como
  `--env-file=<ruta>`: lee las variables de un archivo `.env`, en el formato de `node --env-file`, sin pisar las
  que ya están en el entorno. Reemplaza a `node --env-file=.env node_modules/enrolamiento/dist/cli.js`: ahora basta
  `npx enrolamiento --env-file .env doctor`.
- `enrolamiento doctor`, cuando faltan las credenciales, dice dónde están (**Mi cuenta › API**) y cómo cargarlas
  con `--env-file .env`.
- Un comando mal escrito sugiere el más parecido: `enrolamiento doctr` responde `¿Quiso decir «doctor»?`. Como
  hasta ahora, lo escrito se repite solo si tiene forma de nombre de comando.

### Cambiado

- El README es corto: instalación, primera llamada (`certificaciones.v1.stats`), `ambiente`, errores, un receptor
  de webhooks y el CLI. La referencia completa pasó a `docs/` en el repositorio (errores y reintentos, webhooks,
  línea de comandos y uso avanzado), y lo del mantenedor a `CONTRIBUTING.md` y `RELEASING.md`.

## 0.4.1 - 2026-11-30

### Corregido

- `enrolamiento doctor`, ante un 401, y el README mandan a buscar la APIKey en **Mi cuenta › API**, como dice hoy
  el portal del cliente (la pestaña API del grupo Integración). Decían «Mi Cuenta, pestaña Integración» y «Mis
  Datos», nombres que el portal ya no muestra.

## 0.4.0 - 2026-11-28

Generada de la versión **1.19.0** del contrato OpenAPI de la API de Enrolamiento (la 0.3.0, de la 1.15.0).

### Agregado

- `prueba?: true` en `EventoCertificacionFinalizada` y `EventoRespaldoFinalizado`: un aviso de prueba (pedido desde
  el portal o de una sesión de prueba del widget) trae `"prueba": true` como segunda clave, justo después de
  `evento`, y va firmado igual que los reales; `webhooks.verificar` lo devuelve tal cual. Un aviso real no trae la
  clave.
- Los códigos `PORTABILIDAD_NO_HABILITADA` y `PRODUCCION_NO_HABILITADA` de `portabilidad.sesiones` (contrato
  1.19.0): 403, no reintentables. Llegan como `ErrorDeNegocio` con su `codigo`, `reintentable` en `'no'` y su
  `urlDeAyuda`, y el SDK no los reintenta.
- `representantes` en `empresas.datos` (contrato 1.18.0): con `true`, la respuesta trae `RepresentantesLegales` y
  `FormaActuacionRepresentantes`. Y en los tipos de la respuesta, `NumeroResolucionHomo` y `FechaResolucionHomo`
  (contrato 1.16.0).

### Cambiado

- `enrolamiento webhooks enviar` marca su aviso con `"prueba": true` como segunda clave, igual que los avisos de
  prueba de Enrolamiento. La firma la cubre.
- **Cambio incompatible: `certificados.validar` recibe `ambiente`** (contrato 1.17.0), y el SDK lo exige como en
  las demás operaciones que lo reciben: sin `ambiente` en la llamada ni en el cliente lanza `ErrorDeConfiguracion`
  sin enviar el pedido. Con la 0.3.0, `validar` validaba siempre contra certificación; ahora el SDK le pasa el
  `ambiente` del cliente, así que un cliente creado con `ambiente: Ambiente.Produccion` valida contra producción, y
  ahí `actualizar: true` responde `DATOS_INVALIDOS`. Para validar como antes, mande
  `ambiente: Ambiente.Homologacion` en la llamada.
- `portabilidad.sesiones` de una cuenta que no puede crear la sesión que pide responde 403 con uno de los dos
  códigos nuevos, ya no 404 sin cuerpo. El 404 sin cuerpo queda solo para el widget apagado en el servidor.

### Repositorio

- `npm run respaldo:armar -- --todos` arma, además del respaldo de siempre, uno por cada RUT sintético que la API
  acepta en una sesión de prueba, en `assets/respaldos-de-ejemplo/`, y `armar({ rut })` devuelve los bytes de uno.
  Esos archivos no viajan en el paquete: el paquete sigue trayendo solo `assets/respaldo-de-ejemplo.zip`, con los
  mismos bytes que en la 0.3.0.

## 0.3.0 - 2026-11-28

### Agregado

- `enrolamiento webhooks enviar <certificacion.finalizada | respaldo.finalizado> --url <dirección>`: manda a su
  receptor un aviso firmado como los firma Enrolamiento, con el respaldo MiPyme en `listo`, y deja ese respaldo
  para descargar desde `127.0.0.1`, en dos puertos que imitan la descarga de la API: la URL del respaldo exige
  `Authorization: Basic` (no valida las credenciales, solo las exige) y entrega una URL firmada en el otro puerto,
  otro origen como el almacenamiento real, que rechaza con 400 un pedido con `Authorization`. Espera la descarga
  hasta `--esperar` segundos (120 por omisión, 3600 como máximo), o hasta que el receptor pida el archivo con
  `Authorization`; escribe una línea por paso, también si el receptor no respondió un 2xx, y sale con 0 si el
  receptor respondió un 2xx y descargó el respaldo, con 1 si no, y con 2 si falta configuración o una opción está
  mal escrita. Una dirección que no es de su máquina exige `--permitir-remoto`, y la descarga sigue en
  `127.0.0.1` de su máquina: el receptor tiene que alcanzarla. El secreto se lee solo de
  `ENROLAMIENTO_WEBHOOK_SECRETO`: `--secreto` se rechaza, como en `webhooks probar`.
- Un respaldo de ejemplo, incluido en el paquete (`assets/respaldo-de-ejemplo.zip`), que es el que entrega
  `webhooks enviar`: «Ferretería El Faro SpA» (`11111111-1`, un RUT sintético), con 20 ventas y 10 compras en los
  tipos 33, 34 y 61, su XML y su PDF, en el formato del respaldo real. Los documentos son de ejemplo, sin firma
  ni validez tributaria, y las contrapartes llevan solo RUT sintéticos.

El paquete sigue sin dependencias de ejecución, y ningún comando escribe en la API ni guarda credenciales.

## 0.2.0 - 2026-11-23

### Agregado

- `urlDeAyuda` en los errores de la API (`ErrorDeApi` y sus subclases): la dirección de la entrada de `codigo` en
  el catálogo de la guía «Errores y reintentos», o la guía misma si el error no trae código.
- Línea de comandos `enrolamiento`, incluida en el paquete (`npx enrolamiento`). **Experimental**: los comandos,
  sus opciones y su salida pueden cambiar en una versión menor.
  - `enrolamiento webhooks probar`: envía a un receptor local avisos firmados como los firma Enrolamiento, los
    que debe aceptar y los que debe rechazar (firma de otro secreto, cuerpo alterado, fecha vencida, sin firma), y
    sale con 1 si alguno no responde como se espera. Sirve para un receptor en cualquier lenguaje.
  - `enrolamiento doctor`: comprueba la versión de Node, las credenciales (con una lectura), el reloj y el
    secreto de los webhooks.

  Ningún comando escribe en la API ni guarda credenciales, y el secreto y la APIKey se leen solo del entorno.

## 0.1.0 - 2026-11-23

Primera versión, generada de la versión **1.15.0** del contrato OpenAPI de la API de Enrolamiento.

### Agregado

- Cliente `Enrolamiento` con un método por operación del contrato, 34 en total, agrupados en
  `certificaciones.v1`, `certificaciones.v2`, `caf`, `certificados`, `empresas`, `portabilidad` y `respaldos`.
  Cada método recibe un objeto de parámetros con los nombres de campo de la API y, opcionalmente, las opciones de
  la llamada (`timeoutMs`, `maxReintentos`, `signal`, `cabeceras`). El cliente no tiene otros miembros que sus
  grupos. Se exporta por omisión y con nombre (`Enrolamiento`), también para `require()`.
- Una clave de parámetros que la operación no recibe (`Ambiente`, `ambiete`) lanza `ErrorDeConfiguracion` antes de
  enviar el pedido, con la clave y la parecida en el mensaje.
- Tipos de los parámetros y las respuestas de cada operación (`ParamsDe`, `RespuestaDe`, `IdDeOperacion`) y los
  enums del contrato con nombre (`Ambiente`, `EstadoCertificacion`, `EtapaCertificacion`, `PasoCertificacion`,
  `ReiniciarProceso`, `ClasificacionError`, `SetDePruebas`).
- Autenticación con `ENROLAMIENTO_USUARIO` y `ENROLAMIENTO_APIKEY`, o con las opciones `usuario` y `apikey`.
- `ambiente` validado antes de enviar: solo 0 o 1, con un valor por omisión en el cliente, y obligatorio en las 14
  operaciones que lo reciben (de la llamada o del cliente): sin él, la API opera en producción.
- `urlBase` solo con `https:` (o `http:` hacia `localhost`, `127.0.0.1` o `[::1]`), sin credenciales, query ni
  fragmento.
- Errores tipados, todos subclases de `EnrolamientoError`: `ErrorDeNegocio`, `ErrorDeAutenticacion`,
  `ErrorDeLimite`, `ErrorDeTiempoAgotado` y `ErrorDeFramework` (los de la API, subclases de `ErrorDeApi`, con
  `status`, `codigo`, `subcodigo` y `reintentable` leídos de la respuesta), `ErrorDeConexion`,
  `ErrorDeConfiguracion` y `ErrorDeFirma`. Lo que falla antes de llamar a la API es `ErrorDeConfiguracion`, y
  ningún mensaje copia un valor recibido.
- Reintentos automáticos según `x-idempotente` y `x-reintentable` del contrato, con espera exponencial,
  `Retry-After`, `maxReintentos` y `esperaMaximaMs`.
- Tiempo de espera por intento (`timeoutMs`, 65000 ms por omisión) y cancelación con `AbortSignal`.
- `conRespuesta()` en cada llamada, para leer la `Response` (status y cabeceras).
- `respaldos.descargar` devuelve `{ url, vence }` sin seguir la redirección de la API.
- `webhooks.verificar(cuerpoCrudo, cabeceras, opciones?)`, con `opciones` `{ secreto, toleranciaMs, ahora }`
  (firma HMAC-SHA256, ventana de 5 minutos, tipos de los eventos), y `webhooks.firmar(cuerpo, secreto, fecha?)`
  para las pruebas del integrador.
- `VERSION` y `VERSION_DEL_CONTRATO`.
