// `enrolamiento webhooks enviar`: manda a un receptor un aviso firmado con un respaldo listo y deja que lo
// descargue de verdad, desde un servidor solo en 127.0.0.1 que imita la descarga de la API (descarga-local.ts).
// Sirve para armar el receptor de un ERP sin la API ni credenciales reales.
//
// Nunca se escribe el secreto, el contenido de `Authorization` ni la URL firmada.

import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { VERSION } from '../version.js';
import { webhooks } from '../webhooks.js';
import { abrirDescargaLocal, type DescargaLocal } from './descarga-local.js';
import { ErrorDeUso, SALIDA, type Entorno } from './main.js';
import { enviar, fechaDeAviso, leerDestino, paraMostrar, type Envio } from './webhooks-probar.js';

export const AYUDA_DE_WEBHOOKS_ENVIAR = `enrolamiento webhooks enviar: manda a su receptor un aviso con un respaldo para descargar, en su máquina.

Envía un aviso firmado como los firma Enrolamiento, con el respaldo MiPyme en «listo», y deja el respaldo de
ejemplo del paquete (empresa 11111111-1, 20 ventas y 10 compras) para descargar desde 127.0.0.1, en dos
puertos que imitan la descarga de la API: la URL del respaldo exige Authorization: Basic (no valida las
credenciales, solo las exige) y entrega una URL firmada en el otro puerto (en producción, el almacenamiento
es otro host), que se baja sin Authorization. El aviso trae "prueba": true como segunda clave, como los avisos
de prueba de Enrolamiento.

Uso:
  ENROLAMIENTO_WEBHOOK_SECRETO=<secreto> enrolamiento webhooks enviar <evento> --url <dirección> [opciones]

Eventos:
  certificacion.finalizada   El aviso de siempre: trae la resolución y el respaldo
  respaldo.finalizado        El respaldo que llega tarde, en su propio aviso

Opciones:
  --url <dirección>     Dónde escucha su receptor
  --esperar <segundos>  Cuánto se espera la descarga, de 1 a 3600. Por omisión, 120
  --permitir-remoto     Permite una dirección que no sea de esta máquina. La descarga sigue en 127.0.0.1
                        de esta máquina: su receptor tiene que alcanzarla, por ejemplo con un túnel al
                        localhost de esta máquina

El secreto se lee solo de ENROLAMIENTO_WEBHOOK_SECRETO, el mismo valor con el que corre su receptor.

Sale con 0 si su receptor respondió un 2xx y descargó el respaldo a tiempo, con 1 si no, y con 2 si falta
configuración o una opción está mal escrita.

Ejemplo:
  ENROLAMIENTO_WEBHOOK_SECRETO=secreto-de-prueba npx enrolamiento webhooks enviar certificacion.finalizada --url http://localhost:3000/webhooks`;

const EVENTOS = ['certificacion.finalizada', 'respaldo.finalizado'] as const;
type Evento = (typeof EVENTOS)[number];

const RUT = '11111111-1';
/** Lo que trae assets/respaldo-de-ejemplo.zip: una prueba lo compara con el archivo. */
const DOCUMENTOS = { emitidos: 20, recibidos: 10, faltantes: 0 };
const NUMERO_DE_RESOLUCION = 80;
const DIAS_DISPONIBLE = 90;
const DIA_MS = 86_400_000;
const ESPERA_POR_OMISION = '120';
/** Una hora: más que eso no ayuda a nadie, y `setTimeout` no admite cualquier número. */
const ESPERA_MAXIMA_S = 3600;

const ARCHIVO = new URL('../../assets/respaldo-de-ejemplo.zip', import.meta.url);

const PASOS: Record<string, string> = {
  'url-sin-credenciales': 'Su receptor pidió la URL del respaldo sin Authorization: Basic: respondió 401.',
  'url-pedida': 'Su receptor pidió la URL firmada, con Authorization: Basic.',
  'archivo-con-authorization': 'Su receptor pidió el archivo con el header Authorization: respondió 400.',
  'archivo-entregado': 'Su receptor descargó el respaldo',
};

