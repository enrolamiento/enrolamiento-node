// Arma assets/respaldo-de-ejemplo.zip: un respaldo MiPyme ficticio de «Ferretería El Faro SpA»
// (RUT 11111111-1), con el formato del respaldo real: una carpeta mipyme-backup-<RUT>/ con ventas.json,
// compras.json, clientes.json, proveedores.json y productos.json (schema_version "1.0"), y el XML y el PDF
// de cada documento en emitidos/ y recibidos/.
//
// Con --todos arma, además, el mismo respaldo con cada RUT de RUTS_DE_EMPRESA en lugar de 11111111-1, en
// assets/respaldos-de-ejemplo/mipyme-backup-<RUT>.zip: el de una sesión de prueba con ese RUT. La empresa
// cambia de RUT en todo (la carpeta, los nombres de emitidos/, los JSON, los XML y los PDF) y la contraparte
// que tenía ese RUT deja de estar: sus documentos pasan a otra del mismo lado.
//
// Uso: npm run respaldo:armar             (escribe assets/respaldo-de-ejemplo.zip)
//      npm run respaldo:armar -- --todos  (escribe un .zip por RUT en assets/respaldos-de-ejemplo/)
//
// Todo es inventado: los RUT salen de la lista sintética del contrato, los correos usan el dominio
// reservado .example, los XML no llevan firma ni timbre (digest_verificado va en false) y cada PDF dice
// «Documento de ejemplo, sin validez tributaria». La salida es determinista: los mismos datos dan los
// mismos bytes. Este script no viaja en el paquete publicado; solo el .zip que escribe.

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { zipSync } from 'fflate';

const DESTINO = fileURLToPath(new URL('../assets/respaldo-de-ejemplo.zip', import.meta.url));
const CARPETA_POR_RUT = fileURLToPath(new URL('../assets/respaldos-de-ejemplo/', import.meta.url));

// --- Los datos ------------------------------------------------------------------------------------------

const GENERADO_EN = '2026-11-01T00:00:00Z';
// Fecha de cada entrada del .zip. El formato zip guarda la hora local sin zona y fflate la toma con los
// métodos locales de Date: construirla con la hora local da los mismos bytes en cualquier zona horaria.
const FECHA_ZIP = new Date(2026, 10, 1, 0, 0, 0);
const TASA_IVA = 19;

const EMPRESA = {
  rut: '11111111-1',
  razon_social: 'Ferretería El Faro SpA',
  giro: 'Venta al por menor de artículos de ferretería',
  acteco: [475201],
  direccion: 'Avenida Costanera 1450',
  comuna: 'Valparaíso',
  ciudad: 'Valparaíso',
  email: 'ventas@elfaro.example',
  telefono: null,
  contacto: null,
};

/**
 * @typedef {{ rut: string, razon_social: string, giro: string, direccion: string, comuna: string,
 *   ciudad: string, email: string | null, contacto: string | null, acteco?: number[] }} Parte
 */

/** @type {Record<string, Parte>} Los clientes (receptores de las ventas). */
const CLIENTES = {
  '22222222-2': {
    rut: '22222222-2',
    razon_social: 'Constructora Los Robles SpA',
    giro: 'Construcción de edificios',
    direccion: 'Calle Los Aromos 230',
    comuna: 'Viña del Mar',
    ciudad: 'Viña del Mar',
    email: 'compras@losrobles.example',
    contacto: 'Paula Riquelme',
  },
  '33333333-3': {
    rut: '33333333-3',
    razon_social: 'Inmobiliaria Puerto Claro Ltda.',
    giro: 'Actividades inmobiliarias',
    direccion: 'Avenida Brasil 1880, oficina 54',
    comuna: 'Valparaíso',
    ciudad: 'Valparaíso',
    email: 'administracion@puertoclaro.example',
    contacto: 'Andrés Fuenzalida',
  },
  '44444444-4': {
    rut: '44444444-4',
    razon_social: 'Almacén Doña Rosa EIRL',
    giro: 'Comercio al por menor en almacenes',
    direccion: 'Pasaje Las Gaviotas 12',
    comuna: 'Quilpué',
    ciudad: 'Quilpué',
    email: null,
    contacto: 'Rosa Valdés',
  },
  '55555555-5': {
    rut: '55555555-5',
    razon_social: 'Servicios de Mantención Austral SpA',
    giro: 'Mantención y reparación de edificios',
    direccion: 'Calle Blanco 455',
    comuna: 'Valparaíso',
    ciudad: 'Valparaíso',
    email: 'facturas@mantencionaustral.example',
    contacto: 'Jorge Saavedra',
  },
  '66666666-6': {
    rut: '66666666-6',
    razon_social: 'Colegio Técnico Las Araucarias',
    giro: 'Enseñanza media técnico profesional',
    direccion: 'Avenida Los Carrera 760',
    comuna: 'Villa Alemana',
    ciudad: 'Villa Alemana',
    email: 'finanzas@lasaraucarias.example',
    contacto: 'Carolina Muñoz',
  },
};

