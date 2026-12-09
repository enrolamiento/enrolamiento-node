// Si una versión del paquete ya está en npm, y si salió del commit que se va a etiquetar. Lo usa el flujo `Release`
// (.github/workflows/release.yml): `checks` lo corre antes de pedir la aprobación y `release`, antes de
// `npm stage publish`, para que volver a correr el job después de publicar no publique dos veces ni etiquete un
// paquete que salió de otra corrida.
//
// Uso: node scripts/paquete-publicado.mjs <versión> <commit>
//
// Escribe en stdout una palabra y sale con 0:
// - `ausente`: npm no tiene la versión; se puede publicar.
// - `mismo-commit`: npm ya la tiene y el paquete declara ese commit; no se publica de nuevo, se sigue.
// Sale con 1, y el motivo en stderr, si npm la tiene y declara otro commit, o ninguno, o si la versión se
// despublicó (npm no deja reusarla). Sale con 2 si faltan argumentos o el registro no contesta después de reintentar.
//
// El commit declarado sale de dos lugares, y si están los dos tienen que coincidir:
// - `gitHead` del manifiesto, que npm escribe al publicar desde la carpeta de un repositorio git. Al publicar un
//   `.tgz`, como hace hoy `release`, no hay: el paquete armado no lo trae.
// - La procedencia (SLSA) que npm guarda con la publicación de confianza: `resolvedDependencies[0].digest.gitCommit`
//   es el commit de la ejecución que publicó (GITHUB_SHA). Vale solo si es de este repositorio y de este mismo
//   `.tgz` (su sha512 es el `integrity` del manifiesto). La firma la comprobó el registro al aceptarla.
//
// Las versiones en espera («Staged Packages») no aparecen en el registro hasta que se aprueban: para este script,
// una versión en espera está `ausente` (RELEASING.md, «Cuando algo sale mal»).
//
// Sin dependencias, solo Node: `release` lo corre sin instalar nada.

import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const PAQUETE = 'enrolamiento';
export const REPOSITORIO = 'https://github.com/enrolamiento/enrolamiento-node';
const PROCEDENCIA = 'https://slsa.dev/provenance/v1';
const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const COMMIT = /^[0-9a-f]{40}$/;

/** El registro no contestó, o contestó algo que no se puede leer: se reintenta más tarde, no se decide nada. */
export class ErrorDeRegistro extends Error {}

/** El paquete publicado no es el de este commit, o no se puede saber de cuál es. */
export class OtroPaquete extends Error {}

/**
 * @typedef {object} Opciones
 * @property {string} version La versión `X.Y.Z`.
 * @property {string} commit El commit (40 caracteres hexadecimales) que se va a etiquetar.
 * @property {typeof fetch} [fetch] Para las pruebas; por omisión, el de Node.
 * @property {string} [registro] Por omisión, https://registry.npmjs.org.
 * @property {number} [intentos] Cuántas veces se pide cada documento antes de rendirse. Por omisión, 4.
 * @property {(ms: number) => Promise<void>} [esperar] Para las pruebas; por omisión, un temporizador.
 */

/**
 * `ausente` si npm no tiene la versión; `mismo-commit` si la tiene y declara `commit`. Lanza `OtroPaquete` si la
 * tiene con otro commit, sin ninguno o despublicada, y `ErrorDeRegistro` si el registro no contesta.
 * @param {Opciones} opciones
 * @returns {Promise<'ausente' | 'mismo-commit'>}
 */
