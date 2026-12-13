import { describe, expect, test } from 'vitest';
import Enrolamiento from '../src/client.js';
import {
  EnrolamientoError,
  ErrorDeApi,
  ErrorDeAutenticacion,
  ErrorDeConexion,
  ErrorDeConfiguracion,
  ErrorDeFramework,
  ErrorDeLimite,
  ErrorDeNegocio,
  ErrorDeTiempoAgotado,
  errorDeCuerpoNoJson,
  errorDeRespuesta,
  esMarcado,
} from '../src/errors.js';
import { OPERACIONES } from '../src/generated/operations.js';

const OP = 'certificaciones_v1_crear';

function clasificar(status: number, cuerpo: string, cabeceras: Record<string, string> = {}): ErrorDeApi {
  return errorDeRespuesta(OP, status, new Headers(cabeceras), cuerpo);
}

describe('errorDeRespuesta clasifica en el orden de la guía', () => {
  test('500 con X-Codigo-Error y X-Reintentable: negocio con código, mensaje y reintentable', () => {
    const e = clasificar(500, 'SII_ERROR_CXN:No hay conexión', {
      'X-Codigo-Error': 'SII_ERROR_CXN',
      'X-Reintentable': 'si',
    });
    expect(e).toBeInstanceOf(ErrorDeNegocio);
    expect(e).toMatchObject({ codigo: 'SII_ERROR_CXN', subcodigo: null, mensaje: 'No hay conexión', reintentable: 'si' });
  });

  test('500 sin cabeceras con CODIGO:SUBCODIGO:mensaje: separa código, subcódigo y mensaje', () => {
    const e = clasificar(500, 'UKN:UNKNOWN_ERROR_CAF:falló -- System.Exception');
    expect(e).toBeInstanceOf(ErrorDeNegocio);
    expect(e).toMatchObject({
      codigo: 'UKN',
      subcodigo: 'UNKNOWN_ERROR_CAF',
      mensaje: 'falló -- System.Exception',
      reintentable: null,
    });
  });

  test('500 con CODIGO:mensaje que tiene dos puntos: el segundo segmento no es subcódigo', () => {
    const e = clasificar(500, 'INSUFICIENTE_SALDO:No es posible: verifique');
    expect(e).toBeInstanceOf(ErrorDeNegocio);
    expect(e).toMatchObject({ codigo: 'INSUFICIENTE_SALDO', subcodigo: null, mensaje: 'No es posible: verifique' });
  });

  test('404 con texto sin código: negocio sin código', () => {
    const e = clasificar(404, 'No existe una certificación para el RUT');
    expect(e).toBeInstanceOf(ErrorDeNegocio);
    expect(e).toMatchObject({ codigo: null, subcodigo: null, mensaje: 'No existe una certificación para el RUT' });
  });

  test('409 sin X-Codigo-Error: límite de tasa con reintentarEnMs 60000', () => {
    const e = clasificar(409, 'The allowed number of requests has been exceeded.');
    expect(e).toBeInstanceOf(ErrorDeLimite);
    expect((e as ErrorDeLimite).reintentarEnMs).toBe(60000);
    expect(e.codigo).toBeNull();
  });

  test('409 con X-Codigo-Error: negocio, no límite de tasa', () => {
    const e = clasificar(409, 'RESPALDO_EN_PROCESO:El respaldo está en proceso', {
      'X-Codigo-Error': 'RESPALDO_EN_PROCESO',
      'X-Reintentable': 'no',
    });
    expect(e).toBeInstanceOf(ErrorDeNegocio);
    expect(e).not.toBeInstanceOf(ErrorDeLimite);
    expect(e).toMatchObject({ codigo: 'RESPALDO_EN_PROCESO', mensaje: 'El respaldo está en proceso', reintentable: 'no' });
  });

  test('401 con cuerpo vacío: autenticación con mensaje no vacío', () => {
    const e = clasificar(401, '', { 'WWW-Authenticate': 'Basic' });
    expect(e).toBeInstanceOf(ErrorDeAutenticacion);
    expect(e.mensaje).not.toBe('');
    expect(e.codigo).toBeNull();
  });

  test('401 con JSON Message: autenticación con el Message como mensaje', () => {
    const e = clasificar(401, '{"Message":"Authorization has been denied for this request."}');
    expect(e).toBeInstanceOf(ErrorDeAutenticacion);
    expect(e.mensaje).toBe('Authorization has been denied for this request.');
  });

  test('504 con una página HTML: tiempo agotado en la capa de entrada', () => {
    const e = clasificar(504, '<html><body>504 Gateway Timeout</body></html>');
    expect(e).toBeInstanceOf(ErrorDeTiempoAgotado);
    expect(e.mensaje).not.toBe('');
    expect(e.mensaje).not.toMatch(/<html>/);
    expect(e.cuerpo).toBe('<html><body>504 Gateway Timeout</body></html>');
  });

  test('504 con X-Codigo-Error: negocio, no tiempo agotado', () => {
    const e = clasificar(504, 'SII_ERROR_CXN:No hay conexión', { 'X-Codigo-Error': 'SII_ERROR_CXN' });
    expect(e).toBeInstanceOf(ErrorDeNegocio);
    expect(e).not.toBeInstanceOf(ErrorDeTiempoAgotado);
  });

  test('400 con JSON Message: framework con el Message como mensaje', () => {
    const e = clasificar(400, '{"Message":"The request is invalid."}');
    expect(e).toBeInstanceOf(ErrorDeFramework);
    expect(e).toMatchObject({ mensaje: 'The request is invalid.', codigo: null });
  });

  test('JSON con Message vacío o en blanco: el mensaje no queda vacío, en 400 y en 401', () => {
    for (const cuerpo of ['{"Message":""}', '{"Message":"   "}']) {
      const framework = clasificar(400, cuerpo);
      expect(framework).toBeInstanceOf(ErrorDeFramework);
      expect(framework.mensaje.trim(), cuerpo).not.toBe('');
      const autenticacion = clasificar(401, cuerpo);
      expect(autenticacion).toBeInstanceOf(ErrorDeAutenticacion);
      expect(autenticacion.mensaje, cuerpo).toBe('La API rechazó las credenciales.');
    }
  });

  test('502 con HTML: negocio sin código, sin lanzar', () => {
    let e: ErrorDeApi | undefined;
    expect(() => {
      e = clasificar(502, '<html>Bad Gateway</html>');
    }).not.toThrow();
    expect(e).toBeInstanceOf(ErrorDeNegocio);
    expect(e).toMatchObject({ codigo: null, status: 502 });
  });

  test('500 con JSON sin Message: negocio sin código', () => {
    const e = clasificar(500, '{"otro":1}');
    expect(e).toBeInstanceOf(ErrorDeNegocio);
    expect(e.codigo).toBeNull();
  });

  test('500 con cuerpo vacío: negocio con mensaje no vacío', () => {
    const e = clasificar(500, '');
    expect(e).toBeInstanceOf(ErrorDeNegocio);
    expect(e.codigo).toBeNull();
    expect(e.mensaje).not.toBe('');
  });
});

