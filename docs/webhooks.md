# Webhooks

Cómo verificar las entregas de Enrolamiento y cómo firmar las suyas para probar. Para probar su receptor desde la
consola, vea [Línea de comandos](cli.md). Volver al [README](../README.md).

## `webhooks.verificar`

`webhooks.verificar(cuerpoCrudo, cabeceras, opciones?)` comprueba la firma de una entrega y devuelve su evento.
Lanza `ErrorDeFirma` si la entrega no pasa (responda con un 4xx y no la procese) y `ErrorDeConfiguracion` si falta
el secreto o una opción no sirve.

| Opción | Por omisión |
|---|---|
| `secreto` | `ENROLAMIENTO_WEBHOOK_SECRETO`: el secreto de la suscripción, en **Mi cuenta › Webhooks** del portal |
| `toleranciaMs` | `300000` (5 minutos): diferencia máxima entre `X-Enrolamiento-Fecha` y el reloj |
| `ahora` | `Date.now()`: el reloj contra el que se compara la fecha, en milisegundos desde 1970 |

- **Use el cuerpo crudo**, tal como llegó: `string`, `Buffer`, `Uint8Array` o `ArrayBuffer`. La firma cubre sus
  bytes exactos; un objeto ya parseado no sirve.
- La fecha de la entrega (`X-Enrolamiento-Fecha`) puede diferir a lo más `toleranciaMs` del reloj de su servidor.
  Una fecha que no existe en el calendario (el 30 de febrero, las 24:00) no pasa.
- El cuerpo verificado se lee como UTF-8 estricto, sin un BOM inicial. Un byte que no es UTF-8 válido, un surrogate
  escapado sin pareja (`"\ud800"`) o `NaN` lanzan `ErrorDeFirma`: la API nunca los envía.
- Responda con un 2xx en menos de 10 segundos; si el trabajo es lento, conteste primero y procese después.
- La misma entrega puede llegar más de una vez: deduplique por `evento.id`, el identificador de la entrega.
- La API puede agregar eventos. Deje una rama `default` que responda 2xx y no haga nada.
- Un aviso de prueba (uno que se pidió desde el portal o que sale de una sesión de prueba del widget) trae
  `"prueba": true` como segunda clave, justo después de `evento`, y va firmado igual que los reales: verifíquelo
  igual y no lo trate como un hecho real de una empresa. Un aviso real no trae la clave; en los tipos es `prueba?: true`.

## Un receptor mínimo con `node:http`

```ts
import { createServer } from 'node:http';
import { ErrorDeFirma, webhooks } from 'enrolamiento';

// En producción, guarde las entregas procesadas en su base de datos.
const procesadas = new Set<string>();

createServer((req, res) => {
  const trozos: Buffer[] = [];
  req.on('data', (trozo: Buffer) => trozos.push(trozo));
  req.on('end', () => {
    let evento;
    try {
      evento = webhooks.verificar(Buffer.concat(trozos), req.headers);
    } catch (error) {
      res.writeHead(error instanceof ErrorDeFirma ? 400 : 500).end();
      return;
    }
    res.writeHead(204).end();

    if (procesadas.has(evento.id)) return;
    procesadas.add(evento.id);

    switch (evento.evento) {
      case 'certificacion.finalizada':
        console.log('Certificación terminada:', evento.rut, evento.resolucion);
        break;
      case 'respaldo.finalizado':
        console.log('Respaldo terminado:', evento.rut, evento.respaldo.estado);
        break;
      case 'prueba':
        break;
      default:
        // Un evento que esta versión del SDK no conoce: ignórelo.
        break;
    }
  });
}).listen(3000);
```

## `webhooks.firmar`

`webhooks.firmar(cuerpo, secreto, fecha?)` firma un cuerpo como lo hace la API, para probar su receptor: devuelve
`X-Enrolamiento-Fecha` y `X-Enrolamiento-Firma`. La fecha es, por omisión, la hora actual.

```ts
import { webhooks } from 'enrolamiento';

const cuerpo = JSON.stringify({ evento: 'prueba', prueba: true, id: 'entrega-de-prueba' });
const cabeceras = webhooks.firmar(cuerpo, 'secreto-de-prueba');
await fetch('http://localhost:3000', { method: 'POST', body: cuerpo, headers: cabeceras });
```

## Descargar el respaldo que trae el aviso

`certificacion.finalizada` y `respaldo.finalizado` traen el bloque `respaldo`. `respaldos.descargar` devuelve la
URL firmada del `.zip`; vea [Uso avanzado](avanzado.md#respaldosdescargar). `webhooks enviar`, en la
[línea de comandos](cli.md#probar-la-descarga-del-respaldo), recorre ese camino completo en su máquina.