export async function estadoDelPaquete(opciones) {
  const { version, commit } = opciones;
  if (!SEMVER.test(version)) throw new TypeError(`«${version}» no es una versión X.Y.Z`);
  if (!COMMIT.test(commit)) throw new TypeError(`«${commit}» no es un commit de 40 caracteres hexadecimales`);
  const registro = (opciones.registro ?? 'https://registry.npmjs.org').replace(/\/+$/, '');

  const documento = await pedir(`${registro}/${PAQUETE}`, opciones);
  if (documento === null) return 'ausente';
  if (!esObjeto(documento) || documento['name'] !== PAQUETE) {
    throw new ErrorDeRegistro(`la respuesta del registro no es el documento del paquete ${PAQUETE}`);
  }
  const versiones = esObjeto(documento['versions']) ? documento['versions'] : {};
  const manifiesto = versiones[version];
  if (manifiesto === undefined) {
    const tiempos = esObjeto(documento['time']) ? documento['time'] : {};
    if (tiempos[version] !== undefined) {
      throw new OtroPaquete(`${PAQUETE}@${version} se publicó y se despublicó: npm no deja reusar la versión`);
    }
    return 'ausente';
  }
  if (!esObjeto(manifiesto)) throw new ErrorDeRegistro(`el manifiesto de ${PAQUETE}@${version} no es un objeto`);

  /** @type {[string, string][]} */
  const declarados = [];
  if (typeof manifiesto['gitHead'] === 'string') declarados.push(['gitHead', manifiesto['gitHead']]);
  const procedencia = await commitDeLaProcedencia(manifiesto, version, opciones);
  if (procedencia !== null) declarados.push(['la procedencia', procedencia]);

  if (declarados.length === 0) {
    throw new OtroPaquete(
      `${PAQUETE}@${version} ya está en npm y no declara de qué commit salió (ni gitHead ni procedencia)`,
    );
  }
  for (const [origen, declarado] of declarados) {
    if (declarado !== commit) {
      throw new OtroPaquete(`${PAQUETE}@${version} ya está en npm y ${origen} dice ${declarado}, no ${commit}`);
    }
  }
  return 'mismo-commit';
}

/**
 * El commit de la procedencia SLSA de la versión, o null si el manifiesto no trae procedencia.
 * @param {Record<string, unknown>} manifiesto
 * @param {string} version
 * @param {Opciones} opciones
 * @returns {Promise<string | null>}
 */
async function commitDeLaProcedencia(manifiesto, version, opciones) {
  const dist = esObjeto(manifiesto['dist']) ? manifiesto['dist'] : {};
  const atestaciones = esObjeto(dist['attestations']) ? dist['attestations'] : null;
  if (atestaciones === null) return null;
  const url = atestaciones['url'];
  if (typeof url !== 'string') throw new ErrorDeRegistro(`dist.attestations de ${version} no trae url`);
  const respuesta = await pedir(url, opciones);
  const lista = esObjeto(respuesta) && Array.isArray(respuesta['attestations']) ? respuesta['attestations'] : null;
  if (lista === null) throw new ErrorDeRegistro(`las atestaciones de ${version} no se pueden leer`);

  const slsa = lista.find((a) => esObjeto(a) && a['predicateType'] === PROCEDENCIA);
  if (slsa === undefined) return null;
  const declaracion = leerDeclaracion(slsa);
  if (declaracion === null) throw new OtroPaquete(`la procedencia de ${version} no se puede decodificar`);

  const integridad = typeof dist['integrity'] === 'string' ? dist['integrity'] : '';
  const sha512 = integridad.startsWith('sha512-')
    ? Buffer.from(integridad.slice('sha512-'.length), 'base64').toString('hex')
    : null;
  const sujetos = Array.isArray(declaracion['subject']) ? declaracion['subject'] : [];
  const delPaquete = sujetos.some(
    (s) =>
      esObjeto(s) &&
      s['name'] === `pkg:npm/${PAQUETE}@${version}` &&
      esObjeto(s['digest']) &&
      sha512 !== null &&
      s['digest']['sha512'] === sha512,
  );
  if (!delPaquete) throw new OtroPaquete(`la procedencia de ${version} no es la del paquete que npm sirve`);

  const predicado = esObjeto(declaracion['predicate']) ? declaracion['predicate'] : {};
  const construccion = esObjeto(predicado['buildDefinition']) ? predicado['buildDefinition'] : {};
  const dependencias = Array.isArray(construccion['resolvedDependencies'])
    ? construccion['resolvedDependencies']
    : [];
  const fuente = dependencias[0];
  const uri = esObjeto(fuente) && typeof fuente['uri'] === 'string' ? fuente['uri'] : '';
  if (!uri.startsWith(`git+${REPOSITORIO}@`)) {
    throw new OtroPaquete(`la procedencia de ${version} es de otro repositorio («${uri}»)`);
  }
  const gitCommit = esObjeto(fuente) && esObjeto(fuente['digest']) ? fuente['digest']['gitCommit'] : undefined;
  if (typeof gitCommit !== 'string') throw new OtroPaquete(`la procedencia de ${version} no trae gitCommit`);
  return gitCommit;
}

