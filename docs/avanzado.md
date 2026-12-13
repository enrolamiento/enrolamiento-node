# Uso avanzado

Las opciones del cliente y de cada llamada, los tiempos de espera, `conRespuesta()`, la memoria de rechazos, la
descarga de respaldos, la sesión del widget y el estado de la portabilidad. Volver al [README](../README.md).

## Parámetros de cada método

Cada método recibe un solo objeto de parámetros con los nombres de campo de la API, sin traducir (`rut`,
`tipoDocumento`, `Data`, `Contrasenna`): los de la ruta, los de la query y las propiedades del cuerpo JSON, juntos.
Una clave que la operación no recibe (`Ambiente`, `ambiete`, `data`) lanza `ErrorDeConfiguracion` sin enviar el
pedido; el mensaje nombra la clave y sugiere la parecida. Una clave con valor `undefined` se ignora.
El JSDoc de cada método nombra su operación en el contrato (`caf_v1_descargar`), y `ParamsDe<'caf_v1_descargar'>`
y `RespuestaDe<'caf_v1_descargar'>` dan sus tipos. El método devuelve el JSON de la respuesta 200, ya parseado.

Un segundo argumento, opcional, cambia las opciones de esa llamada:

| Opción | Qué hace |
|---|---|
| `timeoutMs` | Tiempo de espera de cada intento, en milisegundos. |
| `maxReintentos` | Reintentos automáticos como máximo, de 0 a 10. |
| `signal` | Un `AbortSignal` para cancelar la llamada. Lo cancelado no se reintenta. |
| `cabeceras` | Cabeceras que se suman al pedido. |

Las `cabeceras` de la llamada ganan a las del cliente; una con valor `null` no se envía. No reemplazan `Authorization`
ni `Content-Type`, y un `User-Agent` suyo no reemplaza el del SDK: va detrás, separado por un espacio
(`enrolamiento-node/<VERSION> mi-erp/2.3`). Un valor con un salto de línea, un carácter de control (salvo el tabulador) o
uno sobre U+00FF lanza `ErrorDeConfiguracion` sin enviar el pedido.

## Opciones del cliente

El cliente lee las credenciales de `ENROLAMIENTO_USUARIO` y `ENROLAMIENTO_APIKEY`, o de las opciones `usuario` y
`apikey`. Las lee en el primer pedido, no al crearlo; si faltan, ese pedido lanza `ErrorDeConfiguracion`.

```ts
import Enrolamiento, { Ambiente } from 'enrolamiento';

const enrolamiento = new Enrolamiento({
  usuario: process.env.MI_USUARIO,
  apikey: process.env.MI_APIKEY,
  ambiente: Ambiente.Homologacion,
});
```

| Opción | Por omisión |
|---|---|
| `usuario` | `ENROLAMIENTO_USUARIO` |
| `apikey` | `ENROLAMIENTO_APIKEY` |
| `ambiente` | ninguno |
| `timeoutMs` | `65000` |
| `maxReintentos` | `2` |
| `esperaMaximaMs` | `30000` |
| `urlBase` | `https://api.enrolamiento.cl` |
| `fetch` | el `fetch` global |
| `cabeceras` | ninguna |

`urlBase` acepta solo `https:`, o `http:` hacia `localhost`, `127.0.0.1` o `[::1]`, sin credenciales, query ni
fragmento: la cabecera `Authorization` viajaría en claro. Un `fetch` propio recibe esa cabecera, con las
credenciales; lo que lance llega como `error.cause` de un `ErrorDeConexion`.