/** @type {Record<string, Parte>} Los proveedores (emisores de las compras). */
const PROVEEDORES = {
  '77777777-7': {
    rut: '77777777-7',
    razon_social: 'Distribuidora Ferretera Los Andes Ltda.',
    giro: 'Venta al por mayor de artículos de ferretería',
    acteco: [466302],
    direccion: 'Camino a Melipilla 9100',
    comuna: 'Maipú',
    ciudad: 'Santiago',
    email: 'facturacion@losandes.example',
    contacto: null,
  },
  '88888888-8': {
    rut: '88888888-8',
    razon_social: 'Pinturas Cordillera S.A.',
    giro: 'Fabricación de pinturas y barnices',
    acteco: [202200],
    direccion: 'Avenida Américo Vespucio 3200',
    comuna: 'Quilicura',
    ciudad: 'Santiago',
    email: 'dte@pinturascordillera.example',
    contacto: null,
  },
  '99999999-9': {
    rut: '99999999-9',
    razon_social: 'Cementos del Pacífico SpA',
    giro: 'Venta al por mayor de materiales de construcción',
    acteco: [466301],
    direccion: 'Ruta 68, kilómetro 92',
    comuna: 'Casablanca',
    ciudad: 'Casablanca',
    email: 'ventas@cementospacifico.example',
    contacto: null,
  },
  '12345678-5': {
    rut: '12345678-5',
    razon_social: 'Capacitación Técnica Quillay Ltda.',
    giro: 'Otros tipos de enseñanza',
    acteco: [854900],
    direccion: 'Calle Esmeralda 1020',
    comuna: 'Valparaíso',
    ciudad: 'Valparaíso',
    email: 'contacto@quillay.example',
    contacto: null,
  },
};

/**
 * El catálogo. `interno` es el código que la ferretería usa en sus facturas (va en `codigos` de cada línea
 * de venta y en `codigos_origen` del producto); los servicios no tienen.
 * @type {{ codigo: string, nombre: string, tipo: 'producto' | 'servicio', unidad: string | null,
 *   exento: boolean, interno: string | null }[]}
 */
const PRODUCTOS = [
  { codigo: 'PRD-001', nombre: 'Martillo carpintero 16 oz', tipo: 'producto', unidad: 'UN', exento: false, interno: 'MAR-16' },
  { codigo: 'PRD-002', nombre: 'Taladro percutor 650 W', tipo: 'producto', unidad: 'UN', exento: false, interno: 'TAL-650' },
  { codigo: 'PRD-003', nombre: 'Tornillo autorroscante 8 x 1 pulg. (caja 100)', tipo: 'producto', unidad: 'CJ', exento: false, interno: 'TOR-8X1' },
  { codigo: 'PRD-004', nombre: 'Pintura látex blanca 1 galón', tipo: 'producto', unidad: 'GL', exento: false, interno: 'PIN-LTX-B' },
  { codigo: 'PRD-005', nombre: 'Cinta métrica 5 m', tipo: 'producto', unidad: 'UN', exento: false, interno: 'CIN-5M' },
  { codigo: 'PRD-006', nombre: 'Guantes de cabritilla', tipo: 'producto', unidad: 'PAR', exento: false, interno: 'GUA-CAB' },
  { codigo: 'PRD-007', nombre: 'Candado de bronce 40 mm', tipo: 'producto', unidad: 'UN', exento: false, interno: 'CAN-40' },
  { codigo: 'PRD-008', nombre: 'Cemento 25 kg', tipo: 'producto', unidad: 'SAC', exento: false, interno: 'CEM-25' },
  { codigo: 'PRD-009', nombre: 'Escalera de aluminio 5 peldaños', tipo: 'producto', unidad: 'UN', exento: false, interno: 'ESC-AL5' },
  { codigo: 'SRV-001', nombre: 'Despacho a domicilio', tipo: 'servicio', unidad: null, exento: false, interno: null },
  { codigo: 'SRV-002', nombre: 'Instalación de cerradura', tipo: 'servicio', unidad: null, exento: false, interno: null },
  { codigo: 'SRV-003', nombre: 'Taller de uso de herramientas', tipo: 'servicio', unidad: null, exento: true, interno: null },
];

/**
 * @typedef {[codigo: string, nombre: string, cantidad: number, precio: number]} LineaVenta
 * @typedef {[nombre: string, cantidad: number, precio: number, unidad: string | null]} LineaCompra
 * @typedef {{ tipo: number, folio: number, fecha: string }} Referida
 */

/**
 * Las ventas: el nombre de cada línea es el que se escribió en esa factura, y varía entre facturas del
 * mismo producto (eso es lo que normaliza el catálogo). `credito`: forma de pago a 30 días. `refiere`: la
 * factura que corrige una nota de crédito.
 * @type {{ tipo: 33 | 34 | 61, folio: number, fecha: string, cliente: string, credito?: boolean,
 *   refiere?: Referida, razon?: string, lineas: LineaVenta[] }[]}
 */