describe('propiedades comunes de ErrorDeApi', () => {
  const casos: Array<[string, ErrorDeApi, string]> = [
    ['negocio', clasificar(500, 'SII_ERROR_CXN:No hay conexión', { 'X-Codigo-Error': 'SII_ERROR_CXN' }), 'ErrorDeNegocio'],
    ['límite', clasificar(409, 'The allowed number of requests has been exceeded.'), 'ErrorDeLimite'],
    ['autenticación', clasificar(401, ''), 'ErrorDeAutenticacion'],
    ['tiempo agotado', clasificar(504, '<html></html>'), 'ErrorDeTiempoAgotado'],
    ['framework', clasificar(400, '{"Message":"The request is invalid."}'), 'ErrorDeFramework'],
  ];

  test.each(casos)('%s es ErrorDeApi y EnrolamientoError, con name de su clase', (_, e, nombre) => {
    expect(e).toBeInstanceOf(ErrorDeApi);
    expect(e).toBeInstanceOf(EnrolamientoError);
    expect(e).toBeInstanceOf(Error);
    expect(e.name).toBe(nombre);
  });

  test.each(casos)('%s: message empieza con el operationId y el status', (_, e) => {
    expect(e.message.startsWith(`${OP} (HTTP ${e.status})`)).toBe(true);
  });

  test('conserva operacion, status, cabeceras y cuerpo', () => {
    const cabeceras = new Headers({ 'X-Codigo-Error': 'SII_ERROR_CXN', 'Retry-After': '30' });
    const e = errorDeRespuesta(OP, 500, cabeceras, 'SII_ERROR_CXN:No hay conexión');
    expect(e.operacion).toBe(OP);
    expect(e.status).toBe(500);
    expect(e.cabeceras).toBe(cabeceras);
    expect(e.cabeceras.get('Retry-After')).toBe('30');
    expect(e.cuerpo).toBe('SII_ERROR_CXN:No hay conexión');
  });

  test('message incluye el código y el mensaje', () => {
    const e = clasificar(500, 'UKN:UNKNOWN_ERROR_CAF:falló');
    expect(e.message).toBe(`${OP} (HTTP 500) UKN:UNKNOWN_ERROR_CAF: falló`);
  });

  test('X-Reintentable con un valor fuera de si/no/desconocido queda null', () => {
    const e = clasificar(500, 'X:y', { 'X-Codigo-Error': 'X', 'X-Reintentable': 'quizas' });
    expect(e.reintentable).toBeNull();
  });

  test('X-Codigo-Error que no abre el cuerpo: el mensaje es el cuerpo entero', () => {
    const e = clasificar(500, 'Otro texto', { 'X-Codigo-Error': 'CERT_REQUERIDO', 'X-Reintentable': 'no' });
    expect(e).toMatchObject({ codigo: 'CERT_REQUERIDO', subcodigo: null, mensaje: 'Otro texto' });
  });
});