`maxReintentos` y `esperaMaximaMs` se explican en [Errores y reintentos](errores-y-reintentos.md#reintentos).

## Sandbox

`URL_DEL_SANDBOX` (`https://sandbox.enrolamiento.cl`) es la API de prueba, para usar el SDK sin cuenta. Responde
los ejemplos del contrato y no guarda estado: lo que se crea no queda en ningún lado y nunca devuelve datos reales
ni llega al SII. Acepta cualquier credencial Basic bien formada; no use la suya.

```ts
import Enrolamiento, { Ambiente, URL_DEL_SANDBOX } from 'enrolamiento';

const sandbox = new Enrolamiento({
  urlBase: URL_DEL_SANDBOX,
  usuario: '11111111-1',
  apikey: 'cualquiera',
  ambiente: Ambiente.Homologacion,
});

const estadisticas = await sandbox.certificaciones.v1.stats({});
console.log('Certificaciones del ejemplo:', estadisticas.Total);
```

`enrolamiento doctor` revisa siempre la API real, no el sandbox.

## Tiempos de espera

`timeoutMs` es el tiempo de espera de cada intento, incluida la lectura de la respuesta: por omisión, 65000 ms.
Vence un poco después de los 60 segundos en que la capa de entrada de la API corta un pedido. Se define en el
cliente o en cada llamada.

Al vencer, el SDK aborta el pedido y lanza `ErrorDeConexion` con `tiempoAgotado: true`. Igual que con
`ErrorDeTiempoAgotado` (el 504 de la capa de entrada), la API puede seguir ejecutando el pedido: antes de
repetir una operación que cambia algo, consulte su estado.

```ts
import Enrolamiento, { Ambiente } from 'enrolamiento';

const enrolamiento = new Enrolamiento({ ambiente: Ambiente.Homologacion, timeoutMs: 30000 });

// Una llamada con su propio plazo, sin reintentos y cancelable.
const controlador = new AbortController();
const estadisticas = await enrolamiento.certificaciones.v1.stats(
  {},
  { timeoutMs: 10000, maxReintentos: 0, signal: controlador.signal },
);
```

## `conRespuesta()`

Cada método devuelve una promesa que, además, tiene `conRespuesta()`: resuelve con los datos y la `Response` de
la API, cuyo cuerpo ya fue leído. Sirve para leer las cabeceras, como las del límite de pedidos.

```ts
import Enrolamiento, { Ambiente } from 'enrolamiento';

const enrolamiento = new Enrolamiento({ ambiente: Ambiente.Homologacion });

const { datos, respuesta } = await enrolamiento.certificaciones.v1
  .consultar({ rut: '11111111-1' })
  .conRespuesta();
console.log(datos.Estado, respuesta.status, respuesta.headers.get('RateLimit-Remaining'));
```

## La memoria de rechazos

Un error no tiene `Response`: sus cabeceras están en `error.cabeceras`. Así se lee `X-Respuesta-De-Memoria`, que
`caf.descargar` y `caf.anulacionMasivaAnular` traen cuando la API repite de memoria un rechazo del SII (solo con la
memoria de rechazos activa para su cuenta). Su valor es la fecha, en ISO-8601 y UTC, de la respuesta original del
SII. Para que la API le vuelva a preguntar al SII, pase `consultarSii: 'forzar'`.

```ts
import { readFileSync } from 'node:fs';
import Enrolamiento, { Ambiente, ErrorDeApi } from 'enrolamiento';

const enrolamiento = new Enrolamiento({ ambiente: Ambiente.Homologacion });
const certificado = { Data: readFileSync('certificado.pfx', 'base64'), Contrasenna: process.env.CLAVE_DEL_PFX! };

try {
  await enrolamiento.caf.descargar({ rut: '11111111-1', tipoDocumento: 33, cantidad: 10, ...certificado });
} catch (error) {
  const deMemoria = error instanceof ErrorDeApi ? error.cabeceras.get('X-Respuesta-De-Memoria') : null;
  if (deMemoria !== null) {
    // El SII contestó esto en la fecha `deMemoria` (ISO-8601, UTC). Si la empresa ya lo corrigió:
    await enrolamiento.caf.descargar({
      rut: '11111111-1',
      tipoDocumento: 33,
      cantidad: 10,
      consultarSii: 'forzar',
      ...certificado,
    });
  }
}
```

`caf.olvidarMemoria` está reservado a la credencial de operaciones de Enrolamiento: con cualquier otra, la API
responde 403. Use `consultarSii: 'forzar'`, como arriba.

## `respaldos.descargar`

`respaldos.descargar` pide siempre la URL en JSON y devuelve `{ url, vence }`: una URL firmada del archivo `.zip`
y hasta cuándo sirve. Bájela con un `GET` sin `Authorization`. El SDK no usa la redirección de la API para que
ningún cliente HTTP reenvíe su credencial al almacenamiento.

## Crear una sesión del widget

El widget de portabilidad corre en el navegador de su usuario, pero la sesión la crea su servidor:
`portabilidad.sesiones` devuelve un `client_secret` que usted le pasa al widget. La APIKey nunca llega al
navegador; el `client_secret` sirve solo para esa empresa y vence a los 60 minutos.

```ts
import Enrolamiento from 'enrolamiento';

const enrolamiento = new Enrolamiento();

const sesion = await enrolamiento.portabilidad.sesiones({
  rut: '11111111-1',
  referencia_externa: 'cliente-4821',
  url_retorno: 'https://erp.ejemplo.cl/portabilidad/volver',
});

// Entregue sesion.client_secret al widget en el navegador; no lo guarde ni lo registre.
console.log(sesion.id, sesion.expira);
```

- La API entrega el `client_secret` una sola vez. Cada llamada crea otra sesión, y hay un máximo de 20 vigentes por
  empresa (`DEMASIADAS_SESIONES`): reutilice la sesión mientras no venza.
- Tome el RUT de lo que su sistema ya sabe del usuario; no deje que lo escriba.
- Una sesión real requiere el respaldo MiPyme contratado (si no, `FUNCION_NO_CONTRATADA`) y su cuenta habilitada
  en producción. Si su cuenta no puede crear la sesión que pide, la API responde 403 con su código, como
  `ErrorDeNegocio` con `reintentable` `'no'`, y el SDK no reintenta:
  - `PORTABILIDAD_NO_HABILITADA`: pidió una sesión de prueba (`prueba: true`) y la Portabilidad no está habilitada
    para su cuenta. Escriba a soporte@enrolamiento.cl.
  - `PRODUCCION_NO_HABILITADA`: pidió una sesión real y su cuenta todavía no está en producción. Complete
    Portabilidad › Pasar a producción en el portal, o mande `prueba: true`.
- Mientras el widget esté apagado en el servidor, la operación responde HTTP 404 sin cuerpo (`ErrorDeNegocio` con
  `status` 404 y `codigo` `null`): no lo reintente. Hasta la versión 1.18.0 del contrato, los dos casos de arriba
  también respondían así.

```ts
import Enrolamiento, { ErrorDeApi } from 'enrolamiento';

const enrolamiento = new Enrolamiento();

try {
  await enrolamiento.portabilidad.sesiones({ rut: '11111111-1', prueba: true });
} catch (error) {
  if (error instanceof ErrorDeApi && error.codigo === 'PORTABILIDAD_NO_HABILITADA') {
    console.error('La Portabilidad no está habilitada para esta cuenta:', error.urlDeAyuda);
  } else {
    throw error;
  }
}
```

## El estado de la portabilidad

`portabilidad.estado` dice, por RUT, en qué va la portabilidad de una empresa: lo mismo que le muestra el widget,
con o sin el widget abierto. Sirve para seguir el avance desde su servidor después de que la sesión venció o la
empresa cerró la pestaña, sobre todo mientras se copian sus documentos desde el SII (`pantalla` `'respaldando'`),
que puede tardar horas. Solo lee: no crea sesiones, no cambia nada y no consulta al SII.

```ts
import Enrolamiento from 'enrolamiento';

const enrolamiento = new Enrolamiento();

const estado = await enrolamiento.portabilidad.estado({ rut: '11111111-1' });

if (estado.avance) {
  console.log(`Copiando: ${estado.avance.completos ?? 0} de ${estado.avance.listados ?? '?'} documentos`);
}
if (estado.siguiente_consulta_en > 0) {
  // Vuelva a consultar en estado.siguiente_consulta_en segundos.
}
```

- Pase siempre `rut`, con o sin puntos (`11111111-1` o `11.111.111-1`). El contrato no lo marca obligatorio, así que
  el SDK no lo exige, pero sin él, o con un RUT inválido, la API responde el 500 `ERROR_GENERAL`
  (`ErrorDeNegocio`), que el SDK no reintenta: corrija el RUT.
- Consulte según `siguiente_consulta_en`, los segundos que conviene esperar (60 mientras se copian los documentos);
  `0` dice que no hace falta volver a consultar hasta que algo cambie de su lado. Más seguido no trae nada nuevo, y
  cada consulta cuenta para el rate limit.
- La respuesta trae siempre todas las claves, con `null` explícito: `avance` no es `null` exactamente cuando
  `pantalla` es `'respaldando'`, y `finalizada` es `true` solo cuando `pantalla` es `'cierre'`. Puede sumar claves en
  una versión menor de la API: ignore las que no conozca.
- La confirmación sigue siendo el webhook (`certificacion.finalizada`, `respaldo.finalizado`): esta lectura es para
  mostrar el avance, no para activar nada.
- Un RUT que su cuenta no tiene en portabilidad responde igual, con el estado inicial (`paso` 2, `pantalla`
  `'certificado'`, las cinco etapas `'pendiente'`). No ve las sesiones de prueba: para probar la integración, use el
  [sandbox](#sandbox).
- Pide lo mismo que una sesión real: el respaldo MiPyme contratado y su cuenta habilitada en producción. Si no,
  `ErrorDeNegocio` 403 con `FUNCION_NO_CONTRATADA` o `PRODUCCION_NO_HABILITADA`, que el SDK no reintenta.
  `FUNCION_NO_VERIFICABLE` (503) sí se reintenta solo, respetando `Retry-After`. Con el widget apagado en el servidor,
  la respuesta es el 404 sin cuerpo (`ErrorDeNegocio` con `status` 404 y `codigo` `null`): no lo reintente.
