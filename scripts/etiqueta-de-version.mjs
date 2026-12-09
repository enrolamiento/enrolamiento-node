// Crea, comprueba y borra etiquetas por la API de GitHub, con el token de instalación de la App de etiquetas. Lo usan
// el job `release` de .github/workflows/release.yml (crea `vX.Y.Z`) y .github/workflows/probar-app.yml (crea, comprueba
// y borra `v0.0.0-prueba.<corrida>`): los dos recorren el mismo código.
//
// Uso: node scripts/etiqueta-de-version.mjs crear <etiqueta> <commit> <mensaje>
//      node scripts/etiqueta-de-version.mjs existe <etiqueta> <commit>
//      node scripts/etiqueta-de-version.mjs borrar <etiqueta>
//
// Lee GH_TOKEN (el token), GITHUB_REPOSITORY (`dueño/repositorio`) y, si está, GITHUB_API_URL. Escribe en stderr lo
// que hizo y sale con 0 si quedó como se pidió, con 1 si no (el motivo en stderr) y con 2 si faltan argumentos o
// variables.
//
// - `crear`: una etiqueta anotada (primero el objeto de la etiqueta, después la referencia). Crear la referencia nunca
//   reemplaza una que existe (la API contesta 422): si ya existe y apunta a `commit`, la deja y sale con 0, así volver
//   a correr el job después de etiquetar sigue; si apunta a otro commit, falla y no la toca.
// - `existe`: sale con 0 solo si la etiqueta existe y apunta a `commit`.
// - `borrar`: solo borra etiquetas de prueba, `v0.0.0-prueba.<número>`; cualquier otra la rechaza sin llamar a la
//   API. Si ya no existe, no hay nada que borrar y sale con 0.
//
// Cada llamada se reintenta ante errores de red, 429 y 5xx: una respuesta que se perdió después de crear la referencia
// se ve en el reintento como el 422 de una etiqueta que ya existe sobre el mismo commit, y sigue. Sin dependencias,
// solo Node: `release` lo corre sin instalar nada.

import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const PRUEBA = /^v0\.0\.0-prueba\.[1-9]\d*$/;
const NOMBRE = /^v[0-9A-Za-z.-]+$/;
const COMMIT = /^[0-9a-f]{40}$/;

/** La etiqueta no quedó como se pidió: existe sobre otro commit, la API la rechazó o no se puede borrar. */
export class ErrorDeEtiqueta extends Error {}

/**
 * @typedef {object} Api
 * @property {string} token
 * @property {string} repositorio `dueño/repositorio`.
 * @property {string} [url] Por omisión, https://api.github.com.
 * @property {typeof fetch} [fetch] Para las pruebas; por omisión, el de Node.
 * @property {number} [intentos] Cuántas veces se hace cada llamada antes de rendirse. Por omisión, 5.
 * @property {(ms: number) => Promise<void>} [esperar] Para las pruebas; por omisión, un temporizador.
 * @property {(linea: string) => void} [registrar] Adónde va lo que hizo; por omisión, stderr.
 */

/**
 * @typedef {object} Respuesta
 * @property {number} status
 * @property {any} cuerpo El JSON de la respuesta, o null.
 */

/**
 * Crea la etiqueta anotada `etiqueta` sobre `commit`, o la deja si ya existe sobre ese commit.
 * @param {Api} api
 * @param {string} etiqueta
 * @param {string} commit
 * @param {string} mensaje
 * @returns {Promise<'creada' | 'ya-existia'>}
 */
export async function crearEtiqueta(api, etiqueta, commit, mensaje) {
  validar(etiqueta, commit);
  const actual = await commitDeLaEtiqueta(api, etiqueta);
  if (actual !== null) return yaExiste(api, etiqueta, commit, actual);

  const objeto = await llamar(api, 'POST', 'git/tags', { tag: etiqueta, message: mensaje, object: commit, type: 'commit' });
  if (objeto.status !== 201 || typeof objeto.cuerpo?.sha !== 'string') {
    throw new ErrorDeEtiqueta(`la API no creó el objeto de la etiqueta ${etiqueta}${detalle(objeto)}`);
  }
  const referencia = await llamar(api, 'POST', 'git/refs', { ref: `refs/tags/${etiqueta}`, sha: objeto.cuerpo.sha });
  if (referencia.status === 201) {
    registrar(api, `${etiqueta} -> ${commit}`);
    return 'creada';
  }
  // 422: la referencia ya existe. La creó otro entre medio, o esta misma llamada en un intento cuya respuesta se perdió.
  if (referencia.status === 422) {
    const ahora = await commitDeLaEtiqueta(api, etiqueta);
    if (ahora !== null) return yaExiste(api, etiqueta, commit, ahora);
  }
  throw new ErrorDeEtiqueta(`la API no creó la referencia de ${etiqueta}${detalle(referencia)}`);
}

