// El servidor local que imita la descarga de un respaldo, contra el servidor real en un puerto libre.

import { request } from 'node:http';
import { connect } from 'node:net';
import { afterEach, describe, expect, test } from 'vitest';
import { abrirDescargaLocal, type DescargaLocal } from '../src/cli/descarga-local.js';

const RUT = '11111111-1';
const ZIP = new Uint8Array([0x50, 0x4b, 0x05, 0x06, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
const CREDENCIALES = `Basic ${Buffer.from('usuario-de-prueba:clave-de-prueba').toString('base64')}`;

interface Respuesta {
  status: number;
  cabeceras: Record<string, string | string[] | undefined>;
  cuerpo: Buffer;
}

/** Un GET crudo con `node:http`, sin seguir redirecciones. */
function pedir(url: string, cabeceras: Record<string, string> = {}): Promise<Respuesta> {
  return new Promise((resolver, rechazar) => {
    const pedido = request(url, { method: 'GET', headers: cabeceras }, (respuesta) => {
      const trozos: Buffer[] = [];
      respuesta.on('data', (trozo: Buffer) => trozos.push(trozo));
      respuesta.on('end', () => resolver({ status: respuesta.statusCode ?? 0, cabeceras: respuesta.headers, cuerpo: Buffer.concat(trozos) }));
      respuesta.on('error', rechazar);
    });
    pedido.on('error', rechazar);
    pedido.end();
  });
}

/** Si la promesa sigue pendiente después de un rato corto. */
async function sigueEsperando(promesa: Promise<unknown>): Promise<boolean> {
  const pendiente = Symbol('pendiente');
  const ganador = await Promise.race([promesa, new Promise((listo) => setTimeout(() => listo(pendiente), 50))]);
  return ganador === pendiente;
}

const abiertas: DescargaLocal[] = [];
afterEach(async () => {
  await Promise.all(abiertas.splice(0).map((d) => d.cerrar()));
});

async function abrir(): Promise<DescargaLocal> {
  const descarga = await abrirDescargaLocal(ZIP, RUT);
  abiertas.push(descarga);
  return descarga;
}

async function urlFirmada(descarga: DescargaLocal): Promise<string> {
  const respuesta = await pedir(`${descarga.url}?formato=json`, { Authorization: CREDENCIALES });
  return (JSON.parse(respuesta.cuerpo.toString('utf8')) as { url: string }).url;
}

describe('abrirDescargaLocal', () => {
  test('escucha solo en 127.0.0.1, con la ruta de descarga de la API y un id de 32 hex', async () => {
    const descarga = await abrir();
    const url = new URL(descarga.url);
    expect(url.protocol).toBe('http:');
    expect(url.hostname).toBe('127.0.0.1');
    expect(Number(url.port)).toBeGreaterThan(0);
    expect(url.pathname).toMatch(/^\/v1\/respaldos\/[0-9a-f]{32}\/descargar$/);
    expect(descarga.pasos).toEqual([]);
  });

  test('cada apertura tiene otro id', async () => {
    const [una, otra] = await Promise.all([abrir(), abrir()]);
    expect(new URL(una.url).pathname).not.toBe(new URL(otra.url).pathname);
  });

  test('?formato=json con Authorization: Basic responde 200 con {url, vence}', async () => {
    const descarga = await abrir();
    const antes = Date.now();
    const respuesta = await pedir(`${descarga.url}?formato=json`, { Authorization: CREDENCIALES });
    expect(respuesta.status).toBe(200);
    expect(respuesta.cabeceras['content-type']).toMatch(/^application\/json/);
    const cuerpo = JSON.parse(respuesta.cuerpo.toString('utf8')) as { url: string; vence: string };
    expect(Object.keys(cuerpo)).toEqual(['url', 'vence']);
    const firmada = new URL(cuerpo.url);
    // Otro origen, como el almacenamiento real: un cliente que sigue redirecciones no le lleva Authorization.
    expect(firmada.hostname).toBe('127.0.0.1');
    expect(firmada.origin).not.toBe(new URL(descarga.url).origin);
    expect(firmada.pathname).not.toBe(new URL(descarga.url).pathname);
    const vence = Date.parse(cuerpo.vence);
    expect(vence - antes).toBeGreaterThanOrEqual(14 * 60_000);
    expect(vence - antes).toBeLessThanOrEqual(16 * 60_000);
    expect(descarga.pasos).toEqual(['url-pedida']);
  });

  test('?formato=json sin Authorization responde 401 y anota url-sin-credenciales', async () => {
    const descarga = await abrir();
    const respuesta = await pedir(`${descarga.url}?formato=json`);
    expect(respuesta.status).toBe(401);
    expect(descarga.pasos).toEqual(['url-sin-credenciales']);
  });

  test('un Authorization que no es Basic tampoco sirve', async () => {
    const descarga = await abrir();
    const respuesta = await pedir(`${descarga.url}?formato=json`, { Authorization: 'Bearer algo' });
    expect(respuesta.status).toBe(401);
    expect(descarga.pasos).toEqual(['url-sin-credenciales']);
  });

  test('sin formato y con Authorization responde 302 con la URL firmada en Location', async () => {
    const descarga = await abrir();
    const respuesta = await pedir(descarga.url, { Authorization: CREDENCIALES });
    expect(respuesta.status).toBe(302);
    const ubicacion = respuesta.cabeceras.location;
    expect(typeof ubicacion).toBe('string');
    expect(new URL(ubicacion as string).hostname).toBe('127.0.0.1');
    expect(new URL(ubicacion as string).origin).not.toBe(new URL(descarga.url).origin);
    expect(descarga.pasos).toEqual(['url-pedida']);

    const archivo = await pedir(ubicacion as string);
    expect(archivo.status).toBe(200);
  });

  test('la URL firmada sin Authorization entrega el zip entero y resuelve descargado', async () => {
    const descarga = await abrir();
    const firmada = await urlFirmada(descarga);
    const respuesta = await pedir(firmada);
    expect(respuesta.status).toBe(200);
    expect(respuesta.cabeceras['content-type']).toBe('application/zip');
    expect(respuesta.cabeceras['content-disposition']).toContain('mipyme-backup-11111111-1.zip');
    expect(respuesta.cabeceras['content-length']).toBe(String(ZIP.byteLength));
    expect(new Uint8Array(respuesta.cuerpo)).toEqual(ZIP);
    await expect(descarga.descargado).resolves.toBeUndefined();
    expect(descarga.pasos).toEqual(['url-pedida', 'archivo-entregado']);
  });

  test('la URL firmada con Authorization responde 400 y descargado sigue pendiente', async () => {
    const descarga = await abrir();
    const firmada = await urlFirmada(descarga);
    const respuesta = await pedir(firmada, { Authorization: CREDENCIALES });
    expect(respuesta.status).toBe(400);
    expect(descarga.pasos).toEqual(['url-pedida', 'archivo-con-authorization']);
    expect(await sigueEsperando(descarga.descargado)).toBe(true);
  });

  test('otra ruta, otro id u otro token responden 404', async () => {
    const descarga = await abrir();
    const firmada = new URL(await urlFirmada(descarga));
    const origen = new URL(descarga.url).origin;
    const otroId = descarga.url.replace(/[0-9a-f]{32}/, '0'.repeat(32));
    const otroToken = `${firmada.origin}${firmada.pathname.slice(0, -4)}abcd`;
    const firmadaEnLaApi = `${origen}${firmada.pathname}`;
    const apiEnElAlmacenamiento = `${firmada.origin}${new URL(descarga.url).pathname}?formato=json`;
    const sinAuthorization = [otroToken, `${firmada.href}x`, firmadaEnLaApi];

    for (const url of [`${origen}/`, `${origen}/v1/respaldos`, `${otroId}?formato=json`, ...sinAuthorization, apiEnElAlmacenamiento]) {
      const respuesta = await pedir(url, sinAuthorization.includes(url) ? {} : { Authorization: CREDENCIALES });
      expect(respuesta.status, url).toBe(404);
    }
    expect(descarga.pasos).toEqual(['url-pedida']);
    expect(await sigueEsperando(descarga.descargado)).toBe(true);
  });

  test('pasos nunca contiene el valor de Authorization', async () => {
    const descarga = await abrir();
    await pedir(`${descarga.url}?formato=json`);
    await pedir(`${descarga.url}?formato=json`, { Authorization: CREDENCIALES });
    const firmada = await urlFirmada(descarga);
    await pedir(firmada, { Authorization: CREDENCIALES });
    await pedir(firmada);
    const todo = descarga.pasos.join('\n');
    expect(descarga.pasos.length).toBeGreaterThan(0);
    expect(todo).not.toContain(CREDENCIALES);
    expect(todo).not.toContain(CREDENCIALES.slice('Basic '.length));
    for (const paso of descarga.pasos) {
      expect(['url-pedida', 'url-sin-credenciales', 'archivo-con-authorization', 'archivo-entregado']).toContain(paso);
    }
  });

  test('la URL firmada con Authorization resuelve fallida; la descarga buena no', async () => {
    const mala = await abrir();
    expect(await sigueEsperando(mala.fallida)).toBe(true);
    await pedir(await urlFirmada(mala), { Authorization: CREDENCIALES });
    await expect(mala.fallida).resolves.toBeUndefined();

    const buena = await abrir();
    await pedir(await urlFirmada(buena));
    await buena.descargado;
    expect(await sigueEsperando(buena.fallida)).toBe(true);
  });

  test('un pedido con una dirección que no se puede leer responde 400 y el servidor sigue', async () => {
    const descarga = await abrir();
    const firmada = new URL(await urlFirmada(descarga));
    for (const origen of [new URL(descarga.url), firmada]) {
      const primeraLinea = await new Promise<string>((resolver, rechazar) => {
        const socket = connect(Number(origen.port), '127.0.0.1', () => {
          socket.write('GET http://[ HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n');
        });
        let texto = '';
        socket.on('data', (trozo: Buffer) => (texto += trozo.toString('latin1')));
        socket.on('end', () => resolver(texto.split('\r\n')[0] ?? ''));
        socket.on('error', rechazar);
      });
      expect(primeraLinea, origen.origin).toMatch(/^HTTP\/1\.1 400 /);
    }
    expect((await pedir(`${descarga.url}?formato=json`, { Authorization: CREDENCIALES })).status).toBe(200);
    expect((await pedir(firmada.href)).status).toBe(200);
  });

  test('cerrar deja de escuchar, en los dos puertos', async () => {
    const descarga = await abrirDescargaLocal(ZIP, RUT);
    const firmada = await urlFirmada(descarga);
    await descarga.cerrar();
    await expect(pedir(`${descarga.url}?formato=json`, { Authorization: CREDENCIALES })).rejects.toThrow();
    await expect(pedir(firmada)).rejects.toThrow();
  });
});