function leerEvento(posicionales: string[]): Evento {
  if (posicionales.length === 0) throw new ErrorDeUso('Falta el evento: certificacion.finalizada o respaldo.finalizado.');
  if (posicionales.length > 1) throw new ErrorDeUso('Sobra un argumento: este comando recibe un solo evento.');
  const evento = EVENTOS.find((e) => e === posicionales[0]);
  // Sin repetir lo escrito: podría ser un secreto pegado en el lugar equivocado.
  if (evento === undefined) throw new ErrorDeUso('El evento debe ser certificacion.finalizada o respaldo.finalizado.');
  return evento;
}

function leerEspera(texto: string): number {
  const segundos = /^[1-9]\d{0,3}$/.test(texto) ? Number(texto) : NaN;
  if (!(segundos <= ESPERA_MAXIMA_S)) {
    throw new ErrorDeUso(`--esperar lleva los segundos que se espera la descarga: un entero de 1 a ${ESPERA_MAXIMA_S}, como 120.`);
  }
  return segundos;
}

/** `yyyy-MM-dd` en la hora de Chile, como las fechas del bloque `respaldo`. */
function dia(ms: number): string {
  return fechaDeAviso(ms).slice(0, 10);
}

function armarAviso(evento: Evento, urlDelRespaldo: string, bytes: number, secreto: string, ahora: number): Envio {
  const respaldo = {
    estado: 'listo',
    codigo: null,
    url: urlDelRespaldo,
    documentos: DOCUMENTOS,
    completo_hasta: dia(ahora),
    bytes,
    catalogo: 'normalizado',
    disponible_hasta: dia(ahora + DIAS_DISPONIBLE * DIA_MS),
  };
  const id = randomUUID();
  const fecha = fechaDeAviso(ahora);
  // `prueba: true` como segunda clave, como marca Enrolamiento sus avisos de prueba: el receptor puede distinguirlos.
  const cabeza = { evento, prueba: true, id, fecha, rut: RUT };
  const aviso =
    evento === 'certificacion.finalizada'
      ? { ...cabeza, resolucion: { numero: NUMERO_DE_RESOLUCION, fecha: dia(ahora) }, respaldo }
      : { ...cabeza, respaldo };
  const cuerpo = JSON.stringify(aviso);
  return {
    cuerpo,
    cabeceras: {
      'Content-Type': 'application/json; charset=utf-8',
      'User-Agent': `Enrolamiento-Webhooks/1.0 (prueba; enrolamiento-node/${VERSION})`,
      'X-Enrolamiento-Evento': evento,
      'X-Enrolamiento-Entrega': id,
      ...webhooks.firmar(cuerpo, secreto, fecha),
    },
  };
}

type FinDeLaEspera = 'descargado' | 'fallida' | 'vencida';

/**
 * Espera la descarga hasta `segundos`. Corta antes si el receptor pidió el archivo con `Authorization`: ese
 * mismo código no lo va a descargar, y esperar no cambia nada.
 */
async function esperarDescarga(descarga: DescargaLocal, segundos: number): Promise<FinDeLaEspera> {
  let reloj: ReturnType<typeof setTimeout> | undefined;
  const vencio = new Promise<'vencida'>((listo) => {
    reloj = setTimeout(() => listo('vencida'), segundos * 1000);
  });
  try {
    return await Promise.race([
      descarga.descargado.then(() => 'descargado' as const),
      descarga.fallida.then(() => 'fallida' as const),
      vencio,
    ]);
  } finally {
    clearTimeout(reloj);
  }
}

/** Una línea por cada paso que dio el receptor, con nombres fijos: nunca la URL firmada ni `Authorization`. */
function escribirPasos(pasos: readonly string[], bytes: number, entorno: Entorno): void {
  for (const paso of pasos) {
    entorno.salida(paso === 'archivo-entregado' ? `${PASOS[paso]}: ${bytes} bytes.` : (PASOS[paso] ?? paso));
  }
}

