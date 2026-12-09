// Los vectores de conformidad de enrolamiento/sdk-conformance, corridos contra este SDK por su API pública: el
// cliente con un `fetch` simulado y `webhooks.verificar`/`webhooks.firmar`. Cómo se lee cada archivo está en el
// README de ese repositorio, «Cómo se leen los vectores».
//
// ENROLAMIENTO_VECTORES apunta a la carpeta `vectors/` de un checkout fijado a una etiqueta (hoy `vectors-v2`); sin
// la variable, la prueba se salta:
//
//   ENROLAMIENTO_VECTORES=../sdk-conformance/vectors npm run test:conformance

import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import * as sdk from '../src/index.js';
import { Enrolamiento, EnrolamientoError, ErrorDeApi, ErrorDeFirma, webhooks } from '../src/index.js';

const CARPETA = process.env.ENROLAMIENTO_VECTORES ? resolve(process.env.ENROLAMIENTO_VECTORES) : null;
/** Las credenciales dan lo mismo: un par fijo, nunca el entorno. */
const USUARIO = '11111111-1';
const APIKEY = 'apikey-de-prueba';
/** Los formatos de archivo que este ejecutor entiende. */
const VERSION_DEL_FORMATO = 1;
/** Paso del reloj simulado en los reintentos: muy por debajo del tiempo de espera de un intento (65 s). */
const PASO_DEL_RELOJ_MS = 1000;
/** Tope de pasos: la espera más larga de los vectores (60 s más hasta 10 s al azar) cabe con holgura. */
const PASOS_MAXIMOS = 500;

type Params = Record<string, unknown>;
type Cabeceras = Record<string, string>;
interface Caso<E, S> {
  nombre: string;
  entrada: E;
  esperado: S;
}
interface RespuestaSimulada {
  red?: true;
  status?: number;
  cabeceras?: Cabeceras;
  cuerpo?: string;
}
interface EntradaDeLlamada {
  operacion: string;
  metodo: string;
  params: Params;
}
type EntradaDeEnvio = EntradaDeLlamada & { ambienteDelCliente: number | null };
type EsperadoDeEnvio =
  | { envia: true; metodoHttp: string; ruta: string; query: Record<string, string>; cuerpo: unknown; cabeceras?: Cabeceras }
  | { envia: false; error: string; sugerencia?: string | null };
type EntradaDeError = EntradaDeLlamada & { respuesta: RespuestaSimulada };
interface EsperadoDeError {
  clase: string;
  jerarquia: string[];
  status: number;
  codigo: string | null;
  subcodigo: string | null;
  mensaje: string;
  reintentable: string | null;
  operacion: string;
  urlDeAyuda: string;
}
type EntradaDeReintento = EntradaDeLlamada & { opcionesDelCliente?: Record<string, unknown>; respuestas: RespuestaSimulada[] };
interface EsperadoDeReintento {
  intentos: number;
  lanza?: string;
}
interface EntradaDeWebhook {
  cuerpoBase64: string;
  cabeceras: Cabeceras;
  secreto: string;
  ahora: number;
  toleranciaMs?: number;
}
type EsperadoDeWebhook = { valido: true; evento: unknown } | { valido: false; error: string };

function leer<E, S>(archivo: string): Caso<E, S>[] {
  const vectores = JSON.parse(readFileSync(join(CARPETA!, archivo), 'utf8')) as { version: number; casos: Caso<E, S>[] };
  if (vectores.version !== VERSION_DEL_FORMATO) {
    throw new Error(`${archivo}: formato ${vectores.version}; este ejecutor entiende el ${VERSION_DEL_FORMATO}`);
  }
  if (vectores.casos.length === 0) throw new Error(`${archivo}: no trae casos`);
  return vectores.casos;
}

interface PedidoVisto {
  url: URL;
  metodo: string | undefined;
  cabeceras: Headers;
  cuerpo: unknown;
}

/**
 * Llama a `entrada.metodo` con un cliente cuyo `fetch` devuelve `respuestas` en orden, una por intento. Devuelve
 * los pedidos que llegaron a la red y lo que lanzó el SDK (`null` si terminó bien).
 */
