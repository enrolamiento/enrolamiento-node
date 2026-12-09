// La regla U3 de sdk-conformance (GUIDELINES §5, «Unicode mal formado»): en un texto o una clave del JSON, cada
// surrogate escapado sin pareja se lee como U+FFFD. Vale en el 2xx y en el `Message` del framework; nunca convierte
// un éxito en error ni cambia la familia del error.
//
// Los JSON van con String.raw: `\ud800` es el escape tal como llega en el cuerpo, seis caracteres, no un surrogate.

import fc from 'fast-check';
import { describe, expect, test, vi } from 'vitest';
import Enrolamiento from '../src/client.js';
import { ErrorDeApi, ErrorDeAutenticacion, ErrorDeFramework, ErrorDeNegocio, errorDeRespuesta } from '../src/errors.js';
import { leerJson, sinSurrogatesSueltos } from '../src/json.js';

const FFFD = '�';
const ALTO = String.fromCharCode(0xd800);
const BAJO = String.fromCharCode(0xdc00);

/** Todo texto y toda clave de `valor`, a cualquier profundidad. */
function textosYClaves(valor: unknown): string[] {
  const textos: string[] = [];
  const pendientes: unknown[] = [valor];
  while (pendientes.length > 0) {
    const actual = pendientes.pop();
    if (typeof actual === 'string') textos.push(actual);
    else if (Array.isArray(actual)) pendientes.push(...actual);
    else if (typeof actual === 'object' && actual !== null) {
      for (const clave of Object.keys(actual)) {
        textos.push(clave);
        pendientes.push((actual as Record<string, unknown>)[clave]);
      }
    }
  }
  return textos;
}

const bienFormado = (texto: string): boolean => (texto as unknown as { isWellFormed(): boolean }).isWellFormed();