describe('urlDeAyuda', () => {
  const GUIA = 'https://developers.enrolamiento.cl/docs/errores-y-reintentos/';

  test('con código, apunta a su entrada del catálogo, venga de la cabecera o del cuerpo', () => {
    expect(clasificar(500, 'CERT_EXPIRADO:Vencido', { 'X-Codigo-Error': 'CERT_EXPIRADO' }).urlDeAyuda).toBe(`${GUIA}#error-CERT_EXPIRADO`);
    expect(clasificar(500, 'SII_ERROR_CXN:SUB:No hay conexión').urlDeAyuda).toBe(`${GUIA}#error-SII_ERROR_CXN`);
  });

  test('sin código, apunta a la guía', () => {
    for (const e of [clasificar(409, ''), clasificar(401, ''), clasificar(504, ''), clasificar(500, '{"Message":"x"}'), clasificar(500, 'texto')]) {
      expect(e.urlDeAyuda).toBe(GUIA);
    }
  });

  test('un código con caracteres raros en la cabecera no rompe la dirección', () => {
    const url = clasificar(500, 'x', { 'X-Codigo-Error': 'A B#C' }).urlDeAyuda;
    expect(url).toBe(`${GUIA}#error-A%20B%23C`);
    expect(new URL(url).hash).toBe('#error-A%20B%23C');
  });
});

