// La forma de los vectores de enrolamiento/sdk-conformance que entiende el ejecutor de conformidad
// (test/conformance.test.ts): README de ese repositorio, «Cómo se leen los vectores». El ejecutor rechaza una
// `version` que no conoce y toda clave que no conoce, en el caso, en `entrada`, en `esperado` y en cada respuesta
// simulada: un ejecutor que ignorara `cuerpoBase64` correría el caso con el cuerpo vacío y pasaría sin probar nada.
// Las pruebas de este módulo están en test/formato-de-vectores.test.ts, y corren con `npm test`.

/** Los archivos de casos y las versiones de su formato que este ejecutor entiende. El formato 2 amplía el 1. */
export const VERSIONES_CONOCIDAS = {
  'webhooks.json': [1],
  'ambiente.json': [1],
  'parametros.json': [1, 2],
  'errores.json': [1, 2],
  'reintentos.json': [1, 2, 3],
} as const;

export type ArchivoDeCasos = keyof typeof VERSIONES_CONOCIDAS;

/** Las versiones del corpus de UTF-8 (`utf8-corpus.json`) que este ejecutor entiende. */
export const VERSIONES_DEL_CORPUS = [1] as const;

type Objeto = Record<string, unknown>;

function esObjeto(valor: unknown): valor is Objeto {
  return typeof valor === 'object' && valor !== null && !Array.isArray(valor);
}

/** Falla si `objeto` no es un objeto, le falta una de `obligatorias` o trae una clave fuera de `obligatorias` y `opcionales`. */
function comprobarClaves(donde: string, objeto: unknown, obligatorias: readonly string[], opcionales: readonly string[] = []): Objeto {
  if (!esObjeto(objeto)) throw new Error(`${donde}: no es un objeto`);
  const faltan = obligatorias.filter((clave) => !Object.hasOwn(objeto, clave));
  if (faltan.length > 0) throw new Error(`${donde}: faltan claves: ${faltan.join(', ')}`);
  const conocidas = new Set([...obligatorias, ...opcionales]);
  const desconocidas = Object.keys(objeto).filter((clave) => !conocidas.has(clave));
  if (desconocidas.length > 0) throw new Error(`${donde}: claves desconocidas: ${desconocidas.join(', ')}`);
  return objeto;
}

/**
 * Una respuesta simulada: `{ red: true }`, o `status` con `cabeceras` opcionales y el cuerpo. En el formato 2 el
 * cuerpo es `cuerpo` (texto) o `cuerpoBase64` (bytes), exactamente uno; en el formato 1, solo `cuerpo`, opcional.
 */
function comprobarRespuesta(donde: string, respuesta: unknown, version: number): void {
  if (esObjeto(respuesta) && Object.hasOwn(respuesta, 'red')) {
    comprobarClaves(donde, respuesta, ['red']);
    if (respuesta.red !== true) throw new Error(`${donde}: red tiene que ser true`);
    return;
  }
  if (version === 1) {
    comprobarClaves(donde, respuesta, ['status'], ['cabeceras', 'cuerpo']);
    return;
  }
  const objeto = comprobarClaves(donde, respuesta, ['status'], ['cabeceras', 'cuerpo', 'cuerpoBase64']);
  if (Object.hasOwn(objeto, 'cuerpo') === Object.hasOwn(objeto, 'cuerpoBase64')) {
    throw new Error(`${donde}: una respuesta trae cuerpo o cuerpoBase64, exactamente uno`);
  }
  if (Object.hasOwn(objeto, 'cuerpoBase64')) {
    const base64 = objeto.cuerpoBase64;
    if (typeof base64 !== 'string' || Buffer.from(base64, 'base64').toString('base64') !== base64) {
      throw new Error(`${donde}: cuerpoBase64 no es base64 canónico`);
    }
  }
}

/** Las opciones de un caso de envío (formato 2 de `parametros.json`): solo `cabeceras`, de nombre a texto o `null`. */
function comprobarOpciones(donde: string, opciones: unknown): void {
  const { cabeceras } = comprobarClaves(donde, opciones, ['cabeceras']);
  if (!esObjeto(cabeceras) || Object.values(cabeceras).some((valor) => valor !== null && typeof valor !== 'string')) {
    throw new Error(`${donde}: cabeceras no es un objeto de nombre a texto o null`);
  }
}