describe('leerJson: una fila por caso de U3', () => {
  test.each([
    ['alto suelto', String.raw`"\ud800"`, FFFD],
    ['bajo suelto', String.raw`"\udc00"`, FFFD],
    ['el último alto y el primer bajo', String.raw`"􏿿"`, '\u{10FFFF}'],
    ['invertidos: bajo y luego alto son dos sueltos', String.raw`"\udc00\ud800"`, FFFD + FFFD],
    ['alto al final del texto', String.raw`"abc\ud800"`, `abc${FFFD}`],
    ['alto al comienzo', String.raw`"\ud800abc"`, `${FFFD}abc`],
    ['alto seguido de una A', String.raw`"\ud800A"`, `${FFFD}A`],
    ['alto seguido de una A escapada', String.raw`"\ud800A"`, `${FFFD}A`],
    ['alto seguido del texto literal \\udc00 (barra escapada)', String.raw`"\ud800\\udc00"`, `${FFFD}\\udc00`],
    ['alto seguido de un emoji sin escapar', String.raw`"\ud800` + '😀"', `${FFFD}😀`],
    ['dos altos seguidos', String.raw`"\ud800\ud800"`, FFFD + FFFD],
    ['dos altos y un bajo: el primero queda suelto', String.raw`"\ud83d😀"`, `${FFFD}😀`],
    ['par válido', String.raw`"😀"`, '😀'],
    ['par válido en mayúsculas', String.raw`"😀"`, '😀'],
    ['par válido con mayúsculas y minúsculas mezcladas', String.raw`"😀"`, '😀'],
    ['alto suelto en mayúsculas', String.raw`"\uD800"`, FFFD],
    ['bajo suelto en mayúsculas', String.raw`"\uDFFF"`, FFFD],
    ['la barra escapada: el texto literal \\ud800 no cambia', String.raw`"\\ud800"`, '\\ud800'],
    ['la barra escapada y luego un alto de verdad', String.raw`"\\\ud800"`, `\\${FFFD}`],
    ['sin escapes', '"Compañía Ñandú — 20 € 😀"', 'Compañía Ñandú — 20 € 😀'],
    ['\\uD7FF y \\uE000 no son surrogates', String.raw`"퟿"`, '퟿'],
  ])('%s', (_nombre, json, esperado) => {
    expect(leerJson(json)).toBe(esperado);
  });

  test('en una clave', () => {
    const valor = leerJson(String.raw`{"\ud800":1,"a\udc00b":2}`) as Record<string, unknown>;
    expect(Object.keys(valor)).toEqual([FFFD, `a${FFFD}b`]);
    expect(valor).toEqual({ [FFFD]: 1, [`a${FFFD}b`]: 2 });
  });

  test('las claves conservan su orden, y una clave reparada queda en su lugar', () => {
    const valor = leerJson(String.raw`{"z":1,"\ud800":2,"a":3}`) as Record<string, unknown>;
    expect(Object.keys(valor)).toEqual(['z', FFFD, 'a']);
  });

  test('dos claves que quedan iguales: gana la última, en el lugar de la primera, como una clave repetida (U5)', () => {
    const valor = leerJson(String.raw`{"\ud800":1,"a":2,"\udc00":3,"�":4}`) as Record<string, unknown>;
    expect(Object.keys(valor)).toEqual([FFFD, 'a']);
    expect(valor[FFFD]).toBe(4);
    expect(valor).toEqual(JSON.parse(String.raw`{"�":1,"a":2,"�":3,"�":4}`));
  });

  test('anidado en arreglos y objetos, a varios niveles', () => {
    const json = String.raw`[{"a":["x\udc00",{"b\ud800":"\ud800","c":[[["\udfff"]]]}],"d":"ok"},"\ud800",1,null,true]`;
    expect(leerJson(json)).toEqual([
      { a: [`x${FFFD}`, { [`b${FFFD}`]: FFFD, c: [[[FFFD]]] }], d: 'ok' },
      FFFD,
      1,
      null,
      true,
    ]);
  });

  test('__proto__ como clave: sigue siendo una propiedad propia y no cambia el prototipo', () => {
    const simple = leerJson(String.raw`{"__proto__":"\ud800"}`) as Record<string, unknown>;
    expect(Object.getPrototypeOf(simple)).toBe(Object.prototype);
    expect(Object.getOwnPropertyDescriptor(simple, '__proto__')).toEqual({ value: FFFD, writable: true, enumerable: true, configurable: true });

    // Con una clave reparada, el objeto se rehace: `__proto__` sigue siendo propia, con su objeto, que también se repara.
    const rehecho = leerJson(String.raw`{"__proto__":{"x\ud800":1,"polluted":true},"\udc00":2}`) as Record<string, unknown>;
    expect(Object.getPrototypeOf(rehecho)).toBe(Object.prototype);
    expect(Object.keys(rehecho)).toEqual(['__proto__', FFFD]);
    expect(Object.getOwnPropertyDescriptor(rehecho, '__proto__')!.value).toEqual({ [`x${FFFD}`]: 1, polluted: true });
    expect(({} as Record<string, unknown>)['polluted']).toBeUndefined();

    // Igual que hoy: el mismo objeto que da JSON.parse, con su `__proto__` propio.
    const sinReparar = leerJson('{"__proto__":{"a":1}}') as Record<string, unknown>;
    expect(Object.getOwnPropertyDescriptor(sinReparar, '__proto__')!.value).toEqual({ a: 1 });
    expect(Object.getPrototypeOf(sinReparar)).toBe(Object.prototype);
  });

  test('las propiedades reparadas siguen siendo de datos, escribibles, enumerables y configurables', () => {
    const valor = leerJson(String.raw`{"\ud800":1,"a":"\ud800"}`) as Record<string, unknown>;
    for (const clave of Object.keys(valor)) {
      expect(Object.getOwnPropertyDescriptor(valor, clave)).toMatchObject({ writable: true, enumerable: true, configurable: true });
    }
  });

  test('escalares sin texto quedan iguales', () => {
    expect(leerJson('42')).toBe(42);
    expect(leerJson('true')).toBe(true);
    expect(leerJson('null')).toBeNull();
    expect(leerJson(String.raw`[1, "\\ud800", null]`)).toEqual([1, '\\ud800', null]);
  });

  test('lo que no es JSON lanza el mismo SyntaxError que JSON.parse', () => {
    expect(() => leerJson(String.raw`{"a":"\ud800"`)).toThrow(SyntaxError);
    expect(() => leerJson(String.raw`"\ud8"`)).toThrow(SyntaxError);
    expect(() => leerJson('NaN')).toThrow(SyntaxError);
  });

  test('sin nada que reparar devuelve el mismo valor, sin copiarlo', () => {
    const valor = { a: ['x', { b: 'y' }], c: 1 };
    expect(sinSurrogatesSueltos(valor)).toBe(valor);
    expect(valor).toEqual({ a: ['x', { b: 'y' }], c: 1 });
  });

  test('sin escapes de surrogate en el texto, no recorre el valor', () => {
    const espia = vi.spyOn(Object, 'keys');
    try {
      leerJson('{"a":{"b":[{"c":"d"}]},"e":"\\\\u0041"}');
      expect(espia).not.toHaveBeenCalled();
      leerJson(String.raw`{"a":"\\ud800"}`);
      expect(espia).toHaveBeenCalled();
    } finally {
      espia.mockRestore();
    }
  });

  test('un arreglo se recorre por sus índices, sin pedir sus claves', () => {
    const espia = vi.spyOn(Object, 'keys');
    try {
      const arreglo = [ALTO, [BAJO, 'x'], 1];
      expect(sinSurrogatesSueltos(arreglo)).toBe(arreglo);
      expect(arreglo).toEqual([FFFD, [FFFD, 'x'], 1]);
      expect(espia).not.toHaveBeenCalled();
    } finally {
      espia.mockRestore();
    }
  });

  test('reparar un valor ya creado: textos, claves y anidados', () => {
    expect(sinSurrogatesSueltos(ALTO)).toBe(FFFD);
    expect(sinSurrogatesSueltos([BAJO, [ALTO + BAJO]])).toEqual([FFFD, ['\u{10000}']]);
    expect(sinSurrogatesSueltos({ [ALTO]: { [BAJO]: ALTO } })).toEqual({ [FFFD]: { [FFFD]: FFFD } });
    expect(sinSurrogatesSueltos(undefined)).toBeUndefined();
  });

  test('sin límite de profundidad: 100 000 niveles de arreglos y de objetos, sin desbordar la pila', () => {
    let arreglos: unknown = ALTO;
    let objetos: unknown = ALTO;
    for (let i = 0; i < 100_000; i++) {
      arreglos = [arreglos];
      objetos = { [i % 2 === 0 ? ALTO : 'k']: objetos };
    }
    let actual = sinSurrogatesSueltos(arreglos);
    for (let i = 0; i < 100_000; i++) actual = (actual as unknown[])[0];
    expect(actual).toBe(FFFD);
    let objeto = sinSurrogatesSueltos(objetos);
    for (let i = 100_000 - 1; i >= 0; i--) {
      const claves = Object.keys(objeto as object);
      expect(claves).toEqual([i % 2 === 0 ? FFFD : 'k']);
      objeto = (objeto as Record<string, unknown>)[claves[0]!];
    }
    expect(objeto).toBe(FFFD);
  });

  test('un JSON de 5000 niveles con un surrogate en el fondo', () => {
    const json = `${'['.repeat(5000)}"\\ud800"${']'.repeat(5000)}`;
    let actual = leerJson(json);
    for (let i = 0; i < 5000; i++) actual = (actual as unknown[])[0];
    expect(actual).toBe(FFFD);
  });
});

