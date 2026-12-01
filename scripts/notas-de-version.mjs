// Notas de una versión: su sección del CHANGELOG, sin el título `## X.Y.Z - …`, hasta el próximo `## `.
// El job `github-release` de .github/workflows/release.yml las usa de cuerpo del borrador de GitHub Release.
//
// Uso: node scripts/notas-de-version.mjs 0.5.0 > notas.md
// Lee CHANGELOG.md de la carpeta actual. Si la versión no está, escribe el error en stderr y sale con 1.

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

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const argumentos = process.argv.slice(2);
  if (argumentos.length !== 1) {
    console.error('Uso: node scripts/notas-de-version.mjs <versión>');
    process.exit(2);
  }
  try {
    process.stdout.write(`${notasDeVersion(readFileSync('CHANGELOG.md', 'utf8'), argumentos[0])}\n`);
  } catch (error) {
    console.error(`notas-de-version: ${error instanceof Error ? error.message : error}`);
    process.exitCode = 1;
  }
}