const VENTAS = [
  { tipo: 33, folio: 1201, fecha: '2026-05-06', cliente: '22222222-2', credito: true, lineas: [
    ['PRD-008', 'Cemento 25 kg', 40, 5290],
    ['SRV-001', 'Despacho a domicilio', 1, 5000],
  ] },
  { tipo: 33, folio: 1202, fecha: '2026-05-14', cliente: '44444444-4', lineas: [
    ['PRD-001', 'MARTILLO 16OZ', 3, 8990],
    ['PRD-005', 'Huincha de medir 5 m', 4, 4590],
  ] },
  { tipo: 33, folio: 1203, fecha: '2026-05-27', cliente: '33333333-3', credito: true, lineas: [
    ['PRD-004', 'Pintura látex blanca 1 galón', 10, 15990],
    ['PRD-006', 'Guantes cabritilla par', 10, 2990],
  ] },
  { tipo: 34, folio: 301, fecha: '2026-06-03', cliente: '66666666-6', credito: true, lineas: [
    ['SRV-003', 'Taller de uso de herramientas', 2, 25000],
  ] },
  { tipo: 33, folio: 1204, fecha: '2026-06-10', cliente: '55555555-5', lineas: [
    ['PRD-002', 'Taladro percutor 650 W', 2, 45990],
    ['PRD-003', 'Torn. autorr. 8x1 cja 100', 5, 3490],
  ] },
  { tipo: 33, folio: 1205, fecha: '2026-06-18', cliente: '22222222-2', credito: true, lineas: [
    ['PRD-008', 'CEMENTO SACO 25KG', 60, 5190],
    ['PRD-009', 'Escalera aluminio 5 peldaños', 1, 39990],
  ] },
  { tipo: 61, folio: 51, fecha: '2026-06-24', cliente: '22222222-2',
    refiere: { tipo: 33, folio: 1205, fecha: '2026-06-18' }, razon: 'Devolución de 10 sacos', lineas: [
      ['PRD-008', 'CEMENTO SACO 25KG', 10, 5190],
    ] },
  { tipo: 33, folio: 1206, fecha: '2026-07-02', cliente: '44444444-4', lineas: [
    ['PRD-007', 'Candado bronce 40mm', 6, 6490],
    ['PRD-001', 'Martillo carpintero 16 oz', 2, 8990],
  ] },
  { tipo: 33, folio: 1207, fecha: '2026-07-09', cliente: '33333333-3', credito: true, lineas: [
    ['SRV-002', 'Instalación de cerradura', 3, 18000],
    ['PRD-007', 'Candado de bronce 40 mm', 3, 6490],
  ] },
  { tipo: 33, folio: 1208, fecha: '2026-07-21', cliente: '55555555-5', lineas: [
    ['PRD-004', 'PINTURA LATEX BLANCA GL', 4, 16490],
    ['PRD-006', 'Guantes de cabritilla', 6, 2990],
  ] },
  { tipo: 33, folio: 1209, fecha: '2026-08-04', cliente: '22222222-2', credito: true, lineas: [
    ['PRD-003', 'Tornillo autorroscante 8 x 1 pulg. (caja 100)', 20, 3390],
    ['SRV-001', 'Flete a obra', 1, 8000],
  ] },
  { tipo: 61, folio: 52, fecha: '2026-08-11', cliente: '55555555-5',
    refiere: { tipo: 33, folio: 1208, fecha: '2026-07-21' }, razon: 'Devolución de un galón', lineas: [
      ['PRD-004', 'PINTURA LATEX BLANCA GL', 1, 16490],
    ] },
  { tipo: 33, folio: 1210, fecha: '2026-08-19', cliente: '44444444-4', lineas: [
    ['PRD-005', 'Cinta métrica 5 m', 5, 4590],
    ['PRD-006', 'Guantes de cabritilla', 5, 2990],
  ] },
  { tipo: 34, folio: 302, fecha: '2026-08-26', cliente: '66666666-6', credito: true, lineas: [
    ['SRV-003', 'Curso uso seguro de herramientas', 1, 25000],
  ] },
  { tipo: 33, folio: 1211, fecha: '2026-09-02', cliente: '33333333-3', credito: true, lineas: [
    ['PRD-009', 'Escalera de aluminio 5 peldaños', 2, 39990],
    ['PRD-002', 'TALADRO PERC. 650W', 1, 47990],
  ] },
  { tipo: 33, folio: 1212, fecha: '2026-09-15', cliente: '55555555-5', lineas: [
    ['SRV-002', 'Cambio de cerradura', 2, 18000],
    ['PRD-005', 'Cinta métrica 5 m', 2, 4590],
  ] },
  { tipo: 33, folio: 1213, fecha: '2026-09-29', cliente: '22222222-2', credito: true, lineas: [
    ['PRD-008', 'Cemento 25 kg', 50, 5390],
    ['SRV-001', 'Despacho a domicilio', 1, 5000],
  ] },
  { tipo: 33, folio: 1214, fecha: '2026-10-06', cliente: '44444444-4', lineas: [
    ['PRD-001', 'Martillo carpintero 16 oz', 4, 9490],
    ['PRD-003', 'Tornillo autorroscante 8 x 1 pulg. (caja 100)', 6, 3490],
  ] },
  { tipo: 61, folio: 53, fecha: '2026-10-13', cliente: '44444444-4',
    refiere: { tipo: 33, folio: 1214, fecha: '2026-10-06' }, razon: 'Martillo con falla de fábrica', lineas: [
      ['PRD-001', 'Martillo carpintero 16 oz', 1, 9490],
    ] },
  { tipo: 33, folio: 1215, fecha: '2026-10-22', cliente: '33333333-3', credito: true, lineas: [
    ['PRD-004', 'Pintura látex blanca 1 galón', 6, 16490],
    ['SRV-001', 'Despacho a domicilio', 1, 5000],
  ] },
];

/**
 * Las compras: el catálogo no las mira, así que sus líneas no llevan `codigo_producto`.
 * @type {{ tipo: 33 | 34 | 61, folio: number, fecha: string, proveedor: string, credito?: boolean,
 *   refiere?: Referida, razon?: string, lineas: LineaCompra[] }[]}
 */
