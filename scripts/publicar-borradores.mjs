// Qué borradores de GitHub Release se pueden publicar: los de una versión que npm ya publicó (aprobada en «Staged
// Packages», no solo en espera) y cuya etiqueta existe. Lo usa el flujo `Publish drafts`
// (.github/workflows/publicar-borradores.yml), que baja los tres datos y publica lo que este script escribe; el
// script no usa la red ni cambia nada.
//
// Uso: node scripts/publicar-borradores.mjs <releases.json> <npm.json> <etiquetas.txt>
//
// - releases.json: la salida de `gh release list --json tagName,name,isDraft`.
// - npm.json: el documento del paquete en el registro, https://registry.npmjs.org/enrolamiento. Lista en `versions`
//   solo las versiones publicadas: una versión en espera no aparece hasta que se aprueba.
// - etiquetas.txt: la salida de `git ls-remote --tags --refs origin` (`<sha>\trefs/tags/<etiqueta>` por línea).
//
// Escribe en stdout la etiqueta de cada borrador que se puede publicar, una por línea, y en stderr por qué deja cada
// uno de los demás. Un borrador se publica solo si su etiqueta es `vX.Y.Z`, su título es el mismo `vX.Y.Z` (los que
// crea release.yml), npm tiene la versión `X.Y.Z` y la etiqueta existe en el repositorio. Sale con 0 aunque no haya
// nada que publicar, y con 2 si faltan argumentos o un archivo no se puede leer o no tiene la forma esperada.
//
// Sin dependencias, solo Node.

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const PAQUETE = 'enrolamiento';
const VERSION = /^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

/** Un archivo de entrada no tiene la forma esperada. */
export class ErrorDeEntrada extends Error {}

/**
 * @typedef {object} Resultado
 * @property {string[]} publicar Las etiquetas de los borradores que se publican, en el orden de la lista.
 * @property {string[]} mensajes Qué se hace con cada borrador, para stderr.
 */

/**
 * Decide qué borradores se publican. `npm` se lee solo si hay borradores.
 * @param {string} releases El JSON de `gh release list`.
 * @param {() => string} npm El documento del paquete en el registro.
 * @param {string} etiquetas La salida de `git ls-remote --tags --refs`.
 * @returns {Resultado}
 */
export function borradoresParaPublicar(releases, npm, etiquetas) {
  const borradores = leerBorradores(releases);
  if (borradores.length === 0) return { publicar: [], mensajes: ['No hay borradores.'] };
  const versiones = versionesEnNpm(npm());
  const existentes = leerEtiquetas(etiquetas);
  /** @type {Resultado} */
  const resultado = { publicar: [], mensajes: [] };
  for (const [etiqueta, titulo] of borradores) {
    const motivo = motivoParaDejarlo(etiqueta, titulo, versiones, existentes);
    if (motivo === null) {
      resultado.publicar.push(etiqueta);
      resultado.mensajes.push(`${etiqueta}: npm ya la publicó y la etiqueta existe; se publica.`);
    } else {
      resultado.mensajes.push(`${etiqueta}: queda como borrador, ${motivo}.`);
    }
  }
  return resultado;
}

/**
 * Por qué un borrador no se publica todavía, o null si se puede publicar.
 * @param {string} etiqueta
 * @param {string} titulo
 * @param {Set<string>} versiones
 * @param {Set<string>} etiquetas
 * @returns {string | null}
 */
function motivoParaDejarlo(etiqueta, titulo, versiones, etiquetas) {
  if (!VERSION.test(etiqueta)) return 'su etiqueta no es vX.Y.Z';
  if (titulo !== etiqueta) return `su título no es ${etiqueta}`;
  if (!versiones.has(etiqueta.slice(1))) return 'npm todavía no la publicó';
  if (!etiquetas.has(etiqueta)) return 'la etiqueta no existe en el repositorio';
  return null;
}

/**
 * Los borradores, como pares [etiqueta, título], en el orden del archivo.
 * @param {string} json
 * @returns {[string, string][]}
 */
function leerBorradores(json) {
  const releases = leerJson(json);
  if (!Array.isArray(releases)) throw new ErrorDeEntrada('la lista de releases no es un arreglo JSON.');
  /** @type {[string, string][]} */
  const borradores = [];
  for (const release of releases) {
    if (
      typeof release !== 'object' ||
      release === null ||
      typeof release.tagName !== 'string' ||
      typeof release.name !== 'string' ||
      typeof release.isDraft !== 'boolean'
    ) {
      throw new ErrorDeEntrada('un release de la lista no trae tagName, name e isDraft.');
    }
    if (release.isDraft) borradores.push([release.tagName, release.name]);
  }
  return borradores;
}

/**
 * Las versiones publicadas del paquete (las claves de `versions`, `0.8.0`).
 * @param {string} json
 * @returns {Set<string>}
 */
function versionesEnNpm(json) {
  const documento = leerJson(json);
  if (
    typeof documento !== 'object' ||
    documento === null ||
    documento.name !== PAQUETE ||
    typeof documento.versions !== 'object' ||
    documento.versions === null ||
    Array.isArray(documento.versions)
  ) {
    throw new ErrorDeEntrada(`la respuesta de npm no trae el paquete ${PAQUETE}.`);
  }
  return new Set(Object.keys(documento.versions));
}

/**
 * Las etiquetas del repositorio, de las líneas `<sha>\trefs/tags/<etiqueta>` de `git ls-remote`.
 * @param {string} texto
 * @returns {Set<string>}
 */
function leerEtiquetas(texto) {
  const etiquetas = new Set();
  for (const linea of texto.split(/\r\n|\n|\r/)) {
    const coincidencia = /^[0-9a-f]{40,64}\trefs\/tags\/([^\s^]+)$/.exec(linea);
    if (coincidencia !== null) etiquetas.add(/** @type {string} */ (coincidencia[1]));
  }
  return etiquetas;
}

/**
 * @param {string} texto
 * @returns {any}
 */
function leerJson(texto) {
  try {
    return JSON.parse(texto);
  } catch {
    return undefined;
  }
}

/**
 * @param {string} archivo
 * @returns {string}
 */
function leerArchivo(archivo) {
  try {
    return readFileSync(archivo, 'utf8');
  } catch {
    throw new ErrorDeEntrada(`no se pudo leer ${archivo}.`);
  }
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const argumentos = process.argv.slice(2);
  if (argumentos.length !== 3) {
    console.error('Uso: node scripts/publicar-borradores.mjs <releases.json> <npm.json> <etiquetas.txt>');
    process.exit(2);
  }
  const [releases, npm, etiquetas] = /** @type {[string, string, string]} */ (argumentos);
  try {
    const { publicar, mensajes } = borradoresParaPublicar(
      leerArchivo(releases),
      () => leerArchivo(npm),
      leerArchivo(etiquetas),
    );
    for (const mensaje of mensajes) console.error(mensaje);
    for (const etiqueta of publicar) process.stdout.write(`${etiqueta}\n`);
  } catch (error) {
    console.error(`publicar-borradores: ${error instanceof Error ? error.message : error}`);
    process.exitCode = 2;
  }
}
