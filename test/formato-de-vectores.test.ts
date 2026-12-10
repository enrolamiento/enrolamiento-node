// El ejecutor de conformidad rechaza lo que no conoce (README de sdk-conformance, «Cómo se leen los vectores»).
// Corre con `npm test`, sin los vectores: los casos son mínimos y escritos aquí.

import { describe, expect, test } from 'vitest';
import { casosDe, casosDelCorpus, cuerpoSimulado } from './formato-de-vectores.js';

const LLAMADA = { operacion: 'certificaciones_v1_consultar', metodo: 'certificaciones.v1.consultar', params: { rut: '11111111-1' } };
const ESPERADO_DE_ERROR = {
  clase: 'ErrorDeNegocio',
  jerarquia: ['ErrorDeNegocio', 'ErrorDeApi', 'EnrolamientoError'],
  status: 500,
  codigo: null,
  subcodigo: null,
  mensaje: 'x',
  reintentable: null,
  operacion: 'certificaciones_v1_consultar',
  urlDeAyuda: 'https://developers.enrolamiento.cl/docs/errores-y-reintentos/',
};

function errores(version: number, respuesta: unknown, extra: Record<string, unknown> = {}) {
  return { version, casos: [{ nombre: 'caso', entrada: { ...LLAMADA, respuesta }, esperado: ESPERADO_DE_ERROR, ...extra }] };
}

function reintentos(version: number, respuestas: unknown[], esperado: Record<string, unknown> = { intentos: 1 }) {
  return { version, casos: [{ nombre: 'caso', entrada: { ...LLAMADA, respuestas }, esperado }] };
}

describe('version', () => {
  test.each([0, 3, '2', null])('errores.json con version %j se rechaza', (version) => {
    expect(() => casosDe('errores.json', errores(version as number, { status: 500, cuerpo: 'x' }))).toThrow(/formato/);
  });

  test('errores.json y reintentos.json en los formatos 1 y 2 se leen', () => {
    expect(casosDe('errores.json', errores(1, { status: 500, cuerpo: 'x' }))).toHaveLength(1);
    expect(casosDe('errores.json', errores(2, { status: 500, cuerpo: 'x' }))).toHaveLength(1);
    expect(casosDe('reintentos.json', reintentos(1, [{ red: true }]))).toHaveLength(1);
    expect(casosDe('reintentos.json', reintentos(2, [{ red: true }], { intentos: 1, datos: { a: 1 } }))).toHaveLength(1);
  });

  test('webhooks.json en el formato 2 se rechaza: su formato es el 1', () => {
    const caso = { nombre: 'x', entrada: { cuerpoBase64: '', cabeceras: {}, secreto: 's', ahora: 0 }, esperado: { valido: false, error: 'ErrorDeFirma' } };
    expect(casosDe('webhooks.json', { version: 1, casos: [caso] })).toHaveLength(1);
    expect(() => casosDe('webhooks.json', { version: 2, casos: [caso] })).toThrow(/formato 2/);
  });

  test('el corpus de UTF-8 con una version desconocida se rechaza', () => {
    const caso = { id: 1, tipo: 'fijo', bytesBase64: 'gA==', esperado: [0xfffd] };
    expect(casosDelCorpus({ version: 1, semilla: 1, casos: [caso] })).toHaveLength(1);
    expect(() => casosDelCorpus({ version: 2, semilla: 1, casos: [caso] })).toThrow(/formato 2/);
  });

  test('un archivo sin casos o con una clave de más arriba se rechaza', () => {
    expect(() => casosDe('errores.json', { version: 2, casos: [] })).toThrow(/no trae casos/);
    expect(() => casosDe('errores.json', { ...errores(2, { status: 500, cuerpo: 'x' }), extra: 1 })).toThrow(/claves desconocidas: extra/);
  });
});