describe('errores sin respuesta de la API', () => {
  test('ErrorDeConfiguracion lleva el mensaje dado', () => {
    const e = new ErrorDeConfiguracion('Falta ENROLAMIENTO_APIKEY');
    expect(e).toBeInstanceOf(EnrolamientoError);
    expect(e).not.toBeInstanceOf(ErrorDeApi);
    expect(e.name).toBe('ErrorDeConfiguracion');
    expect(e.message).toBe('Falta ENROLAMIENTO_APIKEY');
  });

  test('ErrorDeConexion lleva operacion, tiempoAgotado y la causa estándar', () => {
    const causa = new TypeError('fetch failed');
    const e = new ErrorDeConexion(OP, { tiempoAgotado: false, causa });
    expect(e).toBeInstanceOf(EnrolamientoError);
    expect(e).not.toBeInstanceOf(ErrorDeApi);
    expect(e.name).toBe('ErrorDeConexion');
    expect(e).toMatchObject({ operacion: OP, tiempoAgotado: false });
    expect(e.cause).toBe(causa);
    expect(e.message.startsWith(OP)).toBe(true);
  });

  test('ErrorDeConexion por tiempo agotado lo dice en el mensaje', () => {
    const e = new ErrorDeConexion(OP, { tiempoAgotado: true, causa: new Error('aborted') });
    expect(e.tiempoAgotado).toBe(true);
    expect(e.message).toMatch(/tiempo/);
  });
});

describe('los códigos nuevos de v1/portabilidad/sesiones (contrato 1.19.0)', () => {
  // Los dos 403 tal como los responde la API: código en X-Codigo-Error y al abrir el cuerpo, X-Reintentable: no.
  const CASOS = [
    [
      'PORTABILIDAD_NO_HABILITADA',
      { prueba: true },
      'La Portabilidad no está habilitada para su cuenta. Escríbanos a soporte@enrolamiento.cl.',
    ],
    [
      'PRODUCCION_NO_HABILITADA',
      { prueba: false },
      'Su cuenta todavía no crea sesiones reales. Complete Portabilidad › Pasar a producción en el portal, o mande prueba en true.',
    ],
  ] as const;

  test.each(CASOS)('%s es ErrorDeApi con código, no reintentable y sin reintento automático', async (codigo, clase, mensaje) => {
    let llamadas = 0;
    const fetch: typeof globalThis.fetch = async () => {
      llamadas += 1;
      return new Response(`${codigo}:${mensaje}`, {
        status: 403,
        headers: { 'X-Codigo-Error': codigo, 'X-Reintentable': 'no', 'Cache-Control': 'no-store' },
      });
    };
    const cliente = new Enrolamiento({ usuario: '77777777-7', apikey: 'clave-de-prueba', fetch, maxReintentos: 3 });
    const e = await cliente.portabilidad
      .sesiones({ rut: '11111111-1', referencia_externa: 'cliente-4821', ...clase })
      .then(() => null, (error: unknown) => error);

    expect(e).toBeInstanceOf(ErrorDeApi);
    expect(e).toBeInstanceOf(ErrorDeNegocio);
    expect(e).toMatchObject({ status: 403, codigo, subcodigo: null, mensaje, reintentable: 'no', operacion: 'portabilidad_v1_sesiones' });
    expect((e as ErrorDeApi).urlDeAyuda).toBe(`https://developers.enrolamiento.cl/docs/errores-y-reintentos/#error-${codigo}`);
    expect(llamadas).toBe(1);
    expect(OPERACIONES.portabilidad_v1_sesiones!.reintentable.nunca).toContain(codigo);
  });
});