const COMPRAS = [
  { tipo: 33, folio: 8812, fecha: '2026-05-04', proveedor: '77777777-7', credito: true, lineas: [
    ['Martillo carpintero 16 oz', 24, 5400, 'UN'],
    ['Taladro percutor 650 W', 6, 31000, 'UN'],
  ] },
  { tipo: 33, folio: 20455, fecha: '2026-05-12', proveedor: '99999999-9', credito: true, lineas: [
    ['Cemento portland saco 25 kg', 200, 3600, 'SAC'],
  ] },
  { tipo: 33, folio: 3310, fecha: '2026-05-20', proveedor: '88888888-8', credito: true, lineas: [
    ['Látex blanco galón', 40, 10200, 'GL'],
  ] },
  { tipo: 34, folio: 145, fecha: '2026-06-08', proveedor: '12345678-5', lineas: [
    ['Capacitación en atención de clientes', 1, 180000, null],
  ] },
  { tipo: 33, folio: 8907, fecha: '2026-06-22', proveedor: '77777777-7', credito: true, lineas: [
    ['Candado bronce 40 mm', 30, 3900, 'UN'],
    ['Cinta métrica 5 m', 30, 2600, 'UN'],
  ] },
  { tipo: 33, folio: 20981, fecha: '2026-07-15', proveedor: '99999999-9', credito: true, lineas: [
    ['Cemento portland saco 25 kg', 150, 3650, 'SAC'],
  ] },
  { tipo: 61, folio: 1290, fecha: '2026-07-22', proveedor: '99999999-9',
    refiere: { tipo: 33, folio: 20981, fecha: '2026-07-15' }, razon: 'Sacos rotos en el despacho', lineas: [
      ['Cemento portland saco 25 kg', 10, 3650, 'SAC'],
    ] },
  { tipo: 33, folio: 9050, fecha: '2026-08-12', proveedor: '77777777-7', credito: true, lineas: [
    ['Tornillo autorroscante 8x1 caja 100', 100, 1900, 'CJ'],
    ['Guantes cabritilla', 60, 1500, 'PAR'],
  ] },
  { tipo: 33, folio: 3577, fecha: '2026-09-09', proveedor: '88888888-8', credito: true, lineas: [
    ['Látex blanco galón', 30, 10500, 'GL'],
  ] },
  { tipo: 33, folio: 9233, fecha: '2026-10-07', proveedor: '77777777-7', credito: true, lineas: [
    ['Escalera aluminio 5 peldaños', 6, 24500, 'UN'],
    ['Taladro percutor 650 W', 4, 31500, 'UN'],
  ] },
];

const NOMBRE_TIPO = /** @type {Record<number, string>} */ ({
  33: 'Factura Electrónica',
  34: 'Factura No Afecta o Exenta Electrónica',
  61: 'Nota de Crédito Electrónica',
});
const NOTAS_CREDITO = new Set([61, 112]);
const RUTS_SINTETICOS = new Set([
  '11111111-1', '22222222-2', '33333333-3', '44444444-4', '55555555-5',
  '66666666-6', '77777777-7', '88888888-8', '99999999-9', '12345678-5',
]);
/**
 * Los RUT que la empresa del respaldo puede tener: los de la lista sintética que la API acepta en una sesión
 * de prueba (22222222-2 y 33333333-3 quedan reservados). El primero es el del respaldo de siempre.
 */
export const RUTS_DE_EMPRESA = Object.freeze([
  '11111111-1', '44444444-4', '55555555-5', '66666666-6',
  '77777777-7', '88888888-8', '99999999-9', '12345678-5',
]);

// --- El modelo de cada documento (PRD §8.1) --------------------------------------------------------------

/**
 * @typedef {{ linea: number, codigos: { tipo: string, valor: string }[], nombre: string,
 *   descripcion: string | null, cantidad: number, unidad: string | null, precio_unitario: number,
 *   descuento_pct: null, descuento_monto: null, exento: boolean, monto: number,
 *   codigo_producto?: string | null }} Linea
 * @typedef {{ neto: number | null, exento: number | null, tasa_iva: number | null, iva: number | null,
 *   otros_impuestos: never[], total: number }} Totales
 * @typedef {{ tipo_doc: string, folio: string, fecha: string, codigo: number, razon: string }} Referencia
 * @typedef {{ id: string, tipo_dte: number, tipo_dte_nombre: string, folio: number, fecha_emision: string,
 *   fecha_vencimiento: string | null, forma_pago: number, medio_pago: null, moneda: string,
 *   emisor: Record<string, unknown> & { rut: string, razon_social: string },
 *   receptor: Record<string, unknown> & { rut: string, razon_social: string },
 *   totales: Totales, referencias: Referencia[], detalle: Linea[], descuentos_recargos_globales: never[],
 *   estado_sii: string, digest_verificado: boolean, reparacion: null,
 *   archivos: { xml: string, pdf: string } }} Documento
 */

/** @param {string} fecha @param {number} dias */
function sumarDias(fecha, dias) {
  const fin = new Date(`${fecha}T00:00:00Z`);
  fin.setUTCDate(fin.getUTCDate() + dias);
  return fin.toISOString().slice(0, 10);
}

/** @param {Parte} parte */
function comoEmisor(parte) {
  return {
    rut: parte.rut,
    razon_social: parte.razon_social,
    giro: parte.giro,
    acteco: parte.acteco ?? [],
    direccion: parte.direccion,
    comuna: parte.comuna,
    ciudad: parte.ciudad,
    email: parte.email,
    telefono: null,
  };
}

/** @param {Parte} parte */
function comoReceptor(parte) {
  return {
    rut: parte.rut,
    razon_social: parte.razon_social,
    giro: parte.giro,
    direccion: parte.direccion,
    comuna: parte.comuna,
    ciudad: parte.ciudad,
    email: parte.email,
    contacto: parte.contacto,
  };
}

/** @param {Linea[]} detalle @returns {Totales} */
function totalesDe(detalle) {
  const afecto = detalle.filter((l) => !l.exento).reduce((suma, l) => suma + l.monto, 0);
  const exento = detalle.filter((l) => l.exento).reduce((suma, l) => suma + l.monto, 0);
  const hayAfecto = detalle.some((l) => !l.exento);
  const iva = hayAfecto ? Math.round((afecto * TASA_IVA) / 100) : null;
  return {
    neto: hayAfecto ? afecto : null,
    exento: detalle.some((l) => l.exento) ? exento : null,
    tasa_iva: hayAfecto ? TASA_IVA : null,
    iva,
    otros_impuestos: [],
    total: afecto + exento + (iva ?? 0),
  };
}

