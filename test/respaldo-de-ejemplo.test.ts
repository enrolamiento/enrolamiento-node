// Los respaldos de ejemplo: assets/respaldo-de-ejemplo.zip, el de siempre, que viaja en el paquete, y uno por
// RUT sintético en assets/respaldos-de-ejemplo/, que queda solo en el repositorio. Los arma
// scripts/armar-respaldo-de-ejemplo.mjs; estas pruebas revisan en cada uno un subconjunto de las reglas del
// validador interno de respaldos (E, J, D, C y P), que cada uno lleve su RUT y que el script siga dando los
// mismos bytes.

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { unzipSync } from 'fflate';
import { describe, expect, test } from 'vitest';
import { armar } from '../scripts/armar-respaldo-de-ejemplo.mjs';

const RUT_DE_SIEMPRE = '11111111-1';
const RAZON_SOCIAL = 'Ferretería El Faro SpA';
// Los RUT con respaldo propio: los de la lista sintética que la API acepta en una sesión de prueba
// (22222222-2 y 33333333-3 quedan reservados al portal).
const RUTS_CON_RESPALDO = [
  '11111111-1',
  '44444444-4',
  '55555555-5',
  '66666666-6',
  '77777777-7',
  '88888888-8',
  '99999999-9',
  '12345678-5',
];
const JSON_RAIZ = ['ventas.json', 'compras.json', 'clientes.json', 'proveedores.json', 'productos.json'];

// Copia de la lista de RUT sintéticos del contrato de Enrolamiento: los únicos RUT que el respaldo de ejemplo
// puede nombrar, para no usar el de alguien real.
const RUTS_SINTETICOS = [
  '11111111-1',
  '22222222-2',
  '33333333-3',
  '44444444-4',
  '55555555-5',
  '66666666-6',
  '77777777-7',
  '88888888-8',
  '99999999-9',
  '12345678-5',
];

// Claves obligatorias de cada item (validador, regla J2): ausente no es lo mismo que null.
const CLAVES_DOCUMENTO = [
  'id',
  'tipo_dte',
  'tipo_dte_nombre',
  'folio',
  'fecha_emision',
  'fecha_vencimiento',
  'forma_pago',
  'medio_pago',
  'moneda',
  'emisor',
  'receptor',
  'totales',
  'referencias',
  'detalle',
  'descuentos_recargos_globales',
  'estado_sii',
  'digest_verificado',
  'reparacion',
  'archivos',
];
const CLAVES_EMISOR = ['rut', 'razon_social', 'giro', 'acteco', 'direccion', 'comuna', 'ciudad', 'email', 'telefono'];
const CLAVES_RECEPTOR = ['rut', 'razon_social', 'giro', 'direccion', 'comuna', 'ciudad', 'email', 'contacto'];
const CLAVES_TOTALES = ['neto', 'exento', 'tasa_iva', 'iva', 'otros_impuestos', 'total'];
const CLAVES_LINEA = [
  'linea',
  'codigos',
  'nombre',
  'descripcion',
  'cantidad',
  'unidad',
  'precio_unitario',
  'descuento_pct',
  'descuento_monto',
  'exento',
  'monto',
];
const CLAVES_CONTRAPARTE = [
  'rut',
  'razon_social',
  'giro',
  'direccion',
  'comuna',
  'ciudad',
  'contacto',
  'email',
  'otros_contactos',
  'otros_emails',
  'primer_documento',
  'ultimo_documento',
  'cantidad_documentos',
  'monto_total',
];
const CLAVES_PRODUCTO = ['codigo', 'nombre', 'tipo', 'unidad', 'exento', 'precio', 'monedas', 'alias', 'codigos_origen'];

const NOTAS_CREDITO = new Set([61, 112]);
const NOTAS = new Set([56, 61, 111, 112]);
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const NOMBRE_DOCUMENTO = /^(\d{7,8}-[\dK])_(\d+)_(\d+)\.(xml|pdf)$/;

/** El texto de la primera etiqueta `nombre` del XML, sin espacios alrededor. */
function etiqueta(xml: string, nombre: string): string | undefined {
  return new RegExp(`<${nombre}>([^<]*)</${nombre}>`).exec(xml)?.[1]?.trim();
}

