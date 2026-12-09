import { leerJson } from './json.js';

/** Raíz de todos los errores que lanza el SDK. */
export class EnrolamientoError extends Error {
  override name = 'EnrolamientoError';
}

/** El SDK no puede armar el pedido: faltan credenciales, un parámetro de ruta o el ambiente. No se llamó a la API. */
export class ErrorDeConfiguracion extends EnrolamientoError {
  override name = 'ErrorDeConfiguracion';
}

/** No llegó respuesta de la API: la conexión falló o se agotó el tiempo de espera del SDK. */
export class ErrorDeConexion extends EnrolamientoError {
  override name = 'ErrorDeConexion';
  /** `true` si el SDK abortó el pedido al vencer su tiempo de espera; el pedido puede seguir en curso en la API. */
  readonly tiempoAgotado: boolean;
  /** `operationId` de la operación que se llamó. */
  readonly operacion: string;

  constructor(operacion: string, opciones: { tiempoAgotado: boolean; causa?: unknown }) {
    const detalle = opciones.tiempoAgotado
      ? 'se agotó el tiempo de espera sin respuesta de la API'
      : 'no se pudo conectar con la API';
    super(`${operacion}: ${detalle}`, opciones.causa === undefined ? undefined : { cause: opciones.causa });
    this.tiempoAgotado = opciones.tiempoAgotado;
    this.operacion = operacion;
  }
}

/** Valores de la cabecera `X-Reintentable`: la clasificación del código en el catálogo. */
export type Reintentable = 'si' | 'no' | 'desconocido';

/** Lo que `errorDeRespuesta` extrae de una respuesta de error. */
export interface DatosDeErrorDeApi {
  operacion: string;
  status: number;
  codigo: string | null;
  subcodigo: string | null;
  mensaje: string;
  reintentable: Reintentable | null;
  cabeceras: Headers;
  cuerpo: string;
}

const GUIA_DE_ERRORES = 'https://developers.enrolamiento.cl/docs/errores-y-reintentos/';

/**
 * La API respondió con un status que no es 2xx. Las subclases dicen de qué familia es. La clase base, sin subclase, es
 * además un 2xx cuyo cuerpo no es JSON: entonces `status` es el 2xx y `codigo` es `null`.
 */
export class ErrorDeApi extends EnrolamientoError {
  override name = 'ErrorDeApi';
  readonly status: number;
  /** Código del error (`X-Codigo-Error` o lo que abre el cuerpo `CODIGO:…`); `null` si no trae. */
  readonly codigo: string | null;
  /** Segundo segmento de `CODIGO:SUBCODIGO:mensaje`, si lo hay. */
  readonly subcodigo: string | null;
  /** Mensaje para mostrar a una persona. No decida por él: decida por `codigo`. */
  readonly mensaje: string;
  /** Cabecera `X-Reintentable`; `null` si no vino. Es la clasificación del catálogo, no la decisión de la operación. */
  readonly reintentable: Reintentable | null;
  /** Cabeceras de la respuesta. */
  readonly cabeceras: Headers;
  /** Cuerpo de la respuesta, completo, como texto. */
  readonly cuerpo: string;
  /** `operationId` de la operación que se llamó. */
  readonly operacion: string;
  /**
   * Dónde leer qué hacer con este error: la entrada de `codigo` en el catálogo de la guía «Errores y reintentos»,
   * o la guía misma si el error no trae código.
   */
  readonly urlDeAyuda: string;

  constructor(datos: DatosDeErrorDeApi) {
    const codigo = datos.codigo === null ? '' : ` ${datos.codigo}${datos.subcodigo === null ? '' : `:${datos.subcodigo}`}`;
    super(`${datos.operacion} (HTTP ${datos.status})${codigo}: ${datos.mensaje}`);
    this.status = datos.status;
    this.codigo = datos.codigo;
    this.subcodigo = datos.subcodigo;
    this.mensaje = datos.mensaje;
    this.reintentable = datos.reintentable;
    this.cabeceras = datos.cabeceras;
    this.cuerpo = datos.cuerpo;
    this.operacion = datos.operacion;
    this.urlDeAyuda = datos.codigo === null ? GUIA_DE_ERRORES : `${GUIA_DE_ERRORES}#error-${encodeURIComponent(datos.codigo)}`;
  }
}

/** 401: la API rechazó las credenciales o no las recibió. */
export class ErrorDeAutenticacion extends ErrorDeApi {
  override name = 'ErrorDeAutenticacion';
}

/** 409 sin `X-Codigo-Error`: se excedió el límite de pedidos. El pedido no se ejecutó. */
export class ErrorDeLimite extends ErrorDeApi {
  override name = 'ErrorDeLimite';
  /** Espera antes de reintentar, en milisegundos. */
  readonly reintentarEnMs = 60000 as const;
}