export async function webhooksEnviar(argumentos: string[], entorno: Entorno): Promise<number> {
  if (argumentos.some((a) => a === '--secreto' || a.startsWith('--secreto='))) {
    throw new ErrorDeUso('El secreto no va en una opción: defínalo en ENROLAMIENTO_WEBHOOK_SECRETO.');
  }
  const { values, positionals } = parseArgs({
    args: argumentos,
    options: {
      url: { type: 'string' },
      esperar: { type: 'string', default: ESPERA_POR_OMISION },
      'permitir-remoto': { type: 'boolean', default: false },
    },
    allowPositionals: true,
    strict: true,
  });

  const evento = leerEvento(positionals);
  if (values.url === undefined) throw new ErrorDeUso('Falta --url: la dirección donde escucha su receptor, como http://127.0.0.1:3000/webhooks');
  const url = leerDestino(values.url, values['permitir-remoto']);
  const espera = leerEspera(values.esperar);
  const secreto = entorno.env['ENROLAMIENTO_WEBHOOK_SECRETO'];
  if (!secreto) {
    throw new ErrorDeUso(
      'Falta ENROLAMIENTO_WEBHOOK_SECRETO: use el mismo valor con el que corre su receptor. Para probar puede ser cualquier texto.',
    );
  }

  const zip = await readFile(ARCHIVO);
  const descarga = await abrirDescargaLocal(zip, RUT);
  try {
    const respuesta = await enviar(url, armarAviso(evento, descarga.url, zip.byteLength, secreto, entorno.ahora()), entorno);
    if (respuesta.status === null) {
      entorno.error(
        respuesta.sinRespuesta === 'espera'
          ? `Su receptor no respondió el aviso en ${entorno.esperaDelReceptorMs / 1000} s: la entrega cuenta como fallida.`
          : `No se pudo conectar con ${paraMostrar(url)}: ¿está corriendo su receptor en esa dirección?`,
      );
      return SALIDA.falla;
    }
    entorno.salida(`Aviso ${evento} enviado a ${paraMostrar(url)}: respondió ${respuesta.status} en ${respuesta.ms} ms.`);
    if (respuesta.status < 200 || respuesta.status >= 300) {
      // Puede haber descargado antes de responder: se ve dónde llegó.
      escribirPasos(descarga.pasos, zip.byteLength, entorno);
      entorno.error(
        respuesta.status >= 300 && respuesta.status < 400
          ? 'Su receptor redirige: las redirecciones no se siguen y cuentan como falla. No se espera la descarga.'
          : 'Se esperaba un 2xx: Enrolamiento reintentaría este aviso. No se espera la descarga.',
      );
      return SALIDA.falla;
    }

    entorno.salida(`Esperando que su receptor descargue el respaldo, hasta ${espera} s.`);
    const fin = await esperarDescarga(descarga, espera);
    const pasos = [...descarga.pasos];
    escribirPasos(pasos, zip.byteLength, entorno);
    if (fin === 'descargado') {
      entorno.salida('Listo: su receptor aceptó el aviso y descargó el respaldo.');
      return SALIDA.bien;
    }

    entorno.error(
      fin === 'fallida'
        ? 'Su receptor no descargó el respaldo.'
        : `Su receptor no descargó el respaldo en ${espera} s.`,
    );
    if (pasos.includes('archivo-con-authorization')) {
      entorno.error(
        'La URL firmada se pide sin el header Authorization: lleva su propia firma, y el almacenamiento rechaza con 400 un pedido que trae las dos.',
      );
    } else if (pasos.includes('url-sin-credenciales') && !pasos.includes('url-pedida')) {
      entorno.error('La URL del respaldo se pide con Authorization: Basic, con su usuario y su APIKey.');
    } else if (pasos.length === 0) {
      entorno.error('No pidió la URL del respaldo: la descarga empieza por la «url» del bloque «respaldo» del aviso.');
    }
    return SALIDA.falla;
  } finally {
    await descarga.cerrar();
  }
}