// Una pieza de un texto JSON: el carácter o los caracteres que da, y cómo se escriben en el JSON.
interface Pieza {
  valor: string;
  json: string;
}

/** Un code unit escrito como escape `\uXXXX`, en minúsculas o mayúsculas. */
const escapado = (unidad: number, mayusculas: boolean): string => {
  const hex = unidad.toString(16).padStart(4, '0');
  return `\\u${mayusculas ? hex.toUpperCase() : hex}`;
};

/** Escribe un carácter que no es surrogate tal cual, salvo `"`, `\` y los controles, que van escapados. */
const crudo = (caracter: string): string => {
  if (caracter === '"') return '\\"';
  if (caracter === '\\') return '\\\\';
  if (caracter.charCodeAt(0) < 0x20) return escapado(caracter.charCodeAt(0), false);
  return caracter;
};

const arbPieza: fc.Arbitrary<Pieza> = fc.oneof(
  // Un surrogate, siempre escapado: en el texto decodificado (U1) no puede venir crudo.
  fc.tuple(fc.integer({ min: 0xd800, max: 0xdfff }), fc.boolean()).map(([u, m]) => ({ valor: String.fromCharCode(u), json: escapado(u, m) })),
  // Un par válido, crudo o escapado.
  fc.tuple(fc.integer({ min: 0x10000, max: 0x10ffff }), fc.boolean(), fc.boolean()).map(([cp, escapar, m]) => {
    const valor = String.fromCodePoint(cp);
    return { valor, json: escapar ? escapado(valor.charCodeAt(0), m) + escapado(valor.charCodeAt(1), m) : valor };
  }),
  // Un code unit que no es surrogate, crudo o escapado.
  fc
    .tuple(fc.oneof(fc.integer({ min: 0, max: 0xd7ff }), fc.integer({ min: 0xe000, max: 0xffff })), fc.boolean(), fc.boolean())
    .map(([u, escapar, m]) => ({ valor: String.fromCharCode(u), json: escapar ? escapado(u, m) : crudo(String.fromCharCode(u)) })),
  // Lo que se parece a un escape de surrogate sin serlo: la barra escapada.
  fc.constantFrom('\\ud800', '\\uDC00', '\\', 'u', 'd8').map((texto) => ({ valor: texto, json: [...texto].map(crudo).join('') })),
);

