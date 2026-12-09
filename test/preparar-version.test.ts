// `npm run preparar -- X.Y.Z` (scripts/preparar-version.mjs) hace el paso 1 de RELEASING.md: sube la versión en
// cada archivo que la lleva y fecha la sección `## Sin publicar` del CHANGELOG, dejando otra vacía arriba. Corre
// sobre una copia de los archivos reales en una carpeta temporal.

import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { notasDeVersion, verificarPublicable } from '../scripts/notas-de-version.mjs';
import { compararVersiones, fecharChangelog, prepararVersion } from '../scripts/preparar-version.mjs';

const SCRIPT = resolve('scripts/preparar-version.mjs');
const ARCHIVOS = ['package.json', 'package-lock.json', 'src/version.ts', 'CHANGELOG.md'];
const ACTUAL = (JSON.parse(readFileSync('package.json', 'utf8')) as { version: string }).version;
const [MAYOR, MENOR, PARCHE] = ACTUAL.split('.').map(Number) as [number, number, number];
const SIGUIENTE = `${MAYOR}.${MENOR + 1}.0`;

const CABECERA = ['# Registro de cambios', '', 'Todos los cambios relevantes.', ''];
const PENDIENTE = ['### Agregado', '', '- Lo nuevo.'];
/** Un CHANGELOG como el real: la sección `## Sin publicar` arriba, con `lineas` adentro, y la versión actual. */
function changelog(lineas: string[] = PENDIENTE): string {
  return [...CABECERA, '## Sin publicar', '', ...lineas, ...(lineas.length > 0 ? [''] : []), `## ${ACTUAL} - 2026-12-01`, '', '- Lo anterior.', ''].join('\n');
}

let carpeta: string;

beforeEach(() => {
  carpeta = mkdtempSync(join(tmpdir(), 'preparar-version-'));
  mkdirSync(join(carpeta, 'src'));
  for (const archivo of ARCHIVOS) writeFileSync(join(carpeta, archivo), readFileSync(archivo, 'utf8'));
  writeFileSync(join(carpeta, 'CHANGELOG.md'), changelog());
});

afterEach(() => rmSync(carpeta, { recursive: true, force: true }));

function leer(): Record<string, string> {
  return Object.fromEntries(ARCHIVOS.map((archivo) => [archivo, readFileSync(join(carpeta, archivo), 'utf8')]));
}

/** Las líneas que cambiaron, por archivo, como `-antes` y `+después` (los archivos no cambian de largo salvo el CHANGELOG). */
function cambios(antes: Record<string, string>, despues: Record<string, string>): Record<string, string[]> {
  const resultado: Record<string, string[]> = {};
  for (const archivo of ARCHIVOS.filter((a) => a !== 'CHANGELOG.md')) {
    const [a, d] = [antes[archivo]!.split('\n'), despues[archivo]!.split('\n')];
    expect(d.length, archivo).toBe(a.length);
    resultado[archivo] = a.flatMap((linea, i) => (linea === d[i] ? [] : [`-${linea}`, `+${d[i]}`]));
  }
  return resultado;
}

test('el caso feliz sube la versión en cada archivo y fecha la sección, con otra vacía arriba', () => {
  const antes = leer();
  expect(prepararVersion({ carpeta, version: SIGUIENTE, fecha: '2026-12-24' })).toEqual(ARCHIVOS);
  const despues = leer();

  expect(cambios(antes, despues)).toEqual({
    'package.json': [`-  "version": "${ACTUAL}",`, `+  "version": "${SIGUIENTE}",`],
    'package-lock.json': [
      `-  "version": "${ACTUAL}",`,
      `+  "version": "${SIGUIENTE}",`,
      `-      "version": "${ACTUAL}",`,
      `+      "version": "${SIGUIENTE}",`,
    ],
    'src/version.ts': [`-export const VERSION: string = '${ACTUAL}';`, `+export const VERSION: string = '${SIGUIENTE}';`],
  });
  const lock = JSON.parse(despues['package-lock.json']!) as { version: string; packages: Record<string, { version: string }> };
  expect([lock.version, lock.packages['']!.version]).toEqual([SIGUIENTE, SIGUIENTE]);

  expect(despues['CHANGELOG.md']).toBe(
    [...CABECERA, '## Sin publicar', '', `## ${SIGUIENTE} - 2026-12-24`, '', ...PENDIENTE, '', `## ${ACTUAL} - 2026-12-01`, '', '- Lo anterior.', ''].join('\n'),
  );
  // Lo que después leen el flujo Release y su borrador de GitHub Release.
  expect(() => verificarPublicable(despues['CHANGELOG.md']!, SIGUIENTE)).not.toThrow();
  expect(notasDeVersion(despues['CHANGELOG.md']!, SIGUIENTE)).toBe(PENDIENTE.join('\n'));
});