describe('los errores de v1/portabilidad/estado (contrato 1.21.0)', () => {
  /** Un cliente cuyo `fetch` responde siempre `respuesta()` y cuenta las llamadas; `estado()` consulta 11111111-1. */
  function clienteQueResponde(respuesta: () => Response) {
    const cuenta = { llamadas: 0 };
    const fetch: typeof globalThis.fetch = async () => {
      cuenta.llamadas += 1;
      return respuesta();
    };
    const cliente = new Enrolamiento({ usuario: '77777777-7', apikey: 'clave-de-prueba', fetch, maxReintentos: 3 });
    const estado = () => cliente.portabilidad.estado({ rut: '11111111-1' }).then(() => null, (error: unknown) => error);
    return { cuenta, estado };
  }

  // Los dos 403 tal como los responde la API: código en X-Codigo-Error y al abrir el cuerpo, X-Reintentable: no.
  const CASOS_403 = [
    [
      'FUNCION_NO_CONTRATADA',
      'La funcion respaldo no esta contratada para esta cuenta. Activela en Mi plan: https://app.enrolamiento.cl/MiPlan.',
    ],
    [
      'PRODUCCION_NO_HABILITADA',
      'Su cuenta todavía no crea sesiones reales. Complete Portabilidad › Pasar a producción en el portal, o mande prueba en true.',
    ],
  ] as const;

  test.each(CASOS_403)('%s es ErrorDeNegocio con código, no reintentable y sin reintento automático', async (codigo, mensaje) => {
    const { cuenta, estado } = clienteQueResponde(
      () =>
        new Response(`${codigo}:${mensaje}`, {
          status: 403,
          headers: { 'X-Codigo-Error': codigo, 'X-Reintentable': 'no', 'Cache-Control': 'no-store' },
        }),
    );
    const e = await estado();

    expect(e).toBeInstanceOf(ErrorDeNegocio);
    expect(e).toMatchObject({ status: 403, codigo, subcodigo: null, mensaje, reintentable: 'no', operacion: 'portabilidad_v1_estado' });
    expect(cuenta.llamadas).toBe(1);
    expect(OPERACIONES.portabilidad_v1_estado!.reintentable.nunca).toContain(codigo);
  });

  test('FUNCION_NO_VERIFICABLE (503) se reintenta solo, respetando Retry-After, y la respuesta siguiente sale bien', async () => {
    let llamadas = 0;
    const estadoInicial = { rut: '11111111-1', paso: 2, pantalla: 'certificado', siguiente_consulta_en: 0 };
    const fetch: typeof globalThis.fetch = async () => {
      llamadas += 1;
      if (llamadas === 1) {
        return new Response(
          'FUNCION_NO_VERIFICABLE:No se pudo verificar si la funcion respaldo esta contratada para esta cuenta. Reintente en unos segundos.',
          {
            status: 503,
            headers: { 'X-Codigo-Error': 'FUNCION_NO_VERIFICABLE', 'X-Reintentable': 'si', 'Retry-After': '0' },
          },
        );
      }
      return new Response(JSON.stringify(estadoInicial), { status: 200, headers: { 'Content-Type': 'application/json' } });
    };
    const cliente = new Enrolamiento({ usuario: '77777777-7', apikey: 'clave-de-prueba', fetch, maxReintentos: 3 });

    expect(await cliente.portabilidad.estado({ rut: '11111111-1' })).toEqual(estadoInicial);
    expect(llamadas).toBe(2);
    expect(OPERACIONES.portabilidad_v1_estado!.reintentable.automatico).toContain('FUNCION_NO_VERIFICABLE');
  });

  test('ERROR_GENERAL (500) no se reintenta solo: es manual en el contrato', async () => {
    const { cuenta, estado } = clienteQueResponde(
      () =>
        new Response('ERROR_GENERAL:El RUT no puede ser nulo.', {
          status: 500,
          headers: { 'X-Codigo-Error': 'ERROR_GENERAL', 'X-Reintentable': 'no', 'Cache-Control': 'no-store' },
        }),
    );
    const e = await estado();

    expect(e).toBeInstanceOf(ErrorDeNegocio);
    expect(e).toMatchObject({ status: 500, codigo: 'ERROR_GENERAL', mensaje: 'El RUT no puede ser nulo.', operacion: 'portabilidad_v1_estado' });
    expect(cuenta.llamadas).toBe(1);
    expect(OPERACIONES.portabilidad_v1_estado!.reintentable.manual).toContain('ERROR_GENERAL');
  });

  test('el 404 sin cuerpo del widget apagado es ErrorDeNegocio sin código y no se reintenta', async () => {
    const { cuenta, estado } = clienteQueResponde(() => new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } }));
    const e = await estado();

    expect(e).toBeInstanceOf(ErrorDeNegocio);
    expect(e).toMatchObject({ status: 404, codigo: null, operacion: 'portabilidad_v1_estado' });
    expect(cuenta.llamadas).toBe(1);
  });
});