/**
 * Lanza si `etiqueta` no existe o no apunta a `commit`.
 * @param {Api} api
 * @param {string} etiqueta
 * @param {string} commit
 */
export async function comprobarEtiqueta(api, etiqueta, commit) {
  validar(etiqueta, commit);
  const actual = await commitDeLaEtiqueta(api, etiqueta);
  if (actual === null) throw new ErrorDeEtiqueta(`${etiqueta} no existe`);
  if (actual !== commit) throw new ErrorDeEtiqueta(`${etiqueta} apunta a ${actual}, no a ${commit}`);
  registrar(api, `${etiqueta} existe y apunta a ${commit}.`);
}

/**
 * Borra la etiqueta de prueba `etiqueta`; si ya no existe, no hace nada. Rechaza cualquier etiqueta que no sea de
 * prueba sin llamar a la API.
 * @param {Api} api
 * @param {string} etiqueta
 * @returns {Promise<'borrada' | 'no-existia'>}
 */
export async function borrarEtiquetaDePrueba(api, etiqueta) {
  if (!PRUEBA.test(etiqueta)) {
    throw new ErrorDeEtiqueta(`«${etiqueta}» no es una etiqueta de prueba (v0.0.0-prueba.<número>): no se borra`);
  }
  const respuesta = await llamar(api, 'DELETE', `git/refs/tags/${etiqueta}`);
  // 422 o 404: no existe. Puede ser porque la borró el intento anterior, cuya respuesta se perdió.
  if (respuesta.status === 204 || respuesta.status === 404 || respuesta.status === 422) {
    if ((await commitDeLaEtiqueta(api, etiqueta)) === null) {
      registrar(api, respuesta.status === 204 ? `${etiqueta} borrada.` : `${etiqueta} no existía.`);
      return respuesta.status === 204 ? 'borrada' : 'no-existia';
    }
  }
  throw new ErrorDeEtiqueta(`${etiqueta} no se pudo borrar${detalle(respuesta)}`);
}

/**
 * El commit al que apunta la etiqueta (la anotada se resuelve a su commit), o null si no existe.
 * @param {Api} api
 * @param {string} etiqueta
 * @returns {Promise<string | null>}
 */
async function commitDeLaEtiqueta(api, etiqueta) {
  const referencia = await llamar(api, 'GET', `git/ref/tags/${etiqueta}`);
  if (referencia.status === 404) return null;
  const objeto = referencia.cuerpo?.object;
  if (referencia.status !== 200 || typeof objeto?.sha !== 'string') {
    throw new ErrorDeEtiqueta(`no se pudo leer ${etiqueta} (HTTP ${referencia.status})`);
  }
  if (objeto.type === 'commit') return objeto.sha;
  if (objeto.type !== 'tag') throw new ErrorDeEtiqueta(`${etiqueta} apunta a un ${objeto.type}, no a un commit`);
  const anotada = await llamar(api, 'GET', `git/tags/${objeto.sha}`);
  const destino = anotada.cuerpo?.object;
  if (anotada.status !== 200 || destino?.type !== 'commit' || typeof destino?.sha !== 'string') {
    throw new ErrorDeEtiqueta(`no se pudo leer el objeto de ${etiqueta} (HTTP ${anotada.status})`);
  }
  return destino.sha;
}

/**
 * @param {Api} api
 * @param {string} etiqueta
 * @param {string} commit
 * @param {string} actual
 * @returns {'ya-existia'}
 */
function yaExiste(api, etiqueta, commit, actual) {
  if (actual !== commit) {
    throw new ErrorDeEtiqueta(`${etiqueta} ya existe y apunta a ${actual}, no a ${commit}: no se mueve`);
  }
  registrar(api, `${etiqueta} ya existía sobre ${commit}; no se toca.`);
  return 'ya-existia';
}

/**
 * Una llamada a la API del repositorio, reintentada ante errores de red, 429 y 5xx.
 * @param {Api} api
 * @param {'GET' | 'POST' | 'DELETE'} metodo
 * @param {string} ruta Relativa a `repos/<repositorio>/`.
 * @param {Record<string, string>} [cuerpo]
 * @returns {Promise<Respuesta>}
 */