describe('claves desconocidas en un caso', () => {
  test('en el caso', () => {
    expect(() => casosDe('errores.json', errores(2, { status: 500, cuerpo: 'x' }, { nota: 'x' }))).toThrow(/claves desconocidas: nota/);
  });

  test('en la respuesta: una errata de cuerpoBase64 no se lee como cuerpo vacío', () => {
    expect(() => casosDe('errores.json', errores(2, { status: 500, cuerpoBase46: 'gA==' }))).toThrow(/claves desconocidas: cuerpoBase46/);
  });

  test('cuerpoBase64 en el formato 1 es una clave desconocida', () => {
    expect(() => casosDe('errores.json', errores(1, { status: 500, cuerpoBase64: 'gA==' }))).toThrow(/claves desconocidas: cuerpoBase64/);
  });

  test('en el formato 2, una respuesta trae cuerpo o cuerpoBase64, exactamente uno', () => {
    expect(() => casosDe('errores.json', errores(2, { status: 500 }))).toThrow(/exactamente uno/);
    expect(() => casosDe('errores.json', errores(2, { status: 500, cuerpo: '', cuerpoBase64: '' }))).toThrow(/exactamente uno/);
  });

  test('cuerpoBase64 que no es base64 canónico se rechaza', () => {
    expect(() => casosDe('errores.json', errores(2, { status: 500, cuerpoBase64: 'gA' }))).toThrow(/canónico/);
  });

  test('en una respuesta de reintentos.json, y en una falla de red', () => {
    expect(() => casosDe('reintentos.json', reintentos(2, [{ status: 200, cuerpo: '{}', demora: 1 }]))).toThrow(/respuesta 1: claves desconocidas: demora/);
    expect(() => casosDe('reintentos.json', reintentos(2, [{ red: true, status: 200 }]))).toThrow(/claves desconocidas: status/);
    expect(() => casosDe('reintentos.json', reintentos(2, [{ red: false }]))).toThrow(/red tiene que ser true/);
  });

  test('en esperado: datos solo existe en el formato 2 de reintentos.json', () => {
    expect(() => casosDe('reintentos.json', reintentos(1, [{ red: true }], { intentos: 1, datos: 1 }))).toThrow(/claves desconocidas: datos/);
    expect(() => casosDe('reintentos.json', reintentos(2, [{ red: true }], { intentos: 1, lanzar: 'X' }))).toThrow(/claves desconocidas: lanzar/);
    expect(() => casosDe('errores.json', { version: 2, casos: [{ nombre: 'x', entrada: { ...LLAMADA, respuesta: { status: 500, cuerpo: 'x' } }, esperado: { ...ESPERADO_DE_ERROR, cuerpo: 'x' } }] })).toThrow(
      /claves desconocidas: cuerpo/,
    );
  });

  test('en entrada, y una clave obligatoria que falta', () => {
    expect(() => casosDe('errores.json', { version: 2, casos: [{ nombre: 'x', entrada: { ...LLAMADA, respuesta: { status: 500, cuerpo: 'x' }, ambiente: 0 }, esperado: ESPERADO_DE_ERROR }] })).toThrow(
      /entrada: claves desconocidas: ambiente/,
    );
    const { mensaje: _mensaje, ...sinMensaje } = ESPERADO_DE_ERROR;
    expect(() => casosDe('errores.json', { version: 2, casos: [{ nombre: 'x', entrada: { ...LLAMADA, respuesta: { status: 500, cuerpo: 'x' } }, esperado: sinMensaje }] })).toThrow(
      /faltan claves: mensaje/,
    );
  });

  test('en ambiente.json, parametros.json y webhooks.json', () => {
    const envio = { ...LLAMADA, ambienteDelCliente: null };
    expect(() => casosDe('ambiente.json', { version: 1, casos: [{ nombre: 'x', entrada: envio, esperado: { envia: false, error: 'E', pista: 1 } }] })).toThrow(/pista/);
    expect(() => casosDe('parametros.json', { version: 1, casos: [{ nombre: 'x', entrada: { ...envio, extra: 1 }, esperado: { envia: false, error: 'E' } }] })).toThrow(/extra/);
    const webhook = { cuerpoBase64: '', cabeceras: {}, secreto: 's', ahora: 0 };
    expect(() => casosDe('webhooks.json', { version: 1, casos: [{ nombre: 'x', entrada: { ...webhook, reloj: 0 }, esperado: { valido: true, evento: {} } }] })).toThrow(/reloj/);
  });

  test('en un caso del corpus', () => {
    expect(() => casosDelCorpus({ version: 1, semilla: 1, casos: [{ id: 1, tipo: 'fijo', bytesBase64: 'gA==', esperado: [], nota: 1 }] })).toThrow(/nota/);
  });
});

