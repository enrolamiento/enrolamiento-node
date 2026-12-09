/**
 * La lectura del JSON de una respuesta, con la regla U3 de sdk-conformance (GUIDELINES §5, «Unicode mal formado»):
 * en un texto o una clave, cada surrogate sin pareja se lee como U+FFFD. Interno: el punto de entrada del paquete no
 * lo exporta.
 */

/** `String.prototype.isWellFormed` y `toWellFormed` (Node 20 o posterior; el piso del paquete es 22.12). */
interface TextoConForma {
  isWellFormed(): boolean;
  toWellFormed(): string;
}

/**
 * Un escape que puede dar un surrogate: `\u` seguido de `D` y de `8` a `F` (`\uD800`–`\uDFFF`, en mayúsculas o
 * minúsculas). Largo fijo, sin repeticiones: no retrocede.
 */
const ESCAPE_DE_SURROGATE = /\\u[dD][89abcdefABCDEF]/;

/**
 * `JSON.parse(texto)` con U3. Lanza lo mismo que `JSON.parse` si `texto` no es JSON, y nada más: la reparación nunca
 * lanza, así que U3 nunca vuelve error un JSON válido.
 *
 * El texto viene de `TextDecoder` (U1), que nunca deja un surrogate suelto: el único camino para que `JSON.parse`
 * produzca uno es un escape `\uD800`–`\uDFFF`. Si el texto no tiene ninguno, el valor se devuelve sin recorrerlo.
 * La búsqueda puede dar falsos positivos (`"\\ud800"`, la barra escapada, también calza): cuestan un recorrido que
 * no cambia nada, nunca un resultado distinto. Un falso negativo no existe: todo escape de surrogate calza.
 */
export function leerJson(texto: string): unknown {
  const valor: unknown = JSON.parse(texto);
  return ESCAPE_DE_SURROGATE.test(texto) ? sinSurrogatesSueltos(valor) : valor;
}

/**
 * `valor`, un resultado de `JSON.parse`, con cada surrogate suelto de sus textos y sus claves cambiado por U+FFFD
 * (`toWellFormed`). Un par alto y bajo queda como está.
 *
 * - Recorre de forma iterativa, con una pila propia: no tiene límite de profundidad y no lanza por anidamiento.
 * - Cambia en su lugar los arreglos y objetos de `valor`, que `JSON.parse` acaba de crear y nadie más tiene. Un
 *   objeto con una clave mal formada se rehace (ver `reparado`). `valor` sin nada que reparar se devuelve intacto, el
 *   mismo objeto.
 * - Lineal: cada texto, cada clave y cada contenedor se visita una vez (un objeto rehecho, dos).
 */
export function sinSurrogatesSueltos(valor: unknown): unknown {
  const pila: Pendiente[] = [];
  const raiz = reparado(valor, pila);
  for (let pendiente = pila.pop(); pendiente !== undefined; pendiente = pila.pop()) {
    const [contenedor, claves] = pendiente;
    if (claves === null) {
      const arreglo = contenedor as unknown[];
      for (let i = 0; i < arreglo.length; i++) arreglo[i] = reparado(arreglo[i], pila);
      continue;
    }
    const objeto = contenedor as Record<string, unknown>;
    for (const clave of claves) {
      const hijo = objeto[clave];
      const nuevo = reparado(hijo, pila);
      // `defineProperty` y no una asignación: con la clave `__proto__` (una propiedad propia, como la crea
      // `JSON.parse`) una asignación no llega al setter del prototipo, pero así no depende de eso.
      if (nuevo !== hijo) Object.defineProperty(objeto, clave, { value: nuevo });
    }
  }
  return raiz;
}

/** Un contenedor por recorrer, con sus claves (`null` si es un arreglo). */
type Pendiente = [contenedor: object, claves: string[] | null];

/**
 * Un paso, sin recursión:
 *
 * - un texto, bien formado;
 * - un arreglo, o un objeto con todas sus claves bien formadas: el mismo, que queda en `pila` para reparar su
 *   contenido;
 * - un objeto con una clave mal formada: uno nuevo, con las mismas propiedades en el mismo orden y las claves
 *   reparadas, que queda en `pila` para reparar su contenido. Las propiedades se definen con `defineProperty`, como
 *   las crea `JSON.parse`: una clave `__proto__` queda como propiedad propia y no cambia el prototipo, y un setter de
 *   `Object.prototype` no se llama. Si dos claves quedan iguales (`"\uD800"` y `"\uDC00"` dan las dos U+FFFD), gana
 *   la última, en el lugar de la primera: lo que hace `JSON.parse` con una clave repetida (U5);
 * - cualquier otro valor, el mismo.
 */
function reparado(valor: unknown, pila: Pendiente[]): unknown {
  if (typeof valor === 'string') return bienFormado(valor);
  if (typeof valor !== 'object' || valor === null) return valor;
  if (Array.isArray(valor)) {
    pila.push([valor, null]);
    return valor;
  }
  const objeto = valor as Record<string, unknown>;
  const claves = Object.keys(objeto);
  if (claves.every(estaBienFormado)) {
    pila.push([objeto, claves]);
    return objeto;
  }
  const nuevo: Record<string, unknown> = {};
  for (const clave of claves) {
    Object.defineProperty(nuevo, bienFormado(clave), { value: objeto[clave], writable: true, enumerable: true, configurable: true });
  }
  pila.push([nuevo, Object.keys(nuevo)]);
  return nuevo;
}

function estaBienFormado(texto: string): boolean {
  return (texto as unknown as TextoConForma).isWellFormed();
}

/**
 * `texto` con cada surrogate suelto cambiado por U+FFFD. Sin preguntar antes con `isWellFormed`: `toWellFormed` da
 * el mismo texto si ya está bien formado, y así un texto mal formado se recorre una vez y no dos.
 */
function bienFormado(texto: string): string {
  return (texto as unknown as TextoConForma).toWellFormed();
}