const arbTexto: fc.Arbitrary<Pieza> = fc
  .array(arbPieza, { maxLength: 8 })
  .map((piezas) => ({ valor: piezas.map((p) => p.valor).join(''), json: `"${piezas.map((p) => p.json).join('')}"` }));

/** Un valor JSON como texto (`json`), y lo que U3 tiene que dar al leerlo (`esperado`), armado por otro camino. */
interface Generado {
  json: string;
  esperado: unknown;
}

const conForma = (texto: string): string => (texto as unknown as { toWellFormed(): string }).toWellFormed();

const { valor: arbGenerado } = fc.letrec<{ valor: Generado }>((tie) => ({
  valor: fc.oneof(
    { depthSize: 'small', withCrossShrink: true },
    arbTexto.map((t) => ({ json: t.json, esperado: conForma(t.valor) })),
    fc.integer().map((n) => ({ json: String(n), esperado: n })),
    fc.constantFrom<Generado>({ json: 'true', esperado: true }, { json: 'false', esperado: false }, { json: 'null', esperado: null }),
    fc.array(tie('valor'), { maxLength: 4 }).map((hijos) => ({ json: `[${hijos.map((h) => h.json).join(',')}]`, esperado: hijos.map((h) => h.esperado) })),
    fc
      .array(fc.tuple(fc.oneof(arbTexto, fc.constant({ valor: '__proto__', json: '"__proto__"' })), tie('valor')), { maxLength: 4 })
      .map((entradas) => ({
        json: `{${entradas.map(([k, v]) => `${k.json}:${v.json}`).join(',')}}`,
        // Object.fromEntries crea propiedades propias (también `__proto__`) y, con una clave repetida, gana la última
        // en el lugar de la primera: lo mismo que JSON.parse.
        esperado: Object.fromEntries(entradas.map(([k, v]) => [conForma(k.valor), v.esperado])),
      })),
  ),
}));