async function llamar(
  entrada: EntradaDeLlamada,
  { ambiente = null, opciones = {}, respuestas }: { ambiente?: number | null; opciones?: Record<string, unknown>; respuestas: RespuestaSimulada[] },
  esperarLlamada: (llamada: Promise<unknown>) => Promise<void> = async (llamada) => {
    await llamada;
  },
): Promise<{ pedidos: PedidoVisto[]; error: unknown }> {
  const pedidos: PedidoVisto[] = [];
  let agotada = false;
  const fetchSimulado = async (url: string | URL | Request, init?: RequestInit): Promise<Response> => {
    pedidos.push({ url: new URL(String(url)), metodo: init?.method, cabeceras: new Headers(init?.headers), cuerpo: init?.body ?? null });
    const respuesta = respuestas[pedidos.length - 1];
    if (respuesta === undefined) {
      agotada = true;
      throw new TypeError('secuencia de respuestas agotada');
    }
    if (respuesta.red) throw new TypeError('fetch failed');
    return new Response(respuesta.cuerpo ?? '', { status: respuesta.status, headers: respuesta.cabeceras ?? {} });
  };
  const deCliente: Record<string, unknown> = { usuario: USUARIO, apikey: APIKEY, fetch: fetchSimulado, ...opciones };
  if (ambiente !== null) deCliente.ambiente = ambiente;
  const cliente = new Enrolamiento(deCliente as ConstructorParameters<typeof Enrolamiento>[0]);
  const metodo = entrada.metodo.split('.').reduce<unknown>((objeto, nombre) => (objeto as Record<string, unknown>)?.[nombre], cliente);
  if (typeof metodo !== 'function') throw new Error(`El cliente no tiene el método ${entrada.metodo} (${entrada.operacion})`);

  let error: unknown = null;
  const llamada = (async () => {
    try {
      await (metodo as (params: Params) => Promise<unknown>)(entrada.params);
    } catch (e) {
      error = e;
    }
  })();
  await esperarLlamada(llamada);
  expect(agotada, 'el SDK pidió más respuestas que las simuladas').toBe(false);
  return { pedidos, error };
}

/** Comprueba que el SDK lanzó un error de la clase `clase`, exportada y dentro de `EnrolamientoError`. */
function esperarClase(error: unknown, clase: string): void {
  expect(error).toBeInstanceOf(EnrolamientoError);
  const constructor = (sdk as Record<string, unknown>)[clase];
  expect(typeof constructor, `el SDK no exporta ${clase}`).toBe('function');
  expect(error).toBeInstanceOf(constructor as new () => unknown);
  expect((error as Error).name).toBe(clase);
}

/** Decisión 6: el mensaje no contiene, como palabra, ningún valor de texto de `params` de 4 caracteres o más. */
function esperarMensajeSinValores(mensaje: string, params: Params): void {
  for (const valor of Object.values(params)) {
    if (typeof valor !== 'string' || valor.length < 4) continue;
    const escapado = valor.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const comoPalabra = new RegExp(`(?<![\\p{L}\\p{N}_-])${escapado}(?![\\p{L}\\p{N}_-])`, 'u');
    expect(comoPalabra.test(mensaje), 'el mensaje repite el valor de un parámetro').toBe(false);
  }
}

/** Las cabeceras `X-` del pedido, con el nombre en minúsculas. */
function cabecerasX(cabeceras: Headers): Cabeceras {
  const resultado: Cabeceras = {};
  for (const [nombre, valor] of cabeceras) if (nombre.startsWith('x-')) resultado[nombre] = valor;
  return resultado;
}

