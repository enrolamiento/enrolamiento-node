// Prepara una versión: el paso 1 de RELEASING.md. Sube la versión en package.json, package-lock.json (su
// `version` y la del paquete raíz) y src/version.ts, cambia el título `## Sin publicar` del CHANGELOG por
// `## X.Y.Z - AAAA-MM-DD` y deja arriba una sección `## Sin publicar` vacía para lo que venga después.
//
// Uso: npm run preparar -- 0.9.0
//      node scripts/preparar-version.mjs 0.9.0 [--fecha 2026-12-09]
// Trabaja sobre los archivos de la carpeta actual y no commitea: revise el diff y commitéelo. La fecha es la de hoy
// en UTC, salvo que se pase --fecha. Si algo no cuadra (la versión mal formada o no mayor que la actual, sin
// sección `## Sin publicar` o con la sección vacía, la versión ya en el CHANGELOG, los archivos con versiones
// distintas entre sí), escribe el error en stderr, sale con 1 y no toca ningún archivo.

import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { pathToFileURL } from 'node:url';

const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const SIN_PUBLICAR = '## Sin publicar';

/**
 * Los tres números de una versión `X.Y.Z`, sin `v` ni sufijos; lanza si no lo es.
 * @param {string} version
 * @returns {number[]}
 */
function numeros(version) {
  const partes = SEMVER.exec(version);
  if (partes === null) {
    throw new Error(`«${version}» no es una versión X.Y.Z (sin «v», sin sufijos ni ceros a la izquierda)`);
  }
  return partes.slice(1).map(Number);
}

/**
 * Negativo si `a` es menor que `b`, cero si son iguales y positivo si es mayor.
 * @param {string} a
 * @param {string} b
 * @returns {number}
 */
export function compararVersiones(a, b) {
  const [x, y] = [numeros(a), numeros(b)];
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return /** @type {number} */ (x[i]) - /** @type {number} */ (y[i]);
  return 0;
}

/**
 * Lanza si `fecha` no es un día real con la forma AAAA-MM-DD.
 * @param {string} fecha
 */