/** Los .zip que se revisan: el de siempre y el de cada RUT. */
const ARCHIVOS = [
  { ruta: 'assets/respaldo-de-ejemplo.zip', rut: RUT_DE_SIEMPRE },
  ...RUTS_CON_RESPALDO.map((rut) => ({ ruta: `assets/respaldos-de-ejemplo/mipyme-backup-${rut}.zip`, rut })),
];

/** RUT con puntos de miles, como lo escribe el PDF. */
function rutImpreso(rut: string): string {
  const [cuerpo, dv] = rut.split('-');
  return `${String(Number(cuerpo)).replace(/\B(?=(\d{3})+(?!\d))/g, '.')}-${dv}`;
}

describe.each(ARCHIVOS)('$ruta', ({ ruta, rut: RUT }) => {
  const RAIZ = `mipyme-backup-${RUT}/`;
  const ARCHIVO = readFileSync(new URL(`../${ruta}`, import.meta.url));
  const ENTRADAS = unzipSync(new Uint8Array(ARCHIVO));
  const NOMBRES = Object.keys(ENTRADAS);

  function texto(nombre: string): string {
    const contenido = ENTRADAS[nombre];
    if (!contenido) throw new Error(`falta ${nombre}`);
    return new TextDecoder('utf-8', { fatal: true }).decode(contenido);
  }

  function leerJson(nombre: string): any {
    return JSON.parse(texto(RAIZ + nombre));
  }

  const VENTAS: any[] = leerJson('ventas.json').items;
  const COMPRAS: any[] = leerJson('compras.json').items;
  const CLIENTES: any[] = leerJson('clientes.json').items;
  const PROVEEDORES: any[] = leerJson('proveedores.json').items;
  const PRODUCTOS: any[] = leerJson('productos.json').items;
  const SENTIDOS = [
    { carpeta: 'emitidos', documentos: VENTAS },
    { carpeta: 'recibidos', documentos: COMPRAS },
  ];

  test('E: una sola raíz y, dentro, exactamente los cinco JSON, emitidos/ y recibidos/', () => {
    expect([...new Set(NOMBRES.map((nombre) => nombre.split('/')[0]))]).toEqual([RAIZ.slice(0, -1)]);
    const hijos = new Set(
      NOMBRES.map((nombre) => {
        const resto = nombre.slice(RAIZ.length);
        const barra = resto.indexOf('/');
        return barra < 0 ? resto : resto.slice(0, barra + 1);
      }),
    );
    expect([...hijos].sort()).toEqual([...JSON_RAIZ, 'emitidos/', 'recibidos/'].sort());
    for (const nombre of NOMBRES.filter((n) => n.includes('/emitidos/') || n.includes('/recibidos/'))) {
      const [, carpeta, base] = nombre.slice(RAIZ.length).match(/^([^/]+)\/(.*)$/) ?? [];
      const partes = NOMBRE_DOCUMENTO.exec(base ?? '');
      expect(partes, nombre).not.toBeNull();
      if (carpeta === 'emitidos') expect(partes?.[1], nombre).toBe(RUT);
    }
  });

  test('J: cada JSON es UTF-8 sin BOM, con el sobre común y la empresa de la carpeta', () => {
    for (const nombre of JSON_RAIZ) {
      const crudo = ENTRADAS[RAIZ + nombre];
      expect(crudo, nombre).toBeDefined();
      expect([...crudo!.subarray(0, 3)], nombre).not.toEqual([0xef, 0xbb, 0xbf]);
      const datos = leerJson(nombre);
      expect(datos.schema_version, nombre).toBe('1.0');
      expect(datos.generado_en, nombre).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(Z|[+-]\d{2}:\d{2})$/);
      expect(Number.isNaN(Date.parse(datos.generado_en)), nombre).toBe(false);
      expect(datos.empresa, nombre).toEqual({ rut: RUT, razon_social: RAZON_SOCIAL });
      expect(Array.isArray(datos.items), nombre).toBe(true);
    }
  });

  test('J: cada documento, contraparte y producto trae todas sus claves, con tipo_dte y folio enteros', () => {
    for (const { documentos } of SENTIDOS) {
      for (const doc of documentos) {
        expect(Object.keys(doc).sort(), doc.id).toEqual([...CLAVES_DOCUMENTO].sort());
        expect(Number.isInteger(doc.tipo_dte), doc.id).toBe(true);
        expect(Number.isInteger(doc.folio), doc.id).toBe(true);
        expect(doc.fecha_emision, doc.id).toMatch(FECHA);
        expect(Object.keys(doc.emisor).sort(), doc.id).toEqual([...CLAVES_EMISOR].sort());
        expect(Object.keys(doc.receptor).sort(), doc.id).toEqual([...CLAVES_RECEPTOR].sort());
        expect(Object.keys(doc.totales).sort(), doc.id).toEqual([...CLAVES_TOTALES].sort());
        expect(Array.isArray(doc.referencias), doc.id).toBe(true);
        expect(Array.isArray(doc.descuentos_recargos_globales), doc.id).toBe(true);
        expect(typeof doc.totales.total, doc.id).toBe('number');
        for (const linea of doc.detalle) {
          for (const clave of CLAVES_LINEA) expect(linea, `${doc.id} ${clave}`).toHaveProperty(clave);
          expect(typeof linea.monto, doc.id).toBe('number');
        }
      }
    }
    for (const doc of VENTAS) {
      for (const linea of doc.detalle) expect(linea, doc.id).toHaveProperty('codigo_producto');
    }
    for (const contraparte of [...CLIENTES, ...PROVEEDORES]) {
      expect(Object.keys(contraparte).sort(), contraparte.rut).toEqual([...CLAVES_CONTRAPARTE].sort());
    }
    for (const producto of PRODUCTOS) {
      expect(Object.keys(producto).sort(), producto.codigo).toEqual([...CLAVES_PRODUCTO].sort());
      expect(Object.keys(producto.precio).sort(), producto.codigo).toEqual(['maximo', 'minimo', 'ultimo']);
      expect(['producto', 'servicio'], producto.codigo).toContain(producto.tipo);
    }
  });

  test('D: id único y compuesto, con su XML y su PDF, y el XML dice lo mismo que el JSON', () => {
    const ids = [...VENTAS, ...COMPRAS].map((doc) => doc.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const { carpeta, documentos } of SENTIDOS) {
      for (const doc of documentos) {
        expect(doc.id).toBe(`${doc.emisor.rut}_${doc.tipo_dte}_${doc.folio}`);
        if (carpeta === 'emitidos') expect(doc.emisor.rut, doc.id).toBe(RUT);
        else expect(doc.receptor.rut, doc.id).toBe(RUT);
        expect(doc.archivos).toEqual({ xml: `${carpeta}/${doc.id}.xml`, pdf: `${carpeta}/${doc.id}.pdf` });
        expect(doc.digest_verificado, doc.id).toBe(false);

        const pdf = ENTRADAS[RAIZ + doc.archivos.pdf];
        expect(pdf, doc.id).toBeDefined();
        expect(new TextDecoder('latin1').decode(pdf!.subarray(0, 4)), doc.id).toBe('%PDF');

        const xml = texto(RAIZ + doc.archivos.xml);
        expect(xml.toUpperCase(), doc.id).not.toContain('<!DOCTYPE');
        expect(xml, doc.id).toContain('<!--');
        expect(etiqueta(xml, 'RUTEmisor'), doc.id).toBe(doc.emisor.rut);
        expect(Number(etiqueta(xml, 'TipoDTE')), doc.id).toBe(doc.tipo_dte);
        expect(Number(etiqueta(xml, 'Folio')), doc.id).toBe(doc.folio);
        expect(Number(etiqueta(xml, 'MntTotal')), doc.id).toBe(doc.totales.total);
        expect(etiqueta(xml, 'FchEmis'), doc.id).toBe(doc.fecha_emision);
        expect(etiqueta(xml, 'RUTRecep'), doc.id).toBe(doc.receptor.rut);
      }
      // Sin huérfanos: en la carpeta solo están el XML y el PDF de cada documento.
      const enCarpeta = NOMBRES.filter((nombre) => nombre.startsWith(`${RAIZ}${carpeta}/`)).sort();
      const esperados = documentos.flatMap((doc) => [RAIZ + doc.archivos.xml, RAIZ + doc.archivos.pdf]).sort();
      expect(enCarpeta).toEqual(esperados);
    }
  });

  test('D: los montos de cada documento cuadran (neto + IVA + exento = total; líneas = neto o exento)', () => {
    for (const doc of [...VENTAS, ...COMPRAS]) {
      const { neto, exento, iva, total } = doc.totales;
      expect((neto ?? 0) + (iva ?? 0) + (exento ?? 0), doc.id).toBe(total);
      if (neto !== null) expect(iva, doc.id).toBe(Math.round(neto * 0.19));
      const afecto = doc.detalle.filter((l: any) => !l.exento).reduce((suma: number, l: any) => suma + l.monto, 0);
      const libre = doc.detalle.filter((l: any) => l.exento).reduce((suma: number, l: any) => suma + l.monto, 0);
      expect(afecto, doc.id).toBe(neto ?? 0);
      expect(libre, doc.id).toBe(exento ?? 0);
      for (const linea of doc.detalle) expect(linea.cantidad * linea.precio_unitario, doc.id).toBe(linea.monto);
    }
  });

  test('C: clientes y proveedores son las contrapartes de los documentos, con cantidad, monto y fechas', () => {
    for (const [contrapartes, documentos, lado] of [
      [CLIENTES, VENTAS, 'receptor'],
      [PROVEEDORES, COMPRAS, 'emisor'],
    ] as const) {
      const ruts = contrapartes.map((c: any) => c.rut);
      expect(new Set(ruts).size).toBe(ruts.length);
      expect([...ruts].sort()).toEqual([...new Set(documentos.map((d: any) => d[lado].rut))].sort());
      for (const contraparte of contrapartes) {
        const suyos = documentos.filter((d: any) => d[lado].rut === contraparte.rut);
        const monto = suyos.reduce(
          (suma: number, d: any) => suma + (NOTAS_CREDITO.has(d.tipo_dte) ? -1 : 1) * d.totales.total,
          0,
        );
        const fechas = suyos.map((d: any) => d.fecha_emision).sort();
        expect(contraparte.cantidad_documentos, contraparte.rut).toBe(suyos.length);
        expect(contraparte.monto_total, contraparte.rut).toBe(monto);
        expect(contraparte.primer_documento, contraparte.rut).toBe(fechas[0]);
        expect(contraparte.ultimo_documento, contraparte.rut).toBe(fechas.at(-1));
        expect(contraparte.rut).not.toBe(RUT);
      }
    }
    // La contraparte con el RUT de la empresa no está: sus documentos pasan a otra del mismo lado.
    expect(CLIENTES.length + PROVEEDORES.length).toBe(RUT === RUT_DE_SIEMPRE ? 9 : 8);
    if (RUT === RUT_DE_SIEMPRE) {
      expect(CLIENTES).toHaveLength(5);
      expect(PROVEEDORES).toHaveLength(4);
    }
  });

  test('P: los productos de las ventas están en el catálogo y las compras no traen codigo_producto', () => {
    const codigos = PRODUCTOS.map((p) => p.codigo);
    expect(new Set(codigos).size).toBe(codigos.length);
    const usados = new Set<string>();
    for (const doc of VENTAS) {
      for (const linea of doc.detalle) {
        if (linea.codigo_producto === null) {
          expect(NOTAS.has(doc.tipo_dte), `${doc.id} línea ${linea.linea}`).toBe(true);
          continue;
        }
        expect(codigos, `${doc.id} línea ${linea.linea}`).toContain(linea.codigo_producto);
        usados.add(linea.codigo_producto);
      }
    }
    expect([...usados].sort()).toEqual([...codigos].sort());
    for (const doc of COMPRAS) {
      for (const linea of doc.detalle) expect(linea, doc.id).not.toHaveProperty('codigo_producto');
    }
    expect(PRODUCTOS).toHaveLength(12);
    expect(PRODUCTOS.filter((p) => p.alias.length > 1).length).toBeGreaterThan(0);
  });

  test('trae 20 ventas y 10 compras, con por lo menos una 33, una 34 y una 61, fechadas de mayo a octubre de 2026', () => {
    expect(VENTAS).toHaveLength(20);
    expect(COMPRAS).toHaveLength(10);
    const tipos = new Set([...VENTAS, ...COMPRAS].map((doc) => doc.tipo_dte));
    for (const tipo of [33, 34, 61]) expect(tipos).toContain(tipo);
    for (const doc of [...VENTAS, ...COMPRAS]) {
      expect(doc.fecha_emision >= '2026-05-01' && doc.fecha_emision <= '2026-10-31', doc.id).toBe(true);
    }
  });

  test('todo RUT del archivo está en la lista sintética', () => {
    // Con o sin puntos de miles: el PDF los escribe con puntos.
    const patron = /(?<!\d)\d{1,2}\.?\d{3}\.?\d{3}-[\dK](?!\d)/g;
    const encontrados = new Set<string>();
    for (const nombre of NOMBRES) {
      const contenido = new TextDecoder('latin1').decode(ENTRADAS[nombre]);
      for (const rut of `${nombre}\n${contenido}`.match(patron) ?? []) encontrados.add(rut.replaceAll('.', ''));
    }
    expect(encontrados.size).toBeGreaterThan(1);
    for (const rut of encontrados) expect(RUTS_SINTETICOS, rut).toContain(rut);
  });

  test('Cada_rut_lleva_su_rut_en_todo', () => {
    expect([...new Set(NOMBRES.map((nombre) => nombre.split('/')[0]))]).toEqual([`mipyme-backup-${RUT}`]);
    const emitidos = NOMBRES.filter((nombre) => nombre.startsWith(`${RAIZ}emitidos/`));
    expect(emitidos).toHaveLength(40);
    for (const nombre of emitidos) expect(nombre.slice(`${RAIZ}emitidos/`.length).startsWith(`${RUT}_`), nombre).toBe(true);
    for (const nombre of JSON_RAIZ) expect(leerJson(nombre).empresa.rut, nombre).toBe(RUT);
    for (const { carpeta, documentos } of SENTIDOS) {
      for (const doc of documentos) {
        const xml = texto(RAIZ + doc.archivos.xml);
        const pdf = new TextDecoder('latin1').decode(ENTRADAS[RAIZ + doc.archivos.pdf]);
        if (carpeta === 'emitidos') {
          expect(etiqueta(xml, 'RUTEmisor'), doc.id).toBe(RUT);
          expect(pdf, doc.id).toContain(`(RUT ${rutImpreso(RUT)})`);
        } else {
          expect(etiqueta(xml, 'RUTRecep'), doc.id).toBe(RUT);
          expect(pdf, doc.id).toContain(`RUT ${rutImpreso(RUT)})`);
        }
      }
    }
    if (RUT === RUT_DE_SIEMPRE) return;
    // Ni con puntos ni sin ellos, ni en un nombre ni en un contenido.
    const deSiempre = /(?<!\d)11\.?111\.?111-1(?!\d)/;
    for (const nombre of NOMBRES) {
      expect(nombre).not.toMatch(deSiempre);
      expect(new TextDecoder('latin1').decode(ENTRADAS[nombre]), nombre).not.toMatch(deSiempre);
    }
  });

  test('armar({ rut }) da los mismos bytes que el archivo versionado', () => {
    expect(Buffer.from(armar({ rut: RUT })).equals(ARCHIVO)).toBe(true);
  });
});

// El sha256 de assets/respaldo-de-ejemplo.zip tal como se publicó en 0.3.0: armar() sin opciones no lo cambia.
const SHA256_DE_SIEMPRE = '960b3e21f615a75ac1c85bf857e8f59cd7183670edef2df04b72390bb9660247';

test('Por_omision_es_el_mismo_zip', () => {
  const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
  expect(sha256(readFileSync(new URL('../assets/respaldo-de-ejemplo.zip', import.meta.url)))).toBe(SHA256_DE_SIEMPRE);
  expect(sha256(armar())).toBe(SHA256_DE_SIEMPRE);
  expect(sha256(armar({}))).toBe(SHA256_DE_SIEMPRE);
  expect(sha256(armar({ rut: RUT_DE_SIEMPRE }))).toBe(SHA256_DE_SIEMPRE);
});

test('Rut_no_sintetico_tira', () => {
  // Uno fuera de la lista, uno mal escrito, los dos que reserva el portal y uno sin limpiar.
  for (const rut of ['76543210-3', '11111111-2', '11.111.111-1', '22222222-2', '33333333-3', ' 44444444-4', '']) {
    expect(() => armar({ rut }), rut).toThrow(/RUT/);
  }
});