/**
 * La declaración in-toto de una atestación de npm (el payload de su sobre DSSE), o null si no se puede leer.
 * @param {unknown} atestacion
 * @returns {Record<string, unknown> | null}
 */
function leerDeclaracion(atestacion) {
  const paquete = esObjeto(atestacion) && esObjeto(atestacion['bundle']) ? atestacion['bundle'] : {};
  const sobre = esObjeto(paquete['dsseEnvelope']) ? paquete['dsseEnvelope'] : {};
  if (typeof sobre['payload'] !== 'string') return null;
  try {
    const declaracion = JSON.parse(Buffer.from(sobre['payload'], 'base64').toString('utf8'));
    return esObjeto(declaracion) ? declaracion : null;
  } catch {
    return null;
  }
}

/**
 * El JSON de `url`, o null si el registro contesta 404. Reintenta ante errores de red, 429 y 5xx.
 * @param {string} url
 * @param {Opciones} opciones
 * @returns {Promise<unknown>}
 */
async function pedir(url, opciones) {
  const pedirA = opciones.fetch ?? fetch;
  const intentos = opciones.intentos ?? 4;
  const esperar = opciones.esperar ?? ((ms) => new Promise((listo) => setTimeout(listo, ms)));
  let ultimo = '';
  for (let intento = 1; intento <= intentos; intento++) {
    if (intento > 1) await esperar(2000 * 2 ** (intento - 2));
    let respuesta;
    try {
      // Sin caché: lo que importa es lo que el registro tiene ahora, no lo que tenía hace unos minutos.
      respuesta = await pedirA(url, {
        headers: { accept: 'application/json', 'cache-control': 'no-cache' },
        signal: AbortSignal.timeout(30_000),
      });
    } catch (error) {
      ultimo = error instanceof Error ? error.message : String(error);
      continue;
    }
    if (respuesta.status === 404) return null;
    if (respuesta.status === 429 || respuesta.status >= 500) {
      ultimo = `HTTP ${respuesta.status}`;
      continue;
    }
    if (!respuesta.ok) throw new ErrorDeRegistro(`${url} contestó HTTP ${respuesta.status}`);
    try {
      return await respuesta.json();
    } catch {
      throw new ErrorDeRegistro(`${url} no contestó JSON`);
    }
  }
  throw new ErrorDeRegistro(`${url} no contestó después de ${intentos} intentos (${ultimo})`);
}

/**
 * @param {unknown} valor
 * @returns {valor is Record<string, any>}
 */
function esObjeto(valor) {
  return typeof valor === 'object' && valor !== null && !Array.isArray(valor);
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const argumentos = process.argv.slice(2);
  if (argumentos.length !== 2) {
    console.error('Uso: node scripts/paquete-publicado.mjs <versión> <commit>');
    process.exit(2);
  }
  const [version, commit] = /** @type {[string, string]} */ (argumentos);
  try {
    const estado = await estadoDelPaquete({ version, commit, registro: process.env['ENROLAMIENTO_REGISTRO_NPM'] });
    console.error(
      estado === 'ausente'
        ? `${PAQUETE}@${version} no está en npm.`
        : `${PAQUETE}@${version} ya está en npm y salió de ${commit}.`,
    );
    process.stdout.write(`${estado}\n`);
  } catch (error) {
    console.error(`paquete-publicado: ${error instanceof Error ? error.message : error}`);
    process.exitCode = error instanceof OtroPaquete ? 1 : 2;
  }
}