/** 504 sin `X-Codigo-Error`: la capa de entrada cortó el pedido a los 60 s. El pedido puede seguir en curso. */
export class ErrorDeTiempoAgotado extends ErrorDeApi {
  override name = 'ErrorDeTiempoAgotado';
}

/** Error de la plataforma web (cuerpo JSON con `Message`): ruta, verbo o parámetro inválido, o excepción no controlada. */
export class ErrorDeFramework extends ErrorDeApi {
  override name = 'ErrorDeFramework';
}

/** Error de negocio, con código o sin él; también cualquier respuesta que no calza en las otras familias. */
export class ErrorDeNegocio extends ErrorDeApi {
  override name = 'ErrorDeNegocio';
}

const CODIGO = /^([A-Z][A-Z0-9_]*):(.*)$/s;

/**
 * Blanco de la clasificación (sdk-conformance, GUIDELINES §5 «HTML»): espacio, `\t`, `\n`, `\r`, `\v`, `\f`, NUL,
 * U+00A0 y el BOM, y ningún otro. No es el `trim()` de JavaScript, que quita también U+2003 y otros.
 */
const BLANCO = new Set([' ', '\t', '\n', '\r', '\v', '\f', '\0', '\u00A0', '\uFEFF']);

/**
 * Marcado HTML o XML, copiado de `MARCADO` en enrolamiento-php (`ClasificadorDeErrores.php`): al comienzo, tras
 * blanco opcional (el de `BLANCO`), `<!doctype`, `<?xml` o la etiqueta `html`, `head` o `body`; o la etiqueta `html` o
 * `body` en cualquier parte. La etiqueta termina en un espacio ASCII (el `\s` de PCRE sin `u`: espacio, `\t`, `\n`,
 * `\v`, `\f`, `\r`), `>`, `/` o el fin del texto. Clases explícitas, sin `\s` y sin la bandera `u`: así `i` solo
 * iguala letras ASCII. Sin `m`, `^` y `$` son el comienzo y el fin del texto.
 */
const MARCADO =
  /^[ \t\n\r\x00\x0B\x0C\u00A0\uFEFF]*<(?:!doctype|\?xml|(?:html|head|body)(?=[ \t\n\x0B\x0C\r>\/]|$))|<(?:html|body)(?=[ \t\n\x0B\x0C\r>\/]|$)/i;

const MENSAJE_SIN_TEXTO = 'La API respondió con un error sin mensaje.';
/** Para un HTML que la API sí escribió: con código, o en el `Message` del framework. */
const MENSAJE_HTML = 'El mensaje del error viene en HTML y no se muestra aquí; la respuesta completa está en el error.';
/** Para un HTML sin código: la página no la escribió la API. */
const MENSAJE_HTML_DE_INTERMEDIARIO =
  'La API respondió con una página HTML y no con un error de la API; puede venir de un intermediario, como un firewall o un proxy.';
/** Para un 2xx cuyo cuerpo no es JSON. */
const MENSAJE_2XX_NO_JSON =
  'La API respondió con éxito (status 2xx), pero con un cuerpo que no es JSON. La operación pudo realizarse: ' +
  'verifique su resultado antes de repetirla, porque repetirla podría hacerla dos veces (por ejemplo, timbrar folios ' +
  'otra vez). El SDK no la reintenta. La respuesta completa está en el error.';

/**
 * Clasifica una respuesta de error de la API en su familia, en el orden de la guía
 * «Errores y reintentos», sección «Cómo leer un error». Nunca lanza.
 *
 * Un mensaje en HTML (la página de un WAF o de un proxy) nunca queda como `mensaje`: se usa un texto fijo. El cuerpo
 * completo sigue en `cuerpo`.
 */