async function llamar(api, metodo, ruta, cuerpo) {
  const pedirA = api.fetch ?? fetch;
  const intentos = api.intentos ?? 5;
  const esperar = api.esperar ?? ((ms) => new Promise((listo) => setTimeout(listo, ms)));
  const url = `${(api.url ?? 'https://api.github.com').replace(/\/+$/, '')}/repos/${api.repositorio}/${ruta}`;
  let ultimo = '';
  for (let intento = 1; intento <= intentos; intento++) {
    if (intento > 1) await esperar(2000 * 2 ** (intento - 2));
    let respuesta;
    try {
      respuesta = await pedirA(url, {
        method: metodo,
        headers: {
          accept: 'application/vnd.github+json',
          authorization: `Bearer ${api.token}`,
          'x-github-api-version': '2022-11-28',
          ...(cuerpo === undefined ? {} : { 'content-type': 'application/json' }),
        },
        ...(cuerpo === undefined ? {} : { body: JSON.stringify(cuerpo) }),
        signal: AbortSignal.timeout(30_000),
      });
    } catch (error) {
      ultimo = error instanceof Error ? error.message : String(error);
      registrar(api, `${metodo} ${ruta}: ${ultimo}; intento ${intento} de ${intentos}.`);
      continue;
    }
    if (respuesta.status === 429 || respuesta.status >= 500) {
      ultimo = `HTTP ${respuesta.status}`;
      registrar(api, `${metodo} ${ruta}: ${ultimo}; intento ${intento} de ${intentos}.`);
      continue;
    }
    const texto = await respuesta.text();
    let json = null;
    try {
      json = texto === '' ? null : JSON.parse(texto);
    } catch {
      json = null;
    }
    return { status: respuesta.status, cuerpo: json };
  }
  throw new ErrorDeEtiqueta(`${metodo} ${ruta} no contestó después de ${intentos} intentos (${ultimo})`);
}

/**
 * El código y el mensaje de una respuesta de la API, para el error: ` (HTTP 422: Reference already exists)`.
 * @param {Respuesta} respuesta
 * @returns {string}
 */
function detalle(respuesta) {
  const mensaje = typeof respuesta.cuerpo?.message === 'string' ? `: ${respuesta.cuerpo.message}` : '';
  return ` (HTTP ${respuesta.status}${mensaje})`;
}

/**
 * @param {string} etiqueta
 * @param {string} commit
 */
function validar(etiqueta, commit) {
  if (!NOMBRE.test(etiqueta)) throw new TypeError(`«${etiqueta}» no es un nombre de etiqueta vX.Y.Z…`);
  if (!COMMIT.test(commit)) throw new TypeError(`«${commit}» no es un commit de 40 caracteres hexadecimales`);
}

/**
 * @param {Api} api
 * @param {string} linea
 */
function registrar(api, linea) {
  (api.registrar ?? ((l) => process.stderr.write(`${l}\n`)))(linea);
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [orden, ...argumentos] = process.argv.slice(2);
  const cuantos = { crear: 3, existe: 2, borrar: 1 }[orden ?? ''];
  const token = process.env['GH_TOKEN'] ?? '';
  const repositorio = process.env['GITHUB_REPOSITORY'] ?? '';
  if (cuantos === undefined || argumentos.length !== cuantos || token === '' || !/^[^/\s]+\/[^/\s]+$/.test(repositorio)) {
    console.error(
      'Uso: node scripts/etiqueta-de-version.mjs crear <etiqueta> <commit> <mensaje>\n' +
        '     node scripts/etiqueta-de-version.mjs existe <etiqueta> <commit>\n' +
        '     node scripts/etiqueta-de-version.mjs borrar <etiqueta>\n' +
        'Con GH_TOKEN y GITHUB_REPOSITORY (dueño/repositorio) en el entorno.',
    );
    process.exit(2);
  }
  /** @type {Api} */
  const api = { token, repositorio, url: process.env['GITHUB_API_URL'] || undefined };
  const [etiqueta, commit, mensaje] = /** @type {[string, string, string]} */ (argumentos);
  try {
    if (orden === 'crear') await crearEtiqueta(api, etiqueta, commit, mensaje);
    else if (orden === 'existe') await comprobarEtiqueta(api, etiqueta, commit);
    else await borrarEtiquetaDePrueba(api, etiqueta);
  } catch (error) {
    console.error(`etiqueta-de-version: ${error instanceof Error ? error.message : error}`);
    process.exitCode = error instanceof TypeError ? 2 : 1;
  }
}
