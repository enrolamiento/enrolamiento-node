// Notas de una versión: su sección del CHANGELOG, sin el título `## X.Y.Z - …`, hasta el próximo `## `.
// El job `checks` de .github/workflows/release.yml las saca para el cuerpo del borrador de GitHub Release.
//
// Uso: node scripts/notas-de-version.mjs 0.5.0 > notas.md
//      node scripts/notas-de-version.mjs --verificar 0.5.0
// Lee CHANGELOG.md de la carpeta actual. Si la versión no está, escribe el error en stderr y sale con 1.
// Con --verificar no escribe las notas: sale con 1 si el título de la versión no trae su fecha
// (`## 0.5.0 - 2026-11-30`), por ejemplo si todavía dice «Sin publicar». El job `checks` de release.yml lo corre
// antes de probar nada, y verify.yml en cada CI.

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

/**
 * La sección `## <version> …` del CHANGELOG, sin su título y sin líneas en blanco al principio ni al final.
 * El texto después de la versión (la fecha o «Sin publicar») no importa.
 * @param {string} changelog
 * @param {string} version
 * @returns {string}
 */
export function notasDeVersion(changelog, version) {
  const lineas = changelog.split(/\r?\n/);
  const titulo = `## ${version}`;
  const inicio = lineas.findIndex((linea) => linea === titulo || linea.startsWith(`${titulo} `));
  if (inicio === -1) throw new Error(`El CHANGELOG no tiene la versión ${version}`);
  let fin = lineas.findIndex((linea, i) => i > inicio && linea.startsWith('## '));
  if (fin === -1) fin = lineas.length;
  const seccion = lineas.slice(inicio + 1, fin);
  while (seccion.length > 0 && seccion[0].trim() === '') seccion.shift();
  while (seccion.length > 0 && seccion[seccion.length - 1].trim() === '') seccion.pop();
  return seccion.join('\n');
}

/**
 * Lanza si el título de la versión en el CHANGELOG no es `## <version> - AAAA-MM-DD`: una versión que todavía
 * dice «Sin publicar», o sin fecha, no se publica.
 * @param {string} changelog
 * @param {string} version
 */
export function verificarPublicable(changelog, version) {
  const titulo = `## ${version}`;
  const linea = changelog.split(/\r?\n/).find((l) => l === titulo || l.startsWith(`${titulo} `));
  if (linea === undefined) throw new Error(`El CHANGELOG no tiene la versión ${version}`);
  if (!/^## \S+ - \d{4}-\d{2}-\d{2}$/.test(linea.trimEnd())) {
    throw new Error(`El título de la versión ${version} en el CHANGELOG no trae la fecha: «${linea.trim()}»`);
  }
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const argumentos = process.argv.slice(2);
  const verificar = argumentos[0] === '--verificar';
  if (verificar) argumentos.shift();
  if (argumentos.length !== 1) {
    console.error('Uso: node scripts/notas-de-version.mjs [--verificar] <versión>');
    process.exit(2);
  }
  try {
    const changelog = readFileSync('CHANGELOG.md', 'utf8');
    if (verificar) verificarPublicable(changelog, argumentos[0]);
    else process.stdout.write(`${notasDeVersion(changelog, argumentos[0])}\n`);
  } catch (error) {
    console.error(`notas-de-version: ${error instanceof Error ? error.message : error}`);
    process.exitCode = 1;
  }
}