/** Igualdad exacta, con el orden de las claves y `__proto__` como propiedad propia. */
const exacto = (valor: unknown): string => JSON.stringify(valor);

describe('propiedades (fast-check)', () => {
  const PARAMETROS = { numRuns: 2000, seed: 20261209 };

  test('leerJson da lo que da el modelo: cada surrogate suelto, en un texto o una clave, es U+FFFD', () => {
    fc.assert(
      fc.property(arbGenerado, ({ json, esperado }) => {
        expect(exacto(leerJson(json))).toBe(exacto(esperado));
      }),
      PARAMETROS,
    );
  });

  test('la salida está siempre bien formada, en todo texto y toda clave', () => {
    fc.assert(
      fc.property(arbGenerado, ({ json }) => {
        expect(textosYClaves(leerJson(json)).every(bienFormado)).toBe(true);
      }),
      PARAMETROS,
    );
  });

  test('identidad: sin surrogates sueltos, leerJson da lo mismo que JSON.parse', () => {
    fc.assert(
      fc.property(arbGenerado, ({ json }) => {
        const parseado = JSON.parse(json) as unknown;
        fc.pre(textosYClaves(parseado).every(bienFormado));
        expect(exacto(leerJson(json))).toBe(exacto(parseado));
        expect(sinSurrogatesSueltos(parseado)).toBe(parseado);
      }),
      PARAMETROS,
    );
  });

  test('idempotencia: reparar lo reparado no cambia nada y devuelve el mismo valor', () => {
    fc.assert(
      fc.property(arbGenerado, ({ json }) => {
        const una = leerJson(json);
        const antes = exacto(una);
        expect(sinSurrogatesSueltos(una)).toBe(una);
        expect(exacto(una)).toBe(antes);
      }),
      PARAMETROS,
    );
  });

  test('el atajo no cambia el resultado: leerJson da lo mismo que recorrer siempre', () => {
    fc.assert(
      fc.property(arbGenerado, ({ json }) => {
        expect(exacto(leerJson(json))).toBe(exacto(sinSurrogatesSueltos(JSON.parse(json))));
      }),
      PARAMETROS,
    );
  });

  test('textos de code units al azar (con surrogates), escritos por JSON.stringify', () => {
    const unidades = fc.array(fc.oneof(fc.integer({ min: 0xd800, max: 0xdfff }), fc.integer({ min: 0, max: 0xffff })), { maxLength: 24 });
    fc.assert(
      fc.property(unidades, unidades, (a, b) => {
        const clave = String.fromCharCode(...a);
        const texto = String.fromCharCode(...b);
        const valor = leerJson(JSON.stringify({ [clave]: [texto] })) as Record<string, string[]>;
        expect(valor).toEqual({ [conForma(clave)]: [conForma(texto)] });
      }),
      PARAMETROS,
    );
  });
});

