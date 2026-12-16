# enrolamiento

SDK oficial de la [API de Enrolamiento](https://developers.enrolamiento.cl) para Node: certificación de emisores
de documentos tributarios electrónicos ante el SII, folios (CAF), certificados digitales, datos de empresas,
portabilidad y respaldos MiPyme. Arma la autenticación, clasifica los errores, reintenta lo que el contrato de la
API permite reintentar y verifica los webhooks. No tiene dependencias de runtime.

## Instalación

```sh
npm install enrolamiento
```

Requiere Node 22.12 o posterior.

## Primera llamada

El cliente lee las credenciales de `ENROLAMIENTO_USUARIO` y `ENROLAMIENTO_APIKEY`. En la API conviven dos RUT. El
usuario es el RUT de su empresa, como proveedor de software, el mismo con el que entra al portal del cliente; la
APIKey es la «Llave de acceso» de **Mi cuenta › API**. El RUT de cada llamada es el de la empresa cliente que usted
certifica. No escriba la APIKey en el código ni la mande al navegador.

```ts
import Enrolamiento, { Ambiente, ErrorDeApi } from 'enrolamiento';

// Lee ENROLAMIENTO_USUARIO y ENROLAMIENTO_APIKEY del entorno. Sin `ambiente`, ninguna operación que lo recibe sale.
const enrolamiento = new Enrolamiento({ ambiente: Ambiente.Homologacion });

// Una lectura de su cuenta, sin RUT ni `ambiente`: si responde, sus credenciales sirven.
const estadisticas = await enrolamiento.certificaciones.v1.stats({});
console.log('Certificaciones de su cuenta:', estadisticas.Total);

try {
  const certificacion = await enrolamiento.certificaciones.v1.consultar({ rut: '11111111-1' });
  console.log(certificacion.Estado);
} catch (error) {
  // Una empresa que todavía no se certifica con usted no tiene certificación: la API responde 404.
  if (error instanceof ErrorDeApi && error.status === 404) console.log('Esa empresa no tiene certificación.');
  else throw error;
}
```

`certificaciones.v1.stats` no recibe RUT: es lo primero que conviene probar. `consultar` responde **404** cuando la
empresa todavía no tiene una certificación con su cuenta; no es una falla de sus credenciales ni del SDK. Cree la
certificación con `certificaciones.v2.crear` y vuelva a consultar.

¿Todavía sin cuenta? Pase `urlBase: URL_DEL_SANDBOX` con un `usuario` y una `apikey` de prueba (cualquier valor
sirve; no use su APIKey real): el sandbox responde los ejemplos del contrato, sin estado
([Uso avanzado](https://github.com/enrolamiento/enrolamiento-node/blob/main/docs/avanzado.md#sandbox)).

El cliente tiene un método por operación de la API, agrupados como en la
[referencia](https://developers.enrolamiento.cl/docs/referencia/):

| Grupo | Métodos |
|---|---|
| `certificaciones.v1` | `actualizar`, `actualizarCasillasIntercambio`, `buscar`, `consultar`, `crear`, `declararCumplimiento`, `iniciar`, `reiniciar`, `stats` |
| `certificaciones.v2` | `actualizar`, `crear`, `iniciar` |
| `caf` | `anulacionMasivaAnular`, `anulacionMasivaListar`, `anulados`, `anular`, `consulta`, `descargar`, `detalleFolios`, `detalleFoliosTodos`, `estadoFolios`, `listar`, `olvidarMemoria`, `reobtener`, `vencidos` |
| `certificados` | `descargarECert`, `solicitar`, `validar` |
| `empresas` | `datos`, `permisos` |
| `portabilidad` | `estado`, `sesiones` |
| `respaldos` | `consultar`, `descargar`, `listar` |

Cada método recibe un solo objeto con los nombres de campo de la API, sin traducir (`rut`, `tipoDocumento`,
`Data`, `Contrasenna`), y devuelve el JSON de la respuesta 200, ya parseado. Las opciones del cliente y de cada
llamada, los tiempos de espera, `conRespuesta()`, la memoria de rechazos, `respaldos.descargar`, la sesión del
widget y el estado de la portabilidad están en [Uso avanzado](https://github.com/enrolamiento/enrolamiento-node/blob/main/docs/avanzado.md).

## `ambiente`

**Advertencia:** una operación que recibe `ambiente` corre en **producción** del SII si `ambiente` falta o la API no
lo reconoce. Por eso el SDK:

- acepta solo `Ambiente.Homologacion` (0) y `Ambiente.Produccion` (1), y lanza `ErrorDeConfiguracion` ante
  cualquier otro valor, sin enviar el pedido;
- toma el `ambiente` de la llamada o, si falta, el de las opciones del cliente;
- no envía sin `ambiente` ninguna de las 15 operaciones que lo reciben (las de `caf` salvo `olvidarMemoria`,
  `certificaciones.v1.actualizarCasillasIntercambio`, `certificados.validar` y `empresas.permisos`): lanza
  `ErrorDeConfiguracion`;
- rechaza una errata como `Ambiente` o `ambiete`, que de otro modo dejaría el pedido sin `ambiente`.

Defina `ambiente` en el cliente, siempre explícito: así ninguna llamada queda sin él. Cámbielo a
`Ambiente.Produccion` solo donde corresponde:

```ts
import Enrolamiento, { Ambiente } from 'enrolamiento';

const enrolamiento = new Enrolamiento({ ambiente: Ambiente.Homologacion });

// El de la llamada gana al del cliente.
const cafs = await enrolamiento.caf.listar({ rut: '11111111-1', tipoDocumento: 33, ambiente: Ambiente.Produccion });
```

## Errores

Lo que lanza el SDK hereda de `EnrolamientoError`. Cuando la API respondió con un status que no es 2xx, el error
hereda además de `ErrorDeApi`, con `status`, `codigo`, `mensaje`, `reintentable` y `urlDeAyuda`, la dirección donde
la guía explica ese `codigo`.

| Clase | Cuándo |
|---|---|
| `ErrorDeNegocio` | La API rechazó el pedido, con código o sin él. También cualquier respuesta que no calza en las demás familias. |
| `ErrorDeAutenticacion` | HTTP 401: credenciales inválidas o ausentes. |
| `ErrorDeLimite` | HTTP 409 sin `X-Codigo-Error`: se excedió el límite de pedidos. El pedido no se ejecutó. |
| `ErrorDeTiempoAgotado` | HTTP 504 sin `X-Codigo-Error`: la capa de entrada cortó a los 60 segundos. El pedido puede seguir en curso. |
| `ErrorDeFramework` | Cuerpo JSON con `Message`: ruta, verbo o parámetro inválido, o una excepción no controlada. |
| `ErrorDeConexion` | No llegó respuesta: la conexión falló, venció `timeoutMs` (`tiempoAgotado: true`) o se canceló con `signal` (`tiempoAgotado: false`). |
| `ErrorDeConfiguracion` | El SDK no pudo armar el pedido (faltan credenciales o un parámetro, falta `ambiente` o no es 0 ni 1, una clave que la operación no recibe, una opción fuera de rango) y no llamó a la API. También si falta el secreto de los webhooks. |
| `ErrorDeFirma` | Un webhook no pasó la verificación. |

Dos reglas más, que valen en todas las operaciones:

- **Un 2xx cuyo cuerpo no es JSON lanza `ErrorDeApi`**, la clase base y no una subclase: por ejemplo, la página HTML
  de un firewall o de un proxy que llegó con status 200, o un JSON cortado. Trae el `status` 2xx, `codigo`,
  `subcodigo` y `reintentable` en `null` y la respuesta completa en `cuerpo`. La operación pudo realizarse: verifique
  su resultado antes de repetirla. El SDK **nunca** lo reintenta. Un cuerpo vacío no es error: el método resuelve con
  `undefined`.
- **`mensaje` nunca trae HTML.** Si el texto que iba a quedar en `mensaje` es una página HTML o XML, en su lugar va
  un texto fijo que lo dice, y el HTML sigue entero en `cuerpo`.

**Decida por `codigo`, nunca por el status HTTP ni por el texto del mensaje.** Los rechazos de negocio llegan casi
siempre como HTTP 500, también los que no son fallas, y el mensaje puede cambiar. La acción que corresponde a
cada código está en la guía [Errores y reintentos](https://developers.enrolamiento.cl/docs/errores-y-reintentos/).

```ts
import Enrolamiento, { Ambiente, ErrorDeConexion, ErrorDeNegocio } from 'enrolamiento';

const enrolamiento = new Enrolamiento({ ambiente: Ambiente.Homologacion });

try {
  await enrolamiento.certificaciones.v1.iniciar({ rut: '11111111-1' });
} catch (error) {
  if (error instanceof ErrorDeNegocio && error.codigo === 'CERT_EXPIRADO') {
    // El certificado está vencido: pida uno vigente a la empresa.
  } else if (error instanceof ErrorDeConexion && error.tiempoAgotado) {
    // Sin respuesta: el pedido puede haberse ejecutado. Consulte antes de repetirlo.
  } else {
    throw error;
  }
}
```

El SDK reintenta solo lo que el contrato permite repetir sin riesgo, y `caf.descargar` nunca tras quedarse sin
respuesta: timbraría otro CAF. Qué reintenta, cómo regularlo y qué hacer en ese caso está en
[Errores y reintentos](https://github.com/enrolamiento/enrolamiento-node/blob/main/docs/errores-y-reintentos.md).

## Webhooks

`webhooks.verificar(cuerpoCrudo, cabeceras)` comprueba la firma de una entrega con el secreto de
`ENROLAMIENTO_WEBHOOK_SECRETO` (**Mi cuenta › Webhooks**) y devuelve su evento; si no pasa, lanza `ErrorDeFirma`.
Use el cuerpo crudo, responda con un 2xx en menos de 10 segundos y deduplique por `evento.id`. Un receptor mínimo:

```ts
import { createServer } from 'node:http';
import { ErrorDeFirma, webhooks } from 'enrolamiento';

createServer((req, res) => {
  const trozos: Buffer[] = [];
  req.on('data', (trozo: Buffer) => trozos.push(trozo));
  req.on('end', () => {
    try {
      const evento = webhooks.verificar(Buffer.concat(trozos), req.headers);
      res.writeHead(204).end();
      if (evento.evento === 'certificacion.finalizada') console.log('Certificación terminada:', evento.rut);
    } catch (error) {
      res.writeHead(error instanceof ErrorDeFirma ? 400 : 500).end();
    }
  });
}).listen(3000);
```

Las opciones, los avisos de prueba, la deduplicación y `webhooks.firmar` están en
[Webhooks](https://github.com/enrolamiento/enrolamiento-node/blob/main/docs/webhooks.md).

## Línea de comandos

El comando `enrolamiento` (experimental) comprueba su configuración y prueba su receptor de webhooks en su máquina,
sin escribir en la API. `doctor` revisa las credenciales; `webhooks probar` y `webhooks enviar`, su receptor:

```sh
npx enrolamiento --env-file .env doctor
```

Todo el detalle está en [Línea de comandos](https://github.com/enrolamiento/enrolamiento-node/blob/main/docs/cli.md).

## Requisitos

- Node 22.12 o posterior.
- El paquete es solo ESM. Desde CommonJS, `require()` también funciona, porque Node 22.12 o posterior puede cargar
  ESM con `require()`; la clase viene con nombre, `Enrolamiento`, y también en `default`. En Node 22.12 ese
  `require()` emite un `ExperimentalWarning`; desde 22.13, no.

```js
const { Enrolamiento, Ambiente } = require('enrolamiento');

const enrolamiento = new Enrolamiento({ ambiente: Ambiente.Homologacion });
```

- TypeScript: el paquete trae sus tipos. Use `"moduleResolution"` `node16`, `nodenext` o `bundler`.
- Sin dependencias de runtime: usa el `fetch` y el `node:crypto` de Node.

## Versión del contrato

El SDK se genera del contrato OpenAPI publicado en https://developers.enrolamiento.cl/openapi.json. Esta versión
se generó de la **1.23.0** del contrato, la misma que exporta `VERSION_DEL_CONTRATO`:

```ts
import { VERSION, VERSION_DEL_CONTRATO } from 'enrolamiento';

console.log(`enrolamiento ${VERSION}, contrato ${VERSION_DEL_CONTRATO}`);
```

La documentación de la API, con la referencia de cada operación y las guías, está en
https://developers.enrolamiento.cl.

## Soporte

- **Dudas de integración:** en las [Discussions](https://github.com/orgs/enrolamiento/discussions) de la organización.
- **Un error del SDK:** abra un [issue](https://github.com/enrolamiento/enrolamiento-node/issues/new/choose) con la
  versión del SDK (`VERSION`), la de Node, la operación y el código de error.
- **Algo de su cuenta** (credenciales, cobros, una certificación o una empresa en particular): soporte@enrolamiento.cl.
- **Una vulnerabilidad:** repórtela en privado, como dice la
  [política de seguridad](https://github.com/enrolamiento/.github/blob/main/SECURITY.md).

Los issues y las discusiones son públicos: no pegue su APIKey, certificados ni RUT de clientes.

Para trabajar en el SDK, vea
[CONTRIBUTING.md](https://github.com/enrolamiento/enrolamiento-node/blob/main/CONTRIBUTING.md) y
[RELEASING.md](https://github.com/enrolamiento/enrolamiento-node/blob/main/RELEASING.md).

## Licencia

MIT.