/**
 * @param {{ sentido: 'emitidos' | 'recibidos', tipo: number, folio: number, fecha: string,
 *   emisor: Parte, receptor: Parte, credito?: boolean, refiere?: Referida, razon?: string,
 *   detalle: Linea[] }} datos
 * @returns {Documento}
 */
function documento({ sentido, tipo, folio, fecha, emisor, receptor, credito, refiere, razon, detalle }) {
  const id = `${emisor.rut}_${tipo}_${folio}`;
  return {
    id,
    tipo_dte: tipo,
    tipo_dte_nombre: NOMBRE_TIPO[tipo] ?? String(tipo),
    folio,
    fecha_emision: fecha,
    fecha_vencimiento: credito ? sumarDias(fecha, 30) : null,
    forma_pago: credito ? 2 : 1,
    medio_pago: null,
    moneda: 'CLP',
    emisor: comoEmisor(emisor),
    receptor: comoReceptor(receptor),
    totales: totalesDe(detalle),
    referencias: refiere
      ? [{ tipo_doc: String(refiere.tipo), folio: String(refiere.folio), fecha: refiere.fecha, codigo: 3, razon: razon ?? '' }]
      : [],
    detalle,
    descuentos_recargos_globales: [],
    estado_sii: 'Aceptado',
    digest_verificado: false,
    reparacion: null,
    archivos: { xml: `${sentido}/${id}.xml`, pdf: `${sentido}/${id}.pdf` },
  };
}

/** @param {string} codigo */
function producto(codigo) {
  const encontrado = PRODUCTOS.find((p) => p.codigo === codigo);
  if (!encontrado) throw new Error(`producto desconocido: ${codigo}`);
  return encontrado;
}

/** @param {Parte} empresa @param {Contrapartes} clientes @returns {Documento[]} */
function ventas(empresa, clientes) {
  return VENTAS.map((venta) => {
    const cliente = clientes.de(venta.cliente);
    if (!cliente) throw new Error(`cliente desconocido: ${venta.cliente}`);
    const detalle = venta.lineas.map(([codigo, nombre, cantidad, precio], i) => {
      const item = producto(codigo);
      return {
        linea: i + 1,
        codigos: item.interno ? [{ tipo: 'INT1', valor: item.interno }] : [],
        nombre,
        descripcion: null,
        cantidad,
        unidad: item.unidad,
        precio_unitario: precio,
        descuento_pct: null,
        descuento_monto: null,
        exento: item.exento,
        monto: cantidad * precio,
        codigo_producto: codigo,
      };
    });
    return documento({ ...venta, sentido: 'emitidos', emisor: empresa, receptor: cliente, detalle });
  });
}

/** @param {Parte} empresa @param {Contrapartes} proveedores @returns {Documento[]} */
function compras(empresa, proveedores) {
  return COMPRAS.map((compra) => {
    const proveedor = proveedores.de(compra.proveedor);
    if (!proveedor) throw new Error(`proveedor desconocido: ${compra.proveedor}`);
    const detalle = compra.lineas.map(([nombre, cantidad, precio, unidad], i) => ({
      linea: i + 1,
      codigos: [],
      nombre,
      descripcion: null,
      cantidad,
      unidad,
      precio_unitario: precio,
      descuento_pct: null,
      descuento_monto: null,
      exento: compra.tipo === 34,
      monto: cantidad * precio,
    }));
    return documento({ ...compra, sentido: 'recibidos', emisor: proveedor, receptor: empresa, detalle });
  });
}

/**
 * @typedef {{ partes: Record<string, Parte>, de: (rut: string) => Parte | undefined }} Contrapartes
 */

/**
 * Las contrapartes de un lado sin la que tiene el RUT de la empresa, que no puede venderse ni comprarse a sí
 * misma: sus documentos pasan a la primera de las otras. Los RUT sintéticos son diez y los diez ya están en
 * uso, así que no hay uno libre que darle. Con 11111111-1 no hay ninguna que quitar.
 * @param {Record<string, Parte>} partes @param {string} rutEmpresa @returns {Contrapartes}
 */
function sinLaEmpresa(partes, rutEmpresa) {
  const restantes = Object.fromEntries(Object.entries(partes).filter(([rut]) => rut !== rutEmpresa));
  const suplente = Object.keys(restantes)[0] ?? '';
  return { partes: restantes, de: (rut) => restantes[rut === rutEmpresa ? suplente : rut] };
}

/**
 * Clientes o proveedores (PRD §8.2): los datos maestros del documento más reciente; las notas de crédito
 * restan en `monto_total`.
 * @param {Documento[]} documentos @param {'emisor' | 'receptor'} lado @param {Record<string, Parte>} partes
 */
function contrapartes(documentos, lado, partes) {
  return Object.keys(partes).map((rut) => {
    const parte = /** @type {Parte} */ (partes[rut]);
    const suyos = documentos.filter((d) => d[lado].rut === rut);
    if (suyos.length === 0) throw new Error(`${rut} no tiene documentos`);
    const fechas = suyos.map((d) => d.fecha_emision).sort();
    return {
      rut,
      razon_social: parte.razon_social,
      giro: parte.giro,
      direccion: parte.direccion,
      comuna: parte.comuna,
      ciudad: parte.ciudad,
      contacto: parte.contacto,
      email: parte.email,
      otros_contactos: [],
      otros_emails: [],
      primer_documento: fechas[0],
      ultimo_documento: fechas[fechas.length - 1],
      cantidad_documentos: suyos.length,
      monto_total: suyos.reduce((suma, d) => suma + (NOTAS_CREDITO.has(d.tipo_dte) ? -1 : 1) * d.totales.total, 0),
    };
  });
}