export function errorDeRespuesta(operacion: string, status: number, cabeceras: Headers, cuerpo: string): ErrorDeApi {
  const codigoEnCabecera = recortar(cabeceras.get('X-Codigo-Error') ?? '') || null;
  const comun = { operacion, status, cabeceras, cuerpo, codigo: null, subcodigo: null, reintentable: null };
  const texto = recortar(cuerpo);

  if (status === 409 && codigoEnCabecera === null) {
    const porOmision = 'Se excedió el número de pedidos permitido.';
    return new ErrorDeLimite({ ...comun, mensaje: legible(texto, porOmision, porOmision) });
  }
  if (status === 401) {
    const porOmision = 'La API rechazó las credenciales.';
    const mensaje = legible(mensajeDeFramework(cuerpo) ?? texto, porOmision, porOmision);
    return new ErrorDeAutenticacion({ ...comun, mensaje });
  }
  if (status === 504 && codigoEnCabecera === null) {
    return new ErrorDeTiempoAgotado({
      ...comun,
      mensaje: 'La capa de entrada cortó el pedido a los 60 segundos; el pedido puede seguir en curso.',
    });
  }
  if (codigoEnCabecera !== null) {
    const reintentable = leerReintentable(cabeceras.get('X-Reintentable'));
    const resto = cuerpo.startsWith(`${codigoEnCabecera}:`) ? cuerpo.slice(codigoEnCabecera.length + 1) : null;
    const { subcodigo, mensaje } = resto === null ? { subcodigo: null, mensaje: cuerpo } : separarSubcodigo(resto);
    return new ErrorDeNegocio({
      ...comun,
      codigo: codigoEnCabecera,
      subcodigo,
      reintentable,
      mensaje: legible(mensaje, MENSAJE_SIN_TEXTO, MENSAJE_HTML),
    });
  }
  const mensajeFramework = mensajeDeFramework(cuerpo);
  if (mensajeFramework !== null) {
    return new ErrorDeFramework({ ...comun, mensaje: legible(mensajeFramework, MENSAJE_SIN_TEXTO, MENSAJE_HTML) });
  }
  const conCodigo = CODIGO.exec(cuerpo);
  if (conCodigo) {
    const { subcodigo, mensaje } = separarSubcodigo(conCodigo[2]!);
    return new ErrorDeNegocio({
      ...comun,
      codigo: conCodigo[1]!,
      subcodigo,
      mensaje: legible(mensaje, MENSAJE_SIN_TEXTO, MENSAJE_HTML),
    });
  }
  return new ErrorDeNegocio({ ...comun, mensaje: legible(cuerpo, MENSAJE_SIN_TEXTO, MENSAJE_HTML_DE_INTERMEDIARIO) });
}

/**
 * Un 2xx cuyo cuerpo no es JSON: la clase base `ErrorDeApi`, con el status recibido, sin código ni `reintentable`, y
 * la respuesta completa en `cabeceras` y `cuerpo`. El SDK nunca lo reintenta: la operación pudo realizarse.
 */
export function errorDeCuerpoNoJson(operacion: string, status: number, cabeceras: Headers, cuerpo: string): ErrorDeApi {
  return new ErrorDeApi({
    operacion,
    status,
    codigo: null,
    subcodigo: null,
    mensaje: MENSAJE_2XX_NO_JSON,
    reintentable: null,
    cabeceras,
    cuerpo,
  });
}

/**
 * `true` si `texto` es HTML o XML según GUIDELINES §5 «HTML»: empieza, tras blanco, con `<!doctype`, `<?xml` o la
 * etiqueta `html`, `head` o `body`, o tiene la etiqueta `html` o `body` en cualquier parte. Interna: el punto de
 * entrada del paquete no la exporta.
 */
export function esMarcado(texto: string): boolean {
  return MARCADO.test(texto);
}

/** `texto` sin el blanco de `BLANCO` al comienzo ni al final. */
function recortar(texto: string): string {
  let inicio = 0;
  let fin = texto.length;
  while (inicio < fin && BLANCO.has(texto[inicio]!)) inicio++;
  while (fin > inicio && BLANCO.has(texto[fin - 1]!)) fin--;
  return texto.slice(inicio, fin);
}

/** `SUBCODIGO:mensaje` → los dos; cualquier otro texto es mensaje sin subcódigo. */
function separarSubcodigo(resto: string): { subcodigo: string | null; mensaje: string } {
  const conSubcodigo = CODIGO.exec(resto);
  return conSubcodigo ? { subcodigo: conSubcodigo[1]!, mensaje: conSubcodigo[2]! } : { subcodigo: null, mensaje: resto };
}

/**
 * El `Message` de un cuerpo JSON del framework, o `null` si el cuerpo no es un objeto JSON con `Message` de texto. Un
 * surrogate escapado sin pareja se lee como U+FFFD (U3), en el `Message` y en las claves: no cambia la familia.
 */
function mensajeDeFramework(cuerpo: string): string | null {
  if (!recortar(cuerpo).startsWith('{')) return null;
  try {
    const json: unknown = leerJson(cuerpo);
    if (typeof json === 'object' && json !== null && 'Message' in json && typeof json.Message === 'string') {
      return json.Message;
    }
  } catch {
    // No era JSON: se sigue como texto plano.
  }
  return null;
}

function leerReintentable(valor: string | null): Reintentable | null {
  const v = recortar(valor ?? '').toLowerCase();
  return v === 'si' || v === 'no' || v === 'desconocido' ? v : null;
}

/**
 * `mensaje`, o `porOmision` si está vacío o en blanco, o `siEsHtml` si es HTML o XML: `mensaje` nunca queda vacío ni
 * trae la página de un WAF o de un proxy.
 */
function legible(mensaje: string, porOmision: string, siEsHtml: string): string {
  if (recortar(mensaje) === '') return porOmision;
  return esMarcado(mensaje) ? siEsHtml : mensaje;
}

/**
 * Un webhook no pasó la verificación: falta una cabecera, la firma no corresponde, la fecha está fuera
 * de la tolerancia o el cuerpo no es un evento. Responda con un 4xx y no procese la entrega.
 */
export class ErrorDeFirma extends EnrolamientoError {
  override name = 'ErrorDeFirma';
}