test('cuerpoSimulado: los bytes de cuerpoBase64, el texto de cuerpo o vacío', () => {
  expect(Array.from(cuerpoSimulado({ cuerpoBase64: 'gEE=' }) as Uint8Array)).toEqual([0x80, 0x41]);
  expect(cuerpoSimulado({ cuerpo: 'x' })).toBe('x');
  expect(cuerpoSimulado({})).toBe('');
});

describe('vectors-v4: el formato 2 de parametros.json y el 3 de reintentos.json', () => {
  const RUT = { operacion: 'certificaciones_v1_consultar', metodo: 'certificaciones.v1.consultar', params: { rut: '11111111-1' } };
  const ENVIA = { envia: true, metodoHttp: 'GET', ruta: '/v1/x', query: {}, cuerpo: null };
  function parametros(version: number, entrada: Record<string, unknown> = {}, esperado: Record<string, unknown> = ENVIA) {
    return { version, casos: [{ nombre: 'caso', entrada: { ...RUT, ambienteDelCliente: null, ...entrada }, esperado }] };
  }

  test('parametros.json lee las opciones, la query codificada y el User-Agent solo en el formato 2', () => {
    const entrada = { opcionesDelCliente: { cabeceras: { 'User-Agent': 'mi-erp/2.3' } }, opcionesDeLlamada: { cabeceras: { 'X-A': null } } };
    const esperado = { ...ENVIA, queryCodificada: { a: 'b%2B' }, userAgentDelIntegrador: null };
    expect(casosDe('parametros.json', parametros(2, entrada, esperado))).toHaveLength(1);
    expect(() => casosDe('parametros.json', parametros(1, entrada))).toThrow(/opcionesDelCliente/);
    expect(() => casosDe('parametros.json', parametros(1, {}, esperado))).toThrow(/queryCodificada/);
    expect(() => casosDe('ambiente.json', parametros(2))).toThrow(/formato/);
    expect(() => casosDe('ambiente.json', { ...parametros(1, entrada), version: 1 })).toThrow(/opcionesDelCliente/);
  });

  test('las opciones de un caso de envío traen solo cabeceras, de nombre a texto o null', () => {
    expect(() => casosDe('parametros.json', parametros(2, { opcionesDelCliente: { cabeceras: {}, timeoutMs: 1 } }))).toThrow(/timeoutMs/);
    expect(() => casosDe('parametros.json', parametros(2, { opcionesDeLlamada: {} }))).toThrow(/cabeceras/);
    expect(() => casosDe('parametros.json', parametros(2, { opcionesDeLlamada: { cabeceras: { 'X-A': 1 } } }))).toThrow(/cabeceras/);
  });

  test('reintentos.json lee sinDatos solo en el formato 3, siempre true y nunca con datos ni lanza', () => {
    expect(casosDe('reintentos.json', reintentos(3, [{ status: 200, cuerpo: '' }], { intentos: 1, sinDatos: true }))).toHaveLength(1);
    expect(() => casosDe('reintentos.json', reintentos(2, [{ status: 200, cuerpo: '' }], { intentos: 1, sinDatos: true }))).toThrow(/sinDatos/);
    for (const esperado of [
      { intentos: 1, sinDatos: false },
      { intentos: 1, sinDatos: true, datos: null },
      { intentos: 1, sinDatos: true, lanza: 'ErrorDeApi' },
    ]) {
      expect(() => casosDe('reintentos.json', reintentos(3, [{ status: 200, cuerpo: '' }], esperado))).toThrow(/sinDatos/);
    }
    expect(() => casosDe('reintentos.json', reintentos(4, [{ red: true }]))).toThrow(/formato/);
  });
});