// Los tres textos fijos de sdk-conformance, GUIDELINES §5 «Los textos fijos»: exactos, los vectores comparan el texto
// completo.
const HTML_CON_MENSAJE =
  'El mensaje del error viene en HTML y no se muestra aquí; la respuesta completa está en el error.';
const HTML_DE_INTERMEDIARIO =
  'La API respondió con una página HTML y no con un error de la API; puede venir de un intermediario, como un firewall o un proxy.';
const NO_JSON_2XX =
  'La API respondió con éxito (status 2xx), pero con un cuerpo que no es JSON. La operación pudo realizarse: verifique su resultado antes de repetirla, porque repetirla podría hacerla dos veces (por ejemplo, timbrar folios otra vez). El SDK no la reintenta. La respuesta completa está en el error.';
const SIN_MENSAJE = 'La API respondió con un error sin mensaje.';

describe('esMarcado: la detección de HTML o XML de GUIDELINES §5 «HTML»', () => {
  test.each([
    ['<header>x', false],
    ['<bodyguard>', false],
    ['texto <html', true],
    ['<HTML>', true],
    ['\uFEFF<!doctype html>', true],
    ['\u00A0<!DOCTYPE html>', true],
    ['\u2003<p>', false],
    ['\u2003<html>', true],
    ['<?xml version="1.0"?>', true],
    ['<head>', true],
    ['x <head>', false],
  ])('%j da %s', (texto, esperado) => {
    expect(esMarcado(texto)).toBe(esperado);
  });

  test.each([
    // Blanco al comienzo: ASCII, NUL, U+00A0 y el BOM.
    ['\u00A0<!doctype html>', true],
    ['\0\t\n\r\v\f <head>', true],
    ['\uFEFF\u00A0 <?XML version="1.0"?>', true],
    // U+2003 no es blanco: tras él no decide el comienzo, decide «html o body en cualquier parte».
    ['\u2003<html>', true],
    ['\u2003<head><title>x</title></head>', false],
    ['\u2003<!doctype html>', false],
    // La etiqueta termina en un espacio ASCII, `>`, `/` o el fin del texto.
    ['<body/>', true],
    ['<html lang="es">', true],
    ['x<body\v>', true],
    ['x<body\f>', true],
    ['<html', true],
    ['x <BODY', true],
    // Un espacio que no es ASCII, o un NUL, después del nombre no cierra la etiqueta.
    ['x <html\u00A0>', false],
    ['x <body\u2003>', false],
    ['x <html\0>', false],
    ['x <htmlx>', false],
    // Las mayúsculas no importan, solo en ASCII: las letras de ancho completo no son la etiqueta.
    ['x <BOdY>', true],
    ['x <\uFF48\uFF54\uFF4D\uFF4C>', false],
    ['', false],
    ['texto plano', false],
  ])('%j da %s', (texto, esperado) => {
    expect(esMarcado(texto)).toBe(esperado);
  });

  test('es lineal: con cuatro veces más blanco antes de un texto que no es marcado, tarda menos de ocho veces más', () => {
    // Se compara n con 4n en la misma máquina, no contra un reloj fijo: un runner lento alarga las dos. El mínimo de
    // cinco corridas quita las pausas del recolector, y los 50 ms sueltos cubren la resolución del reloj. Un costo
    // cuadrático tarda unas 16 veces más con 4n, y con n ya cuesta cientos de milisegundos: no pasa.
    const tiempo = (n: number): number => {
      const texto = `${' \u00A0\uFEFF'.repeat(n)}x`;
      let minimo = Infinity;
      for (let corrida = 0; corrida < 5; corrida++) {
        const inicio = performance.now();
        expect(esMarcado(texto)).toBe(false);
        minimo = Math.min(minimo, performance.now() - inicio);
      }
      return minimo;
    };
    const n = 7000;
    expect(tiempo(4 * n)).toBeLessThan(8 * tiempo(n) + 50);
  });
});