test('acepta un parche y un mayor, y compara número por número, no como texto', () => {
  expect(prepararVersion({ carpeta, version: `${MAYOR}.${MENOR}.${PARCHE + 10}`, fecha: '2026-12-24' })).toHaveLength(4);
  expect(compararVersiones('0.10.0', '0.9.9')).toBeGreaterThan(0);
  expect(compararVersiones('1.0.0', '0.99.99')).toBeGreaterThan(0);
  expect(compararVersiones('0.8.1', '0.8.1')).toBe(0);
  expect(compararVersiones('0.8.0', '0.8.1')).toBeLessThan(0);
});

test.each([
  ['v1.0.0', '«v1.0.0» no es una versión X.Y.Z'],
  ['1.0', '«1.0» no es una versión X.Y.Z'],
  ['1.0.0-beta.1', '«1.0.0-beta.1» no es una versión X.Y.Z'],
  ['1.0.0+build', '«1.0.0+build» no es una versión X.Y.Z'],
  ['01.0.0', '«01.0.0» no es una versión X.Y.Z'],
  [' 1.0.0', '« 1.0.0» no es una versión X.Y.Z'],
  [ACTUAL, `La versión ${ACTUAL} no es mayor que la actual, ${ACTUAL}`],
  ['0.0.0', `La versión 0.0.0 no es mayor que la actual, ${ACTUAL}`],
])('rechaza la versión «%s» sin tocar nada', (version, mensaje) => {
  const antes = leer();
  expect(() => prepararVersion({ carpeta, version, fecha: '2026-12-24' })).toThrow(mensaje);
  expect(leer()).toEqual(antes);
});

test.each([
  ['sin la sección «Sin publicar»', [...CABECERA, `## ${ACTUAL} - 2026-12-01`, '', '- Lo anterior.', ''].join('\n'), 'no tiene la sección «## Sin publicar»'],
  ['con la sección vacía', changelog([]), 'está vacía: no hay nada que publicar'],
  ['con la sección en blanco hasta el final del archivo', [...CABECERA, '## Sin publicar', '', '  ', ''].join('\n'), 'está vacía'],
  ['con dos secciones «Sin publicar»', changelog().replace('## Sin publicar', '## Sin publicar\n\n- Algo.\n\n## Sin publicar'), 'tiene 2 secciones'],
  ['con la versión ya en el CHANGELOG', changelog().replace('## Sin publicar', `## ${SIGUIENTE} - 2026-12-20\n\n- Otra.\n\n## Sin publicar`), `ya tiene la versión ${SIGUIENTE}`],
  ['con la versión ya en el CHANGELOG, sin fecha', changelog().replace('## Sin publicar', `## ${SIGUIENTE}\n\n## Sin publicar`), `ya tiene la versión ${SIGUIENTE}`],
])('falla %s sin tocar nada', (_caso, texto, mensaje) => {
  writeFileSync(join(carpeta, 'CHANGELOG.md'), texto);
  const antes = leer();
  expect(() => prepararVersion({ carpeta, version: SIGUIENTE, fecha: '2026-12-24' })).toThrow(mensaje);
  expect(leer()).toEqual(antes);
});

test.each(['2026-02-30', '2026-12-9', '24-12-2026', 'hoy'])('rechaza la fecha «%s» sin tocar nada', (fecha) => {
  const antes = leer();
  expect(() => prepararVersion({ carpeta, version: SIGUIENTE, fecha })).toThrow(`«${fecha}» no es una fecha AAAA-MM-DD`);
  expect(leer()).toEqual(antes);
});