/**
 * El catálogo normalizado (PRD §8.3): precios de las líneas de facturas (las notas no entran), los
 * nombres con que se vendió cada producto como alias y los códigos internos como códigos de origen.
 * @param {Documento[]} documentos
 */
function catalogo(documentos) {
  return PRODUCTOS.map((item) => {
    /** @type {{ fecha: string, nota: boolean, precio: number, nombre: string }[]} */
    const usos = [];
    for (const doc of documentos) {
      for (const linea of doc.detalle) {
        if (linea.codigo_producto !== item.codigo) continue;
        usos.push({
          fecha: doc.fecha_emision,
          nota: NOTAS_CREDITO.has(doc.tipo_dte),
          precio: linea.precio_unitario,
          nombre: linea.nombre,
        });
      }
    }
    // Las fechas de las ventas no se repiten, así que ordenar por fecha basta para saber el último precio.
    const valores = usos
      .filter((u) => !u.nota)
      .sort((a, b) => a.fecha.localeCompare(b.fecha))
      .map((u) => u.precio);
    if (valores.length === 0) throw new Error(`${item.codigo} no se vende en ninguna factura`);
    return {
      codigo: item.codigo,
      nombre: item.nombre,
      tipo: item.tipo,
      unidad: item.unidad,
      exento: item.exento,
      precio: {
        ultimo: valores[valores.length - 1],
        minimo: Math.min(...valores),
        maximo: Math.max(...valores),
      },
      monedas: ['CLP'],
      alias: [...new Set(usos.map((u) => u.nombre))].sort(),
      codigos_origen: item.interno ? [item.interno] : [],
    };
  });
}

// --- XML (DTE mínimo, sin firma) -----------------------------------------------------------------------

/** @param {unknown} valor */
function escaparXml(valor) {
  return String(valor).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

/** @param {string} nombre @param {unknown} valor */
function hoja(nombre, valor) {
  return valor === null || valor === undefined || valor === '' ? '' : `<${nombre}>${escaparXml(valor)}</${nombre}>`;
}

/** @param {Documento} doc */
function xmlDe(doc) {
  const { emisor, receptor, totales } = doc;
  const acteco = /** @type {number[]} */ (emisor.acteco);
  const detalle = doc.detalle.map((l) =>
    [
      '    <Detalle>',
      hoja('NroLinDet', l.linea),
      ...l.codigos.map((c) => `<CdgItem>${hoja('TpoCodigo', c.tipo)}${hoja('VlrCodigo', c.valor)}</CdgItem>`),
      l.exento ? hoja('IndExe', 1) : '',
      hoja('NmbItem', l.nombre),
      hoja('QtyItem', l.cantidad),
      hoja('UnmdItem', l.unidad),
      hoja('PrcItem', l.precio_unitario),
      hoja('MontoItem', l.monto),
      '</Detalle>',
    ].join(''),
  );
  const referencias = doc.referencias.map((r, i) =>
    [
      '    <Referencia>',
      hoja('NroLinRef', i + 1),
      hoja('TpoDocRef', r.tipo_doc),
      hoja('FolioRef', r.folio),
      hoja('FchRef', r.fecha),
      hoja('CodRef', r.codigo),
      hoja('RazonRef', r.razon),
      '</Referencia>',
    ].join(''),
  );
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!-- Documento de ejemplo, sin validez tributaria: datos inventados, sin firma ni timbre del SII. -->',
    '<DTE xmlns="http://www.sii.cl/SiiDte" version="1.0">',
    `  <Documento ID="F${doc.folio}T${doc.tipo_dte}">`,
    '    <Encabezado>',
    `      <IdDoc>${hoja('TipoDTE', doc.tipo_dte)}${hoja('Folio', doc.folio)}${hoja('FchEmis', doc.fecha_emision)}${hoja('FmaPago', doc.forma_pago)}${hoja('FchVenc', doc.fecha_vencimiento)}</IdDoc>`,
    `      <Emisor>${hoja('RUTEmisor', emisor.rut)}${hoja('RznSoc', emisor.razon_social)}${hoja('GiroEmis', emisor.giro)}${hoja('CorreoEmisor', emisor.email)}${acteco.map((a) => hoja('Acteco', a)).join('')}${hoja('DirOrigen', emisor.direccion)}${hoja('CmnaOrigen', emisor.comuna)}${hoja('CiudadOrigen', emisor.ciudad)}</Emisor>`,
    `      <Receptor>${hoja('RUTRecep', receptor.rut)}${hoja('RznSocRecep', receptor.razon_social)}${hoja('GiroRecep', receptor.giro)}${hoja('Contacto', receptor.contacto)}${hoja('CorreoRecep', receptor.email)}${hoja('DirRecep', receptor.direccion)}${hoja('CmnaRecep', receptor.comuna)}${hoja('CiudadRecep', receptor.ciudad)}</Receptor>`,
    `      <Totales>${hoja('MntNeto', totales.neto)}${hoja('MntExe', totales.exento)}${hoja('TasaIVA', totales.tasa_iva)}${hoja('IVA', totales.iva)}${hoja('MntTotal', totales.total)}</Totales>`,
    '    </Encabezado>',
    ...detalle,
    ...referencias,
    '  </Documento>',
    '</DTE>',
    '',
  ].join('\n');
}