describe('mensaje nunca trae HTML: una prueba por fila de la tabla de GUIDELINES §5', () => {
  test('con código en la cabecera y HTML tras CODIGO: «HTML con mensaje»', () => {
    const e = errorDeRespuesta('op', 500, new Headers({ 'X-Codigo-Error': 'X' }), 'X:<html><body>…</body></html>');
    expect(e).toBeInstanceOf(ErrorDeNegocio);
    expect(e).toMatchObject({ codigo: 'X', mensaje: HTML_CON_MENSAJE, cuerpo: 'X:<html><body>…</body></html>' });
  });

  test('con código en la cabecera y un cuerpo HTML que no empieza con el código: «HTML con mensaje»', () => {
    const e = clasificar(500, '<!DOCTYPE html><title>x</title>', { 'X-Codigo-Error': 'UKN' });
    expect(e).toMatchObject({ codigo: 'UKN', mensaje: HTML_CON_MENSAJE });
  });

  test('con CODIGO:SUBCODIGO: en el cuerpo y HTML después: «HTML con mensaje»', () => {
    const e = clasificar(500, 'UKN:UNKNOWN_ERROR_CAF: <body>x</body>');
    expect(e).toBeInstanceOf(ErrorDeNegocio);
    expect(e).toMatchObject({ codigo: 'UKN', subcodigo: 'UNKNOWN_ERROR_CAF', mensaje: HTML_CON_MENSAJE });
  });

  test('un 500 sin código con un cuerpo HTML: «HTML de intermediario»', () => {
    const cuerpo = '<html><body><h1>Request Rejected</h1></body></html>';
    const e = clasificar(500, cuerpo);
    expect(e).toBeInstanceOf(ErrorDeNegocio);
    expect(e).toMatchObject({ codigo: null, mensaje: HTML_DE_INTERMEDIARIO, cuerpo });
  });

  test('un 502 sin código con HTML tras un texto: «HTML de intermediario»', () => {
    expect(clasificar(502, 'Bad Gateway <html>').mensaje).toBe(HTML_DE_INTERMEDIARIO);
  });

  test('un 404 con JSON {"Message":"<html>…</html>"}: ErrorDeFramework con «HTML con mensaje»', () => {
    const cuerpo = '{"Message":"<html>…</html>"}';
    const e = clasificar(404, cuerpo);
    expect(e).toBeInstanceOf(ErrorDeFramework);
    expect(e).toMatchObject({ mensaje: HTML_CON_MENSAJE, cuerpo });
  });

  test('un 409 sin código con HTML: el texto por omisión del límite', () => {
    const e = clasificar(409, '<html><body>Too many</body></html>');
    expect(e).toBeInstanceOf(ErrorDeLimite);
    expect(e.mensaje).toBe('Se excedió el número de pedidos permitido.');
  });

  test('un 401 con {"Message":"<html>x</html>"}: el texto por omisión del 401', () => {
    const e = clasificar(401, '{"Message":"<html>x</html>"}');
    expect(e).toBeInstanceOf(ErrorDeAutenticacion);
    expect(e.mensaje).toBe('La API rechazó las credenciales.');
  });

  test('un 401 con un cuerpo HTML sin JSON: el texto por omisión del 401', () => {
    expect(clasificar(401, '  <html><body>401</body></html>  ').mensaje).toBe('La API rechazó las credenciales.');
  });

  test('un 504 sin código con HTML: su texto fijo de siempre', () => {
    expect(clasificar(504, '<html>Gateway Timeout</html>').mensaje).toBe(
      'La capa de entrada cortó el pedido a los 60 segundos; el pedido puede seguir en curso.',
    );
  });

  test('un mensaje vacío o en blanco sigue dando el texto por omisión de su familia', () => {
    expect(clasificar(500, 'UKN:', { 'X-Codigo-Error': 'UKN' }).mensaje).toBe(SIN_MENSAJE);
    expect(clasificar(500, 'UKN:SUB: \u00A0\uFEFF\0').mensaje).toBe(SIN_MENSAJE);
    expect(clasificar(400, '{"Message":"\\u0000\\u00a0"}').mensaje).toBe(SIN_MENSAJE);
    expect(clasificar(409, '\uFEFF\u00A0\0').mensaje).toBe('Se excedió el número de pedidos permitido.');
  });
});