test('falla sin tocar nada si los archivos no dicen la misma versión', () => {
  writeFileSync(join(carpeta, 'src/version.ts'), `export const VERSION: string = '0.0.1';\n`);
  const antes = leer();
  expect(() => prepararVersion({ carpeta, version: SIGUIENTE, fecha: '2026-12-24' })).toThrow(
    `Los archivos no dicen la misma versión (package.json: ${ACTUAL}, package-lock.json: ${ACTUAL}, package-lock.json (packages.""): ${ACTUAL}, src/version.ts: 0.0.1)`,
  );
  expect(leer()).toEqual(antes);
});

test('un CHANGELOG con saltos CRLF conserva sus saltos', () => {
  const crlf = changelog().replaceAll('\n', '\r\n');
  expect(fecharChangelog(crlf, SIGUIENTE, '2026-12-24')).toBe(
    [...CABECERA, '## Sin publicar', '', `## ${SIGUIENTE} - 2026-12-24`, '', ...PENDIENTE, '', `## ${ACTUAL} - 2026-12-01`, '', '- Lo anterior.', ''].join('\r\n'),
  );
});

test('una sección «Sin publicar» vacía arriba no cambia las notas ni la verificación de una versión fechada', () => {
  const texto = changelog([]);
  expect(notasDeVersion(texto, ACTUAL)).toBe('- Lo anterior.');
  expect(() => verificarPublicable(texto, ACTUAL)).not.toThrow();
  // Y en el CHANGELOG real, que entre versiones trae la sección vacía o con lo pendiente.
  const real = readFileSync('CHANGELOG.md', 'utf8');
  expect(() => verificarPublicable(real, ACTUAL)).not.toThrow();
  expect(notasDeVersion(real, ACTUAL)).not.toContain('Sin publicar');
});

test('por línea de comandos prepara la versión con --fecha y dice qué cambió', () => {
  const corrida = spawnSync(process.execPath, [SCRIPT, SIGUIENTE, '--fecha', '2026-12-24'], { cwd: carpeta, encoding: 'utf8' });
  expect({ status: corrida.status, stderr: corrida.stderr }).toEqual({ status: 0, stderr: '' });
  expect(corrida.stdout).toContain(`Versión ${SIGUIENTE} preparada con fecha 2026-12-24`);
  expect(leer()['CHANGELOG.md']).toContain(`## Sin publicar\n\n## ${SIGUIENTE} - 2026-12-24\n`);
});

test('por línea de comandos, sin --fecha, fecha con el día de hoy en UTC', () => {
  const antes = new Date().toISOString().slice(0, 10);
  const corrida = spawnSync(process.execPath, [SCRIPT, SIGUIENTE], { cwd: carpeta, encoding: 'utf8' });
  const despues = new Date().toISOString().slice(0, 10);
  expect(corrida.status).toBe(0);
  const fechado = /^## (\S+) - (\d{4}-\d{2}-\d{2})$/m.exec(leer()['CHANGELOG.md']!);
  expect(fechado?.[1]).toBe(SIGUIENTE);
  expect([antes, despues]).toContain(fechado?.[2]);
});

test('por línea de comandos, un error sale con 1, lo dice en stderr y no toca nada', () => {
  const antes = leer();
  const corrida = spawnSync(process.execPath, [SCRIPT, `v${SIGUIENTE}`], { cwd: carpeta, encoding: 'utf8' });
  expect(corrida.status).toBe(1);
  expect(corrida.stdout).toBe('');
  expect(corrida.stderr).toContain(`preparar: «v${SIGUIENTE}» no es una versión X.Y.Z`);
  expect(leer()).toEqual(antes);
});

test.each([[[]], [['1.0.0', '2.0.0']], [[SIGUIENTE, '--fecha']]])('por línea de comandos, %j sale con 2 y el uso', (argumentos) => {
  const antes = leer();
  const corrida = spawnSync(process.execPath, [SCRIPT, ...argumentos], { cwd: carpeta, encoding: 'utf8' });
  expect(corrida.status).toBe(2);
  expect(corrida.stderr).toContain('Uso: npm run preparar -- <X.Y.Z> [--fecha AAAA-MM-DD]');
  expect(leer()).toEqual(antes);
});

test('package.json tiene el script preparar', () => {
  const paquete = JSON.parse(readFileSync('package.json', 'utf8')) as { scripts: Record<string, string> };
  expect(paquete.scripts['preparar']).toBe('node scripts/preparar-version.mjs');
});