/** Comprueba un caso de `archivo` en el formato `version`. */
function comprobarCaso(archivo: ArchivoDeCasos, version: number, caso: unknown, indice: number): void {
  const nombre = esObjeto(caso) && typeof caso.nombre === 'string' ? caso.nombre : `#${indice}`;
  const donde = `${archivo}, caso «${nombre}»`;
  const { entrada, esperado } = comprobarClaves(donde, caso, ['nombre', 'entrada', 'esperado']);
  const llamada = ['operacion', 'metodo', 'params'];
  switch (archivo) {
    case 'webhooks.json': {
      comprobarClaves(`${donde}, entrada`, entrada, ['cuerpoBase64', 'cabeceras', 'secreto', 'ahora'], ['toleranciaMs']);
      const valido = esObjeto(esperado) && esperado.valido === true;
      comprobarClaves(`${donde}, esperado`, esperado, valido ? ['valido', 'evento'] : ['valido', 'error']);
      return;
    }
    case 'ambiente.json':
    case 'parametros.json': {
      // El formato 2 de parametros.json (vectors-v4) suma las cabeceras de las opciones, la query codificada y el
      // User-Agent del integrador.
      const formato2 = archivo === 'parametros.json' && version >= 2;
      const opciones = formato2 ? ['opcionesDelCliente', 'opcionesDeLlamada'] : [];
      const deEntrada = comprobarClaves(`${donde}, entrada`, entrada, [...llamada, 'ambienteDelCliente'], opciones);
      for (const clave of opciones) if (Object.hasOwn(deEntrada, clave)) comprobarOpciones(`${donde}, ${clave}`, deEntrada[clave]);
      const envia = esObjeto(esperado) && esperado.envia === true;
      const extras = formato2 ? ['queryCodificada', 'userAgentDelIntegrador'] : [];
      if (envia) comprobarClaves(`${donde}, esperado`, esperado, ['envia', 'metodoHttp', 'ruta', 'query', 'cuerpo'], ['cabeceras', ...extras]);
      else comprobarClaves(`${donde}, esperado`, esperado, ['envia', 'error'], ['sugerencia']);
      return;
    }
    case 'errores.json': {
      const deEntrada = comprobarClaves(`${donde}, entrada`, entrada, [...llamada, 'respuesta']);
      comprobarRespuesta(`${donde}, respuesta`, deEntrada.respuesta, version);
      comprobarClaves(`${donde}, esperado`, esperado, [
        'clase',
        'jerarquia',
        'status',
        'codigo',
        'subcodigo',
        'mensaje',
        'reintentable',
        'operacion',
        'urlDeAyuda',
      ]);
      return;
    }
    case 'reintentos.json': {
      const deEntrada = comprobarClaves(`${donde}, entrada`, entrada, [...llamada, 'respuestas'], ['opcionesDelCliente']);
      if (!Array.isArray(deEntrada.respuestas)) throw new Error(`${donde}: respuestas no es un arreglo`);
      deEntrada.respuestas.forEach((respuesta, i) => comprobarRespuesta(`${donde}, respuesta ${i + 1}`, respuesta, version));
      const deEsperado = comprobarClaves(
        `${donde}, esperado`,
        esperado,
        ['intentos'],
        version === 1 ? ['lanza'] : version === 2 ? ['lanza', 'datos'] : ['lanza', 'datos', 'sinDatos'],
      );
      // Formato 3: `sinDatos` es `true`, y nunca junto a `datos` ni a `lanza`.
      if (Object.hasOwn(deEsperado, 'sinDatos')) {
        if (deEsperado.sinDatos !== true) throw new Error(`${donde}: sinDatos tiene que ser true`);
        if (Object.hasOwn(deEsperado, 'datos') || Object.hasOwn(deEsperado, 'lanza')) {
          throw new Error(`${donde}: sinDatos no va con datos ni con lanza`);
        }
      }
      return;
    }
  }
}

/** Comprueba el contenido de `archivo` (ya leído como JSON) y devuelve sus casos. Falla ante lo que no conoce. */
export function casosDe<C>(archivo: ArchivoDeCasos, contenido: unknown): C[] {
  const { version, casos } = comprobarClaves(archivo, contenido, ['version', 'casos']);
  const conocidas: readonly number[] = VERSIONES_CONOCIDAS[archivo];
  if (typeof version !== 'number' || !conocidas.includes(version)) {
    throw new Error(`${archivo}: formato ${String(version)}; este ejecutor entiende el ${conocidas.join(' y el ')}`);
  }
  if (!Array.isArray(casos) || casos.length === 0) throw new Error(`${archivo}: no trae casos`);
  casos.forEach((caso, i) => comprobarCaso(archivo, version, caso, i));
  return casos as C[];
}

export interface CasoDelCorpus {
  id: number;
  tipo: string;
  bytesBase64: string;
  /** Los code points del texto decodificado. */
  esperado: number[];
}

/** Comprueba el corpus de UTF-8 (ya leído como JSON) y devuelve sus casos. Falla ante lo que no conoce. */
export function casosDelCorpus(contenido: unknown): CasoDelCorpus[] {
  const archivo = 'utf8-corpus.json';
  const { version, casos } = comprobarClaves(archivo, contenido, ['version', 'semilla', 'casos']);
  if (typeof version !== 'number' || !(VERSIONES_DEL_CORPUS as readonly number[]).includes(version)) {
    throw new Error(`${archivo}: formato ${String(version)}; este ejecutor entiende el ${VERSIONES_DEL_CORPUS.join(' y el ')}`);
  }
  if (!Array.isArray(casos) || casos.length === 0) throw new Error(`${archivo}: no trae casos`);
  casos.forEach((caso, i) => comprobarClaves(`${archivo}, caso #${i + 1}`, caso, ['id', 'tipo', 'bytesBase64', 'esperado']));
  return casos as CasoDelCorpus[];
}

/** El cuerpo que entrega el `fetch` simulado: los bytes de `cuerpoBase64` o el texto de `cuerpo` (vacío si no viene). */
export function cuerpoSimulado(respuesta: { cuerpo?: string; cuerpoBase64?: string }): Uint8Array<ArrayBuffer> | string {
  return respuesta.cuerpoBase64 !== undefined ? new Uint8Array(Buffer.from(respuesta.cuerpoBase64, 'base64')) : (respuesta.cuerpo ?? '');
}