async function correrEnvio({ entrada, esperado }: Caso<EntradaDeEnvio, EsperadoDeEnvio>): Promise<void> {
  const respuestaOk = { status: 200, cabeceras: { 'Content-Type': 'application/json' }, cuerpo: '{}' };
  const { pedidos, error } = await llamar(entrada, { ambiente: entrada.ambienteDelCliente, respuestas: [respuestaOk] });
  if (esperado.envia) {
    expect(error).toBeNull();
    expect(pedidos).toHaveLength(1);
    const [pedido] = pedidos as [PedidoVisto];
    expect(pedido.metodo).toBe(esperado.metodoHttp);
    expect(pedido.url.pathname).toBe(esperado.ruta);
    expect(Object.fromEntries(pedido.url.searchParams)).toEqual(esperado.query);
    expect(pedido.cuerpo === null ? null : JSON.parse(String(pedido.cuerpo))).toEqual(esperado.cuerpo);
    // Sin `cabeceras` en lo esperado, el pedido no lleva ninguna cabecera X-.
    expect(cabecerasX(pedido.cabeceras)).toEqual(esperado.cabeceras ?? {});
    return;
  }
  expect(pedidos).toHaveLength(0);
  esperarClase(error, esperado.error);
  const mensaje = (error as Error).message;
  esperarMensajeSinValores(mensaje, entrada.params);
  if (esperado.sugerencia !== undefined) {
    const sugerencias = [...mensaje.matchAll(/¿quiso decir `([^`]+)`\?/g)].map((m) => m[1]);
    expect(sugerencias).toEqual(esperado.sugerencia === null ? [] : [esperado.sugerencia]);
  }
}

/** La cadena de clases de un error, de la propia a `EnrolamientoError`. */
function jerarquia(error: object): string[] {
  const nombres: string[] = [];
  for (let proto = Object.getPrototypeOf(error); proto && proto !== Error.prototype; proto = Object.getPrototypeOf(proto)) {
    nombres.push((proto as { constructor: { name: string } }).constructor.name);
  }
  return nombres;
}

async function correrError({ entrada, esperado }: Caso<EntradaDeError, EsperadoDeError>): Promise<void> {
  const { pedidos, error } = await llamar(entrada, { opciones: { maxReintentos: 0 }, respuestas: [entrada.respuesta] });
  expect(pedidos).toHaveLength(1);
  esperarClase(error, esperado.clase);
  expect(error).toBeInstanceOf(ErrorDeApi);
  const deApi = error as ErrorDeApi;
  expect(jerarquia(deApi)).toEqual(esperado.jerarquia);
  expect({
    status: deApi.status,
    codigo: deApi.codigo,
    subcodigo: deApi.subcodigo,
    mensaje: deApi.mensaje,
    reintentable: deApi.reintentable,
    operacion: deApi.operacion,
    urlDeAyuda: deApi.urlDeAyuda,
  }).toEqual({
    status: esperado.status,
    codigo: esperado.codigo,
    subcodigo: esperado.subcodigo,
    mensaje: esperado.mensaje,
    reintentable: esperado.reintentable,
    operacion: esperado.operacion,
    urlDeAyuda: esperado.urlDeAyuda,
  });
}

/**
 * Las esperas entre intentos no son parte de lo esperado (README de los vectores): el reloj es simulado y avanza de
 * a `PASO_DEL_RELOJ_MS` hasta que la llamada termina. El paso es mucho menor que el tiempo de espera de un intento,
 * así que ese temporizador nunca vence: el `fetch` simulado responde antes del paso siguiente.
 */
async function conRelojSimulado(llamada: Promise<unknown>): Promise<void> {
  let terminada = false;
  void llamada.finally(() => {
    terminada = true;
  });
  for (let paso = 0; !terminada; paso++) {
    if (paso >= PASOS_MAXIMOS) throw new Error('la llamada no terminó con el reloj simulado');
    await vi.advanceTimersByTimeAsync(PASO_DEL_RELOJ_MS);
  }
  await llamada;
}

async function correrReintento({ entrada, esperado }: Caso<EntradaDeReintento, EsperadoDeReintento>): Promise<void> {
  const { pedidos, error } = await llamar(entrada, { opciones: entrada.opcionesDelCliente, respuestas: entrada.respuestas }, conRelojSimulado);
  expect(pedidos).toHaveLength(esperado.intentos);
  if (esperado.lanza === undefined) {
    expect(error).toBeNull();
  } else {
    esperarClase(error, esperado.lanza);
  }
}

/** El valor de la cabecera `nombre`, sin distinguir mayúsculas. */
function cabecera(cabeceras: Cabeceras, nombre: string): string | undefined {
  return Object.entries(cabeceras).find(([clave]) => clave.toLowerCase() === nombre.toLowerCase())?.[1];
}

function minusculas(cabeceras: Cabeceras): Cabeceras {
  return Object.fromEntries(Object.entries(cabeceras).map(([nombre, valor]) => [nombre.toLowerCase(), valor]));
}

function correrWebhook({ entrada, esperado }: Caso<EntradaDeWebhook, EsperadoDeWebhook>): void {
  const cuerpo = Buffer.from(entrada.cuerpoBase64, 'base64');
  const opciones: { secreto: string; ahora: number; toleranciaMs?: number } = { secreto: entrada.secreto, ahora: entrada.ahora };
  if (entrada.toleranciaMs !== undefined) opciones.toleranciaMs = entrada.toleranciaMs;
  if (!esperado.valido) {
    let error: unknown = null;
    try {
      webhooks.verificar(new Uint8Array(cuerpo), entrada.cabeceras, opciones);
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(ErrorDeFirma);
    esperarClase(error, esperado.error);
    return;
  }
  expect(webhooks.verificar(new Uint8Array(cuerpo), entrada.cabeceras, opciones)).toEqual(esperado.evento);
  const fecha = cabecera(entrada.cabeceras, 'X-Enrolamiento-Fecha');
  expect(fecha).toBeDefined();
  const firmadas = webhooks.firmar(cuerpo.toString('utf8'), entrada.secreto, fecha!);
  expect(minusculas(firmadas)).toEqual(minusculas(entrada.cabeceras));
}

if (CARPETA === null) {
  const AVISO = 'conformidad: defina ENROLAMIENTO_VECTORES con la carpeta vectors/ de enrolamiento/sdk-conformance';
  // El reporte por omisión de vitest no nombra las pruebas saltadas, y oculta la consola de un archivo saltado: el
  // aviso va directo a stderr.
  process.stderr.write(`Se salta la ${AVISO}.\n`);
  test.skip(AVISO, () => {});
} else {
  describe('webhooks.json', () => {
    test.each(leer<EntradaDeWebhook, EsperadoDeWebhook>('webhooks.json').map((caso) => [caso.nombre, caso] as const))(
      '%s',
      (_nombre, caso) => correrWebhook(caso),
    );
  });

  describe('ambiente.json', () => {
    test.each(leer<EntradaDeEnvio, EsperadoDeEnvio>('ambiente.json').map((caso) => [caso.nombre, caso] as const))(
      '%s',
      (_nombre, caso) => correrEnvio(caso),
    );
  });

  describe('parametros.json', () => {
    test.each(leer<EntradaDeEnvio, EsperadoDeEnvio>('parametros.json').map((caso) => [caso.nombre, caso] as const))(
      '%s',
      (_nombre, caso) => correrEnvio(caso),
    );
  });

  describe('errores.json', () => {
    test.each(leer<EntradaDeError, EsperadoDeError>('errores.json').map((caso) => [caso.nombre, caso] as const))(
      '%s',
      (_nombre, caso) => correrError(caso),
    );
  });

  describe('reintentos.json', () => {
    beforeEach(() => {
      // Solo los temporizadores: el resto del reloj y las tareas de Node siguen reales, y el azar queda fijo para
      // que el recorrido sea siempre el mismo.
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      vi.spyOn(Math, 'random').mockReturnValue(0.5);
    });
    afterEach(() => {
      vi.useRealTimers();
      vi.restoreAllMocks();
    });
    test.each(leer<EntradaDeReintento, EsperadoDeReintento>('reintentos.json').map((caso) => [caso.nombre, caso] as const))(
      '%s',
      (_nombre, caso) => correrReintento(caso),
    );
  });
}