describe('en el cliente', () => {
  const USUARIO = '11111111-1';

  function cliente(respuesta: () => Response) {
    const fetch = vi.fn(async () => respuesta());
    const sdk = new Enrolamiento({ usuario: USUARIO, apikey: 'apikey-de-prueba', maxReintentos: 2, fetch });
    return { sdk, fetch };
  }

  const json = (cuerpo: string, status = 200): Response => new Response(cuerpo, { status, headers: { 'Content-Type': 'application/json' } });

  test('un 2xx con un surrogate suelto es éxito, con U+FFFD, también en un campo que la operación no lee', async () => {
    const { sdk, fetch } = cliente(() => json(String.raw`{"Rut":"11111111-1","Comentario":"a\ud800b","Extra":{"\udc00":["\uD800"]}}`));
    await expect(sdk.certificaciones.v1.consultar({ rut: USUARIO })).resolves.toEqual({
      Rut: '11111111-1',
      Comentario: `a${FFFD}b`,
      Extra: { [FFFD]: [FFFD] },
    });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  test('caf.descargar, que no se repite: un solo pedido y éxito', async () => {
    const { sdk, fetch } = cliente(() => json(String.raw`{"Caf":"\udfff"}`));
    const datos = await sdk.caf.descargar({ rut: USUARIO, tipoDocumento: 33, cantidad: 1, ambiente: 0, Data: 'x', Contrasenna: 'y' });
    expect(datos).toEqual({ Caf: FFFD });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  test('un 2xx con un BOM y un surrogate suelto es éxito', async () => {
    const { sdk } = cliente(() => json(`﻿${String.raw`"\ud800"`}`));
    await expect(sdk.certificaciones.v1.consultar({ rut: USUARIO })).resolves.toBe(FFFD);
  });

  test('la barra escapada llega como el texto literal', async () => {
    const { sdk } = cliente(() => json(String.raw`{"a":"\\ud800"}`));
    await expect(sdk.certificaciones.v1.consultar({ rut: USUARIO })).resolves.toEqual({ a: '\\ud800' });
  });

  test('un 2xx con un escape de surrogate cortado sigue sin ser JSON: la misma familia de siempre', async () => {
    const { sdk } = cliente(() => json(String.raw`{"a":"\ud8"}`));
    const error = await sdk.certificaciones.v1.consultar({ rut: USUARIO }).catch((e: unknown) => e);
    expect(Object.getPrototypeOf(error)).toBe(ErrorDeApi.prototype);
  });
});

describe('en el Message del framework', () => {
  const clasificar = (status: number, cuerpo: string): ErrorDeApi =>
    errorDeRespuesta('certificaciones_v1_consultar', status, new Headers({ 'Content-Type': 'application/json' }), cuerpo);

  test('un surrogate suelto en el Message: U+FFFD en mensaje, y el cuerpo tal como llegó', () => {
    const cuerpo = String.raw`{"Message":"No se encontr\ud800 el recurso."}`;
    const error = clasificar(404, cuerpo);
    expect(error).toBeInstanceOf(ErrorDeFramework);
    expect(error.mensaje).toBe(`No se encontr${FFFD} el recurso.`);
    expect(error.cuerpo).toBe(cuerpo);
  });

  test('un Message de solo un surrogate no es un mensaje vacío', () => {
    const error = clasificar(404, String.raw`{"Message":"\udc00"}`);
    expect(error).toBeInstanceOf(ErrorDeFramework);
    expect(error.mensaje).toBe(FFFD);
  });

  test('en el 401', () => {
    const error = clasificar(401, String.raw`{"Message":"Authorization has been denied\ud800"}`);
    expect(error).toBeInstanceOf(ErrorDeAutenticacion);
    expect(error.mensaje).toBe(`Authorization has been denied${FFFD}`);
  });

  test('un surrogate en otra clave o en otro campo no cambia la familia', () => {
    const error = clasificar(500, String.raw`{"Message":"x","\ud800":"\udc00","Detalle":["\ud800"]}`);
    expect(error).toBeInstanceOf(ErrorDeFramework);
    expect(error.mensaje).toBe('x');
  });

  test('la barra escapada en el Message queda literal', () => {
    expect(clasificar(500, String.raw`{"Message":"\\ud800"}`).mensaje).toBe('\\ud800');
  });

  test('un Message HTML con un surrogate sigue siendo HTML', () => {
    const error = clasificar(500, String.raw`{"Message":"<html>\ud800</html>"}`);
    expect(error).toBeInstanceOf(ErrorDeFramework);
    expect(error.mensaje).toBe('El mensaje del error viene en HTML y no se muestra aquí; la respuesta completa está en el error.');
  });

  test('un cuerpo que no es JSON con un escape de surrogate no es del framework', () => {
    const error = clasificar(500, String.raw`{"Message":"\ud800"`);
    expect(error).toBeInstanceOf(ErrorDeNegocio);
    expect(error.mensaje).toBe(String.raw`{"Message":"\ud800"`);
  });
});

// Lineal según el plan: menos de 3 veces el válido y menos de 2 s. Un costo cuadrático en 10⁵ escapes no cabe en
// ninguna de las dos: serían del orden de 10¹⁰ pasos.
describe('rendimiento: 10⁵ escapes \\ud800 en ~10 MB', () => {
  /**
   * El mínimo de siete corridas de cada función, en milisegundos. Se alternan: una racha de carga en la máquina toca a
   * todas por igual. El mínimo quita las pausas del recolector.
   */
  const tiempos = (...fns: (() => void)[]): number[] => {
    const minimos = fns.map(() => Infinity);
    for (let corrida = 0; corrida < 7; corrida++) {
      fns.forEach((fn, i) => {
        const inicio = performance.now();
        fn();
        minimos[i] = Math.min(minimos[i]!, performance.now() - inicio);
      });
    }
    return minimos;
  };

  const N = 100_000;
  /**
   * Tres formas del cuerpo, con `n` escapes `escape`, cada uno tras 94 caracteres (o en una clave): con n = 10⁵,
   * unos 10 MB.
   */
  const formas = {
    'un texto': (n: number, escape: string) => `{"a":"${`${'x'.repeat(94)}${escape}`.repeat(n)}"}`,
    '10⁵ textos en un arreglo': (n: number, escape: string) => `[${Array.from({ length: n }, () => `"${'x'.repeat(94)}${escape}"`).join(',')}]`,
    '10⁵ claves': (n: number, escape: string) => `{${Array.from({ length: n }, (_, i) => `"${i}${'x'.repeat(80)}${escape}":1`).join(',')}}`,
  };
  /**
   * Cuántas veces el válido. 3 en los textos (la puerta del plan). 4 en las claves: rehacer un objeto de 10⁵ claves
   * crea 10⁵ claves nuevas, y cada una se interna; medido entre 2,8 y 3,5 veces en Node 22, 24 y 26.
   */
  const VECES: Record<keyof typeof formas, number> = { 'un texto': 3, '10⁵ textos en un arreglo': 3, '10⁵ claves': 4 };

  // El válido de comparación es el mismo cuerpo con `\u00e9` en lugar de `\ud800`: un JSON válido sin surrogates, del
  // mismo largo y con el mismo trabajo de JSON.parse, que no se recorre. Contra un cuerpo ASCII sin escapes, solo
  // JSON.parse del cuerpo con escapes ya tarda entre 1,4 y 2 veces más, sin que U3 haga nada.
  // Dos reintentos: una medición de tiempo en un runner compartido puede salir mal una vez sin que el código cambie.
  test.each(Object.keys(formas) as (keyof typeof formas)[])('%s: menos de 2 s y unas pocas veces el válido', { retry: 2 }, (forma) => {
    const armar = formas[forma];
    const malo = armar(N, '\\ud800');
    const valido = armar(N, '\\u00e9');
    expect(malo.length).toBeGreaterThan(9_000_000);
    expect(valido.length).toBe(malo.length);
    expect(textosYClaves(leerJson(malo)).join('').split(FFFD).length - 1).toBe(N);
    expect(textosYClaves(leerJson(valido)).join('').includes(FFFD)).toBe(false);

    const [tMalo, tValido] = tiempos(
      () => leerJson(malo),
      () => leerJson(valido),
    ) as [number, number];
    expect(tMalo).toBeLessThan(2000);
    // 20 ms sueltos cubren la resolución del reloj y el ruido de un runner compartido.
    expect(tMalo).toBeLessThan(VECES[forma] * tValido + 20);
  });
});
