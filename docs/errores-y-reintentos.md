# Errores y reintentos

Qué lanza el SDK, cómo decidir ante cada error y qué reintenta solo. La acción que corresponde a cada código de la
API está en la guía [Errores y reintentos](https://developers.enrolamiento.cl/docs/errores-y-reintentos/) del
portal. Volver al [README](../README.md).

## Las clases de error

Lo que lanza el SDK hereda de `EnrolamientoError`, también ante un argumento con otra forma: lo que falla
antes de llamar a la API es `ErrorDeConfiguracion`. Ningún mensaje copia el texto de un parámetro (de un texto
dice solo su largo; sí nombra las claves y muestra los números). La excepción es un `fetch` propio que no
devuelva una `Response`: lo que eso provoque sale tal cual. Cuando la API respondió con un status que no es 2xx, el
error hereda además de `ErrorDeApi`, con `status`, `codigo`, `subcodigo`, `mensaje`, `reintentable` (la cabecera
`X-Reintentable`), `cabeceras`, `cuerpo`, `operacion` y `urlDeAyuda`: la dirección donde la guía explica ese
`codigo` y qué hacer con él.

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

### Un 2xx que no es JSON

El cuerpo de un 2xx tiene que ser JSON. Si no lo es (la página HTML de un firewall o de un proxy que llegó con status
200, o un JSON cortado), el SDK lanza `ErrorDeApi`, la clase base y no una subclase, con `name` igual a
`'ErrorDeApi'`, el `status` 2xx recibido, `codigo`, `subcodigo` y `reintentable` en `null`, y la respuesta completa en
`cabeceras` y `cuerpo`. La operación pudo realizarse (`caf.descargar` pudo timbrar folios): verifique su resultado
antes de repetirla. El SDK **nunca** lo reintenta, en ninguna operación: envía un solo pedido y lanza el error.

- Un valor JSON escalar es éxito: `"texto"`, `true`, `42` y `null` se devuelven tal cual.
- Un cuerpo vacío, con solo blanco de JSON (espacio, `\t`, `\n`, `\r`) o con solo un BOM es «sin datos»: el método
  resuelve con `undefined`.
- Se ignora un BOM al comienzo, uno solo. U+00A0, NUL o U+2003 antes del JSON lo vuelven un cuerpo que no es JSON.
- El cuerpo se lee como UTF-8; un byte que no es UTF-8 válido se lee como U+FFFD.
- Un escape `\uD800`–`\uDFFF` sin pareja, en un texto o una clave del JSON, se lee como U+FFFD; un par alto y bajo
  es su carácter. Vale también en el `Message` de un error del framework. `cuerpo` trae el cuerpo tal como llegó.

### `mensaje` nunca trae HTML

`mensaje` es para una persona: la página de un firewall o de un proxy no se lee y puede nombrar hosts internos. Si el
texto que iba a quedar en `mensaje` es HTML o XML, en su lugar va un texto fijo, y el HTML sigue entero en `cuerpo`:

| Caso | `mensaje` |
|---|---|
| 409 sin código, 401 y 504 sin código | El texto por omisión de su familia, el de siempre. |
| Con código, o en el `Message` de `ErrorDeFramework` | `El mensaje del error viene en HTML y no se muestra aquí; la respuesta completa está en el error.` |
| El resto (`ErrorDeNegocio` sin código) | `La API respondió con una página HTML y no con un error de la API; puede venir de un intermediario, como un firewall o un proxy.` |

Un texto es HTML o XML si, tras blanco, empieza con `<!doctype`, `<?xml` o una etiqueta `html`, `head` o `body`, o si
tiene una etiqueta `html` o `body` en cualquier parte. La regla completa, igual en todos los SDK oficiales, está en
la sección 5 de las [pautas de sdk-conformance](https://github.com/enrolamiento/sdk-conformance/blob/main/GUIDELINES.md).

## Decida por `codigo`

**Decida por `codigo`, nunca por el status HTTP ni por el texto del mensaje.** Los rechazos de negocio llegan casi
siempre como HTTP 500, también los que no son fallas, y el mensaje puede cambiar.

```ts
import Enrolamiento, { Ambiente, ErrorDeConexion, ErrorDeNegocio } from 'enrolamiento';

const enrolamiento = new Enrolamiento({ ambiente: Ambiente.Homologacion });

try {
  await enrolamiento.certificaciones.v1.iniciar({ rut: '11111111-1' });
} catch (error) {
  if (error instanceof ErrorDeNegocio) {
    switch (error.codigo) {
      case 'CERT_EXPIRADO':
        // El certificado está vencido: pida uno vigente a la empresa.
        break;
      case 'SET_REQUERIDO':
        // Indique al menos un set con certificaciones.v1.actualizar.
        break;
      default:
        console.error(error.codigo, error.mensaje);
    }
  } else if (error instanceof ErrorDeConexion && error.tiempoAgotado) {
    // Sin respuesta: el pedido puede haberse ejecutado. Consulte antes de repetirlo.
  } else {
    throw error;
  }
}
```

`error.reintentable` es la cabecera `X-Reintentable` de la respuesta (`'si'`, `'no'` o `'desconocido'`; `null` si
no vino):

```ts
import { readFileSync } from 'node:fs';
import Enrolamiento, { Ambiente, ErrorDeNegocio } from 'enrolamiento';

const enrolamiento = new Enrolamiento({ ambiente: Ambiente.Homologacion });
const certificado = { Data: readFileSync('certificado.pfx', 'base64'), Contrasenna: process.env.CLAVE_DEL_PFX! };

try {
  const caf = await enrolamiento.caf.descargar({ rut: '11111111-1', tipoDocumento: 33, cantidad: 100, ...certificado });
} catch (error) {
  if (error instanceof ErrorDeNegocio) console.error(error.codigo, error.reintentable);
  else throw error;
}
```

## Reintentos

El SDK reintenta solo, con espera exponencial, lo que el contrato de la API dice que se puede repetir sin riesgo.
La decisión es por operación: cada una declara en el contrato si es idempotente y qué códigos se reintentan
solos, cuáles con cuidado y cuáles nunca.

- **Sin respuesta** (`ErrorDeConexion` por una falla de red o por `timeoutMs`) **o HTTP 504 sin
  `X-Codigo-Error`**: se reintenta solo si la operación es idempotente, porque el primer intento pudo ejecutarse.
- **Un error con código**: se reintenta si la operación lo lista entre los automáticos, respetando `Retry-After`.
  Un código que la operación no lista se reintenta solo si `X-Reintentable` es `si` y la operación es idempotente.
- **El límite de pedidos** (HTTP 409 sin código): no se reintenta por omisión. La API pide esperar 60 segundos y
  el SDK le suma hasta 10 al azar; eso supera `esperaMaximaMs`. Con `esperaMaximaMs: 70000` sí se reintenta.
- **Lo que cancela `signal`** no se reintenta nunca.

Dos opciones lo regulan:

- `maxReintentos` (por omisión, 2; de 0 a 10): reintentos como máximo, en el cliente o en cada llamada. Con `0` no
  se reintenta nada.
- `esperaMaximaMs` (por omisión, 30000), solo en el cliente: la espera más larga que el SDK acepta antes de un
  reintento. Un error que pide esperar más se lanza sin reintentar.

El tiempo de espera de cada intento (`timeoutMs`) está en [Uso avanzado](avanzado.md#tiempos-de-espera).

## Por qué `caf.descargar` no se repite solo

`caf.descargar` timbra folios en el SII. Si falla la red, vence `timeoutMs` o llega un 504 sin `X-Codigo-Error`, el
primer intento pudo timbrar un CAF aunque la respuesta no llegara, y repetirlo timbraría otro. Por eso el SDK no lo
repite tras esos errores: los lanza. Haga esto:

1. Llame a `caf.reobtener` sin `folioInicial`, con el mismo `rut`, `tipoDocumento` y `ambiente`. Devuelve el CAF
   más reciente que el SII timbró para la empresa.
2. Si ese CAF es más nuevo que los que usted tenía, es el que timbró el intento original: úselo. Si no, repita
   `caf.descargar`.
3. Si `caf.reobtener` falla con otro error (por ejemplo `UNKNOWN_ERROR_CAF`), no repita la descarga: el CAF pudo
   quedar timbrado sin poder bajarse. Reintente `caf.reobtener` más tarde o escriba a soporte.

Un `CAF_REQUEST_IN_PROGRESS` (HTTP 429: hay otra solicitud de folios en curso para el mismo RUT y tipo) sí se
reintenta solo, tras los segundos de `Retry-After`: ese pedido no se ejecutó.

## Dos `crear` a la vez para la misma empresa

La API atiende de a uno los `crear` del mismo RUT (`certificaciones.v1.crear` y `certificaciones.v2.crear`), aunque
los pida otro cliente de la API. El segundo espera al primero y responde como si hubiera llegado después.

- Si la espera vence, a los 90 segundos, la API responde `ALTA_EN_CURSO` (HTTP 429). El SDK lo reintenta solo, tras
  los segundos de `Retry-After`: ese pedido no se ejecutó.
- La capa de entrada corta antes, a los 60 segundos: llega `ErrorDeTiempoAgotado`, y el SDK no lo reintenta. Repita el
  mismo `crear` pasados 30 segundos: si la certificación ya está en curso en su cuenta, la API la devuelve sin crear
  otra.