// --- PDF (una página escrita a mano, Helvetica) ----------------------------------------------------------

/** Miles con punto, como se escriben los montos en pesos: 1234567 → "1.234.567". @param {number} n */
function miles(n) {
  const signo = n < 0 ? '-' : '';
  return signo + String(Math.abs(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

/** RUT con puntos de miles, como en un documento impreso. @param {string} rut */
function rutImpreso(rut) {
  const [cuerpo, dv] = rut.split('-');
  return `${miles(Number(cuerpo))}-${dv}`;
}

/** @param {string} fecha AAAA-MM-DD → DD-MM-AAAA */
function fechaImpresa(fecha) {
  return fecha.split('-').reverse().join('-');
}

/**
 * Un texto para un string literal de PDF en WinAnsiEncoding. Se admite solo lo que WinAnsi y Latin-1
 * escriben igual (ASCII y 0xA0-0xFF: tildes, eñe, «°»), porque el PDF se escribe en Latin-1.
 * @param {string} s
 */
function textoPdf(s) {
  for (const caracter of s) {
    const codigo = caracter.codePointAt(0) ?? 0;
    if ((codigo >= 0x80 && codigo < 0xa0) || codigo > 0xff) {
      throw new Error(`carácter que el PDF no puede escribir: ${caracter}`);
    }
  }
  return s.replaceAll('\\', '\\\\').replaceAll('(', '\\(').replaceAll(')', '\\)');
}

/** @param {Documento} doc */
function pdfDe(doc) {
  /** @type {string[]} */
  const ops = [];
  /** @param {number} x @param {number} y @param {string} s @param {{ negrita?: boolean, tamano?: number, derecha?: boolean }} [opciones] */
  const escribir = (x, y, s, opciones = {}) => {
    const tamano = opciones.tamano ?? 10;
    // Helvetica no es monoespaciada; para alinear a la derecha basta una aproximación de 0,55 em por carácter.
    const desde = opciones.derecha ? x - s.length * tamano * 0.55 : x;
    ops.push(`BT /${opciones.negrita ? 'F2' : 'F1'} ${tamano} Tf 1 0 0 1 ${desde.toFixed(1)} ${y} Tm (${textoPdf(s)}) Tj ET`);
  };
  const { emisor, receptor, totales } = doc;

  escribir(50, 750, emisor.razon_social, { negrita: true, tamano: 14 });
  escribir(50, 734, `RUT ${rutImpreso(emisor.rut)}`);
  escribir(50, 720, String(emisor.giro));
  escribir(50, 706, `${emisor.direccion}, ${emisor.comuna}`);
  ops.push('0.8 w 380 690 m 562 690 l 562 762 l 380 762 l h S');
  // El nombre del tipo, en renglones de hasta 30 caracteres para que no se salga del recuadro.
  /** @type {string[]} */
  const renglones = [];
  for (const palabra of doc.tipo_dte_nombre.toUpperCase().split(' ')) {
    const ultimo = renglones.length - 1;
    if (ultimo >= 0 && `${renglones[ultimo]} ${palabra}`.length <= 30) renglones[ultimo] += ` ${palabra}`;
    else renglones.push(palabra);
  }
  renglones.forEach((renglon, i) => escribir(390, 748 - i * 11, renglon, { negrita: true, tamano: 9 }));
  escribir(390, 719, `N° ${doc.folio}`, { negrita: true, tamano: 14 });
  escribir(390, 700, `Fecha de emisión: ${fechaImpresa(doc.fecha_emision)}`, { tamano: 9 });

  escribir(50, 664, 'Receptor', { negrita: true });
  escribir(50, 648, `${receptor.razon_social}   RUT ${rutImpreso(receptor.rut)}`);
  escribir(50, 634, `Giro: ${receptor.giro}`);
  escribir(50, 620, `${receptor.direccion}, ${receptor.comuna}`);
  escribir(50, 606, `Forma de pago: ${doc.forma_pago === 2 ? 'crédito' : 'contado'}` +
    (doc.fecha_vencimiento ? `   Vence: ${fechaImpresa(doc.fecha_vencimiento)}` : ''));

  let y = 574;
  escribir(50, y, 'Cantidad', { negrita: true });
  escribir(110, y, 'Detalle', { negrita: true });
  escribir(470, y, 'Precio', { negrita: true, derecha: true });
  escribir(560, y, 'Monto', { negrita: true, derecha: true });
  ops.push(`0.5 w 50 ${y - 6} m 562 ${y - 6} l S`);
  for (const linea of doc.detalle) {
    y -= 20;
    escribir(50, y, `${linea.cantidad} ${linea.unidad ?? ''}`.trim());
    escribir(110, y, linea.nombre + (linea.exento ? ' (exento)' : ''));
    escribir(470, y, miles(linea.precio_unitario), { derecha: true });
    escribir(560, y, miles(linea.monto), { derecha: true });
  }

  for (const referencia of doc.referencias) {
    y -= 32;
    escribir(50, y, `Referencia: ${NOMBRE_TIPO[Number(referencia.tipo_doc)] ?? referencia.tipo_doc} N° ${referencia.folio} ` +
      `del ${fechaImpresa(referencia.fecha)}. ${referencia.razon}`, { tamano: 9 });
  }

  y -= 40;
  ops.push(`0.5 w 380 ${y + 14} m 562 ${y + 14} l S`);
  /** @type {[string, number | null][]} */
  const filas = [
    ['Monto neto', totales.neto],
    ['Monto exento', totales.exento],
    [`IVA ${TASA_IVA} %`, totales.iva],
  ];
  for (const [etiqueta, valor] of filas) {
    if (valor === null) continue;
    escribir(390, y, etiqueta);
    escribir(560, y, `$ ${miles(valor)}`, { derecha: true });
    y -= 16;
  }
  escribir(390, y, 'Total', { negrita: true, tamano: 12 });
  escribir(560, y, `$ ${miles(totales.total)}`, { negrita: true, tamano: 12, derecha: true });

  escribir(50, 80, 'Documento de ejemplo, sin validez tributaria', { negrita: true, tamano: 11 });
  escribir(50, 66, 'Datos inventados para probar la importación de un respaldo. El SII no lo recibió.', { tamano: 8 });

  const contenido = ops.join('\n') + '\n';
  const objetos = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
    `<< /Length ${Buffer.byteLength(contenido, 'latin1')} >>\nstream\n${contenido}endstream`,
  ];
  let salida = '%PDF-1.4\n%\xe2\xe3\xcf\xd3\n';
  /** @type {number[]} */
  const posiciones = [];
  objetos.forEach((objeto, i) => {
    posiciones.push(Buffer.byteLength(salida, 'latin1'));
    salida += `${i + 1} 0 obj\n${objeto}\nendobj\n`;
  });
  const xref = Buffer.byteLength(salida, 'latin1');
  salida += `xref\n0 ${objetos.length + 1}\n0000000000 65535 f \n`;
  for (const posicion of posiciones) salida += `${String(posicion).padStart(10, '0')} 00000 n \n`;
  salida += `trailer\n<< /Size ${objetos.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new Uint8Array(Buffer.from(salida, 'latin1'));
}

// --- El .zip ---------------------------------------------------------------------------------------------

/** @param {Parte} empresa @param {unknown} items */
function jsonDe(empresa, items) {
  const datos = {
    schema_version: '1.0',
    generado_en: GENERADO_EN,
    empresa: { rut: empresa.rut, razon_social: empresa.razon_social },
    items,
  };
  return new TextEncoder().encode(JSON.stringify(datos, null, 2) + '\n');
}

/**
 * Falla si algún RUT de los datos no está en la lista sintética, si un documento es de la empresa consigo
 * misma o si dos documentos tienen el mismo id (en el .zip, el segundo pisaría al primero).
 * @param {Documento[]} documentos
 */
function revisarRuts(documentos) {
  const ids = new Set();
  for (const doc of documentos) {
    for (const rut of [doc.emisor.rut, doc.receptor.rut]) {
      if (!RUTS_SINTETICOS.has(rut)) throw new Error(`RUT fuera de la lista sintética: ${rut}`);
    }
    if (doc.emisor.rut === doc.receptor.rut) throw new Error(`documento de ${doc.emisor.rut} consigo mismo: ${doc.id}`);
    if (ids.has(doc.id)) throw new Error(`id repetido: ${doc.id}`);
    ids.add(doc.id);
  }
}

/**
 * Arma el .zip completo en memoria, siempre con los mismos bytes. Sin `rut`, el de 11111111-1, el de
 * siempre; con uno de RUTS_DE_EMPRESA, el mismo respaldo con la empresa en ese RUT. Otro RUT tira.
 * @param {{ rut?: string }} [opciones]
 * @returns {Uint8Array}
 */
export function armar(opciones = {}) {
  const rut = opciones.rut ?? EMPRESA.rut;
  if (!RUTS_DE_EMPRESA.includes(rut)) {
    throw new Error(`RUT de empresa fuera de la lista sintética que acepta la API: ${JSON.stringify(rut)}`);
  }
  const empresa = { ...EMPRESA, rut };
  const clientes = sinLaEmpresa(CLIENTES, rut);
  const proveedores = sinLaEmpresa(PROVEEDORES, rut);
  const emitidos = ventas(empresa, clientes);
  const recibidos = compras(empresa, proveedores);
  revisarRuts([...emitidos, ...recibidos]);
  const raiz = `mipyme-backup-${empresa.rut}/`;
  /** @type {Record<string, Uint8Array>} */
  const entradas = {
    [`${raiz}ventas.json`]: jsonDe(empresa, emitidos),
    [`${raiz}compras.json`]: jsonDe(empresa, recibidos),
    [`${raiz}clientes.json`]: jsonDe(empresa, contrapartes(emitidos, 'receptor', clientes.partes)),
    [`${raiz}proveedores.json`]: jsonDe(empresa, contrapartes(recibidos, 'emisor', proveedores.partes)),
    [`${raiz}productos.json`]: jsonDe(empresa, catalogo(emitidos)),
  };
  for (const doc of [...emitidos, ...recibidos].sort((a, b) => a.archivos.xml.localeCompare(b.archivos.xml))) {
    entradas[raiz + doc.archivos.xml] = new TextEncoder().encode(xmlDe(doc));
    entradas[raiz + doc.archivos.pdf] = pdfDe(doc);
  }
  return zipSync(entradas, { level: 0, mtime: FECHA_ZIP });
}

/** @param {string} destino @param {Uint8Array} bytes */
function escribir(destino, bytes) {
  mkdirSync(dirname(destino), { recursive: true });
  writeFileSync(destino, bytes);
  console.log(`${destino}: ${bytes.length} bytes`);
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const argumentos = process.argv.slice(2);
  if (argumentos.length > 1 || (argumentos.length === 1 && argumentos[0] !== '--todos')) {
    console.error('Uso: npm run respaldo:armar [-- --todos]');
    process.exit(2);
  }
  escribir(DESTINO, armar());
  if (argumentos[0] === '--todos') {
    for (const rut of RUTS_DE_EMPRESA) escribir(`${CARPETA_POR_RUT}mipyme-backup-${rut}.zip`, armar({ rut }));
  }
}