describe('el recorte de la clasificación usa el blanco de GUIDELINES §5, no el trim() de JavaScript', () => {
  test('U+2003 no es blanco: un cuerpo de solo U+2003 es el mensaje', () => {
    expect(clasificar(500, '\u2003').mensaje).toBe('\u2003');
    expect(clasificar(401, '\u2003').mensaje).toBe('\u2003');
  });

  test('el 409 recorta NUL, U+00A0 y el BOM, pero no U+2003', () => {
    expect(clasificar(409, '\0\u00A0\uFEFF límite \n').mensaje).toBe('límite');
    expect(clasificar(409, '\u2003límite\u2003').mensaje).toBe('\u2003límite\u2003');
  });

  test('NUL, U+00A0 y el BOM son blanco en la revisión de un mensaje vacío', () => {
    for (const cuerpo of ['\0', '\0\0 \u00A0', '\uFEFF']) {
      expect(clasificar(500, cuerpo).mensaje, JSON.stringify(cuerpo)).toBe(SIN_MENSAJE);
    }
  });

  test('un cuerpo que empieza con BOM no abre con CODIGO: ni es JSON con Message', () => {
    expect(clasificar(500, '\uFEFFUKN:falló')).toMatchObject({ codigo: null, mensaje: '\uFEFFUKN:falló' });
    const e = clasificar(400, '\uFEFF{"Message":"x"}');
    expect(e).toBeInstanceOf(ErrorDeNegocio);
    expect(e).not.toBeInstanceOf(ErrorDeFramework);
  });

  test('X-Codigo-Error y X-Reintentable se recortan con U+00A0', () => {
    const e = clasificar(500, 'X:hola', { 'X-Codigo-Error': '\u00A0X\u00A0', 'X-Reintentable': '\u00A0SI\u00A0' });
    expect(e).toMatchObject({ codigo: 'X', mensaje: 'hola', reintentable: 'si' });
    expect(clasificar(500, 'x', { 'X-Codigo-Error': '\u00A0' }).codigo).toBeNull();
  });
});

describe('errorDeCuerpoNoJson', () => {
  test('es la clase base ErrorDeApi, con el status 2xx, sin código y con la respuesta completa', () => {
    const cabeceras = new Headers({ 'Content-Type': 'text/html' });
    const cuerpo = '\uFEFF<html><body>x</body></html>';
    const e = errorDeCuerpoNoJson('caf_v1_descargar', 200, cabeceras, cuerpo);
    expect(e).toBeInstanceOf(ErrorDeApi);
    expect(e).toBeInstanceOf(EnrolamientoError);
    expect(Object.getPrototypeOf(e)).toBe(ErrorDeApi.prototype);
    expect(e).toMatchObject({
      name: 'ErrorDeApi',
      operacion: 'caf_v1_descargar',
      status: 200,
      codigo: null,
      subcodigo: null,
      reintentable: null,
      mensaje: NO_JSON_2XX,
      cuerpo,
      urlDeAyuda: 'https://developers.enrolamiento.cl/docs/errores-y-reintentos/',
    });
    expect(e.cabeceras).toBe(cabeceras);
    expect(e.message).toBe(`caf_v1_descargar (HTTP 200): ${NO_JSON_2XX}`);
  });
});