function validarFecha(fecha) {
  const dia = new Date(`${fecha}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha) || Number.isNaN(dia.getTime()) || dia.toISOString().slice(0, 10) !== fecha) {
    throw new Error(`«${fecha}» no es una fecha AAAA-MM-DD`);
  }
}

/**
 * El CHANGELOG con `## Sin publicar` fechado como `## <version> - <fecha>` y una sección `## Sin publicar` vacía
 * arriba. Lanza si no hay sección `## Sin publicar`, si hay más de una, si está vacía o si la versión ya está.
 * @param {string} changelog
 * @param {string} version
 * @param {string} fecha
 * @returns {string}
 */
export function fecharChangelog(changelog, version, fecha) {
  const salto = changelog.includes('\r\n') ? '\r\n' : '\n';
  const lineas = changelog.split(/\r?\n/);
  const titulo = `## ${version}`;
  if (lineas.some((l) => l.trimEnd() === titulo || l.startsWith(`${titulo} `))) {
    throw new Error(`El CHANGELOG ya tiene la versión ${version}`);
  }
  const sinPublicar = lineas.flatMap((l, i) => (l.trimEnd() === SIN_PUBLICAR ? [i] : []));
  if (sinPublicar.length === 0) throw new Error(`El CHANGELOG no tiene la sección «${SIN_PUBLICAR}»`);
  if (sinPublicar.length > 1) throw new Error(`El CHANGELOG tiene ${sinPublicar.length} secciones «${SIN_PUBLICAR}»`);
  const inicio = /** @type {number} */ (sinPublicar[0]);
  let fin = lineas.findIndex((l, i) => i > inicio && l.startsWith('## '));
  if (fin === -1) fin = lineas.length;
  if (lineas.slice(inicio + 1, fin).every((l) => l.trim() === '')) {
    throw new Error(`La sección «${SIN_PUBLICAR}» del CHANGELOG está vacía: no hay nada que publicar`);
  }
  lineas.splice(inicio, 1, SIN_PUBLICAR, '', `${titulo} - ${fecha}`);
  return lineas.join(salto);
}

/**
 * Cambia el primer `"version": "<de>"` del texto, con la sangría dada, por `<a>`. Lanza si no lo encuentra.
 * @param {string} texto
 * @param {string} sangria
 * @param {string} de
 * @param {string} a
 * @param {number} [desde] desde qué posición buscar
 * @returns {string}
 */
function cambiarVersionJson(texto, sangria, de, a, desde = 0) {
  const buscado = `\n${sangria}"version": ${JSON.stringify(de)}`;
  const donde = texto.indexOf(buscado, desde);
  if (donde === -1) throw new Error(`No encontré ${buscado.trim()}`);
  return `${texto.slice(0, donde)}\n${sangria}"version": ${JSON.stringify(a)}${texto.slice(donde + buscado.length)}`;
}

/**
 * Prepara la versión en la carpeta dada: valida todo y recién entonces escribe los archivos.
 * @param {{ carpeta: string, version: string, fecha: string }} opciones
 * @returns {string[]} los archivos cambiados, relativos a la carpeta
 */
export function prepararVersion({ carpeta, version, fecha }) {
  numeros(version);
  validarFecha(fecha);
  /** @param {string} nombre */
  const leer = (nombre) => readFileSync(join(carpeta, nombre), 'utf8');

  const paquete = leer('package.json');
  const lock = leer('package-lock.json');
  const versionTs = leer('src/version.ts');
  const changelog = leer('CHANGELOG.md');

  const actual = /** @type {{ version: string }} */ (JSON.parse(paquete)).version;
  const lockActual = /** @type {{ version: string, packages: Record<string, { version: string }> }} */ (JSON.parse(lock));
  const enTs = /^export const VERSION: string = '([^']*)';$/m.exec(versionTs)?.[1];
  const encontradas = {
    'package.json': actual,
    'package-lock.json': lockActual.version,
    'package-lock.json (packages."")': lockActual.packages['']?.version,
    'src/version.ts': enTs,
  };
  if (Object.values(encontradas).some((v) => v !== actual)) {
    const detalle = Object.entries(encontradas).map(([archivo, v]) => `${archivo}: ${v}`).join(', ');
    throw new Error(`Los archivos no dicen la misma versión (${detalle})`);
  }
  if (compararVersiones(version, actual) <= 0) {
    throw new Error(`La versión ${version} no es mayor que la actual, ${actual}`);
  }

  const paqueteNuevo = cambiarVersionJson(paquete, '  ', actual, version);
  let lockNuevo = cambiarVersionJson(lock, '  ', actual, version);
  lockNuevo = cambiarVersionJson(lockNuevo, '      ', actual, version, lockNuevo.indexOf('\n    "": {'));
  const versionTsNuevo = versionTs.replace(
    /^export const VERSION: string = '[^']*';$/m,
    `export const VERSION: string = '${version}';`,
  );
  const changelogNuevo = fecharChangelog(changelog, version, fecha);

  // Lo único que cambia en los JSON es la versión.
  const esperado = /** @type {{ version: string }} */ (JSON.parse(paquete));
  esperado.version = version;
  const lockEsperado = /** @type {typeof lockActual} */ (JSON.parse(lock));
  lockEsperado.version = version;
  /** @type {{ version: string }} */ (lockEsperado.packages['']).version = version;
  if (!isDeepStrictEqual(JSON.parse(paqueteNuevo), esperado) || !isDeepStrictEqual(JSON.parse(lockNuevo), lockEsperado)) {
    throw new Error('Cambiar la versión en package.json o package-lock.json cambiaría algo más');
  }

  /** @type {[string, string][]} */
  const escribir = [
    ['package.json', paqueteNuevo],
    ['package-lock.json', lockNuevo],
    ['src/version.ts', versionTsNuevo],
    ['CHANGELOG.md', changelogNuevo],
  ];
  for (const [nombre, texto] of escribir) writeFileSync(join(carpeta, nombre), texto);
  return escribir.map(([nombre]) => nombre);
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const argumentos = process.argv.slice(2);
  let fecha = new Date().toISOString().slice(0, 10);
  const posicion = argumentos.indexOf('--fecha');
  if (posicion !== -1) {
    fecha = argumentos[posicion + 1] ?? '';
    argumentos.splice(posicion, 2);
  }
  if (argumentos.length !== 1 || fecha === '') {
    console.error('Uso: npm run preparar -- <X.Y.Z> [--fecha AAAA-MM-DD]');
    process.exit(2);
  }
  const version = /** @type {string} */ (argumentos[0]);
  try {
    const cambiados = prepararVersion({ carpeta: process.cwd(), version, fecha });
    console.log(`Versión ${version} preparada con fecha ${fecha} en ${cambiados.join(', ')}.`);
    console.log('Revise el diff y commitéelo.');
  } catch (error) {
    console.error(`preparar: ${error instanceof Error ? error.message : error}`);
    process.exitCode = 1;
  }
}
