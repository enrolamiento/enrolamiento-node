// Dos servidores solo en 127.0.0.1 que imitan la descarga de un respaldo, como la describe la guía «Respaldos»
// (§Descargar): la API entrega una URL firmada y el almacenamiento entrega el archivo. Lo usa
// `webhooks enviar` para que el receptor del ERP descargue de verdad, sin la API ni credenciales reales.
//
// Cada uno escucha en su propio puerto, porque en producción el almacenamiento es otro host: un cliente que sigue
// el 302 con `Authorization` (fetch, requests) lo reenvía dentro del mismo origen y lo quita al cambiar de
// origen. Con un solo puerto, ese cliente recibiría aquí un 400 que en producción no recibe.
//
// Nunca se escribe ni se guarda el contenido de `Authorization` ni la URL firmada: `pasos` solo anota qué
// pasó, con nombres fijos.

import { randomBytes } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

export type PasoDeDescarga = 'url-pedida' | 'url-sin-credenciales' | 'archivo-con-authorization' | 'archivo-entregado';

export interface DescargaLocal {
  /** La `url` que va en el aviso: http://127.0.0.1:<puerto>/v1/respaldos/<id>/descargar */
  url: string;
  /** Se resuelve cuando el archivo se entregó entero. */
  descargado: Promise<void>;
  /** Se resuelve si el receptor pidió el archivo con `Authorization`: ese mismo código no lo va a descargar. */
  fallida: Promise<void>;
  /** Lo que pasó, en orden: 'url-pedida' | 'url-sin-credenciales' | 'archivo-con-authorization' | 'archivo-entregado'. */
  pasos: readonly string[];
  cerrar(): Promise<void>;
}

/** Lo que dura la URL firmada en la API real. */
const VIGENCIA_DE_LA_URL_MS = 15 * 60_000;

/** Responde con un texto corto que explica el rechazo, para quien está armando su ERP. */
function rechazar(respuesta: ServerResponse, status: number, mensaje: string, cabeceras: Record<string, string> = {}): void {
  respuesta.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', ...cabeceras }).end(`${mensaje}\n`);
}

/** Si el pedido trae un `Authorization: Basic`. No valida las credenciales: solo las exige. */
function traeBasic(pedido: IncomingMessage): boolean {
  return /^Basic\s+\S/i.test(pedido.headers.authorization ?? '');
}

/** Los pedidos que llegan a uno de los dos servidores: solo GET, y con una dirección que se pueda leer. */
function atender(manejar: (pedido: IncomingMessage, respuesta: ServerResponse, direccion: URL) => boolean) {
  return (pedido: IncomingMessage, respuesta: ServerResponse): void => {
    let direccion: URL;
    try {
      direccion = new URL(pedido.url ?? '/', 'http://127.0.0.1');
    } catch {
      rechazar(respuesta, 400, 'La dirección del pedido no se puede leer.');
      return;
    }
    if (pedido.method !== 'GET' || !manejar(pedido, respuesta, direccion)) rechazar(respuesta, 404, 'No existe.');
  };
}

/** Escucha en un puerto libre de 127.0.0.1 y devuelve su origen, `http://127.0.0.1:<puerto>`. */
async function escuchar(servidor: Server): Promise<string> {
  await new Promise<void>((listo, fallo) => {
    servidor.once('error', fallo);
    servidor.listen(0, '127.0.0.1', () => {
      servidor.off('error', fallo);
      listo();
    });
  });
  const { address, port } = servidor.address() as AddressInfo;
  return `http://${address}:${port}`;
}

function cerrarServidor(servidor: Server): Promise<void> {
  return new Promise<void>((listo) => {
    if (!servidor.listening) {
      listo();
      return;
    }
    servidor.close(() => listo());
    servidor.closeAllConnections();
  });
}

/**
 * Levanta los dos servidores, cada uno en un puerto libre de 127.0.0.1: el de la API y el del almacenamiento.
 * `zip` es el archivo que se entrega y `rut` va en su nombre (`mipyme-backup-<rut>.zip`). Hay que llamar a
 * `cerrar()` al terminar.
 */
export async function abrirDescargaLocal(zip: Uint8Array, rut: string): Promise<DescargaLocal> {
  const id = randomBytes(16).toString('hex');
  const token = randomBytes(24).toString('base64url');
  const rutaDeLaApi = `/v1/respaldos/${id}/descargar`;
  const rutaFirmada = `/almacenamiento/${token}`;
  const pasos: PasoDeDescarga[] = [];
  let avisarDescarga!: () => void;
  const descargado = new Promise<void>((resolver) => {
    avisarDescarga = resolver;
  });
  let avisarFalla!: () => void;
  const fallida = new Promise<void>((resolver) => {
    avisarFalla = resolver;
  });
  let origenDelAlmacenamiento = '';

  const api = createServer(
    atender((pedido, respuesta, direccion) => {
      if (direccion.pathname !== rutaDeLaApi) return false;
      if (!traeBasic(pedido)) {
        pasos.push('url-sin-credenciales');
        rechazar(respuesta, 401, 'Falta el header Authorization: Basic con su usuario y su APIKey.', {
          'WWW-Authenticate': 'Basic realm="enrolamiento"',
        });
        return true;
      }
      pasos.push('url-pedida');
      const firmada = `${origenDelAlmacenamiento}${rutaFirmada}`;
      if (direccion.searchParams.get('formato') === 'json') {
        const vence = new Date(Date.now() + VIGENCIA_DE_LA_URL_MS).toISOString();
        respuesta.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' }).end(JSON.stringify({ url: firmada, vence }));
      } else {
        respuesta.writeHead(302, { Location: firmada }).end();
      }
      return true;
    }),
  );

  const almacenamiento = createServer(
    atender((pedido, respuesta, direccion) => {
      if (direccion.pathname !== rutaFirmada) return false;
      // Como el almacenamiento real: la URL lleva su propia firma y un pedido que además trae
      // Authorization se rechaza con 400.
      if (pedido.headers.authorization !== undefined) {
        pasos.push('archivo-con-authorization');
        rechazar(respuesta, 400, 'La URL firmada se pide sin el header Authorization.');
        avisarFalla();
        return true;
      }
      respuesta.on('finish', () => {
        pasos.push('archivo-entregado');
        avisarDescarga();
      });
      respuesta
        .writeHead(200, {
          'Content-Type': 'application/zip',
          'Content-Disposition': `attachment; filename="mipyme-backup-${rut}.zip"`,
          'Content-Length': String(zip.byteLength),
        })
        .end(zip);
      return true;
    }),
  );

  const cerrar = async (): Promise<void> => {
    await Promise.all([cerrarServidor(api), cerrarServidor(almacenamiento)]);
  };

  let origenDeLaApi: string;
  try {
    origenDeLaApi = await escuchar(api);
    origenDelAlmacenamiento = await escuchar(almacenamiento);
  } catch (error) {
    await cerrar();
    throw error;
  }

  return {
    url: `${origenDeLaApi}${rutaDeLaApi}`,
    descargado,
    fallida,
    pasos,
    cerrar,
  };
}
