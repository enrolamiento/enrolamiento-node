// Las notas de una versión salen de su sección del CHANGELOG: scripts/notas-de-version.mjs las extrae para el
// borrador de GitHub Release que arma el job `github-release` de .github/workflows/release.yml.

import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, test } from 'vitest';
import { notasDeVersion } from '../scripts/notas-de-version.mjs';

const CHANGELOG = readFileSync('CHANGELOG.md', 'utf8');
const SCRIPT = resolve('scripts/notas-de-version.mjs');

const DE_PRUEBA = [
  '# Registro de cambios',
  '',
  '## 1.1.0 - Sin publicar',
  '',
  '### Agregado',
  '',
  '- Lo nuevo.',
  '',
  '## 1.0.10 - 2026-11-02',
  '',
  '- La décima.',
  '',
  '## 1.0.1 - 2026-11-01',
  '',
  '### Corregido',
  '',
  '- Lo último del archivo.',
  '',
  '',
].join('\n');

test('extrae la 0.4.1 del CHANGELOG real', () => {
  const notas = notasDeVersion(CHANGELOG, '0.4.1');
  expect(notas).toContain('Mi cuenta › API');
  expect(notas).not.toContain('## 0.4.0');
  expect(notas).not.toContain('## 0.4.1');
  expect(notas.startsWith('### Corregido')).toBe(true);
  expect(notas).toBe(notas.trim());
});

test('la última sección termina al final del archivo', () => {
  expect(notasDeVersion(DE_PRUEBA, '1.0.1')).toBe('### Corregido\n\n- Lo último del archivo.');
});

test('una versión sin publicar se extrae igual que una con fecha', () => {
  expect(notasDeVersion(DE_PRUEBA, '1.1.0')).toBe('### Agregado\n\n- Lo nuevo.');
});

test('una versión no se confunde con otra que la tiene de prefijo', () => {
  expect(notasDeVersion(DE_PRUEBA, '1.0.1')).not.toContain('La décima');
  expect(notasDeVersion(DE_PRUEBA, '1.0.10')).toBe('- La décima.');
});

test('versión ausente lanza', () => {
  expect(() => notasDeVersion(CHANGELOG, '9.9.9')).toThrow(new Error('El CHANGELOG no tiene la versión 9.9.9'));
  expect(() => notasDeVersion(DE_PRUEBA, '1.0')).toThrow('El CHANGELOG no tiene la versión 1.0');
});

test('por línea de comandos escribe las notas del CHANGELOG de la carpeta actual', () => {
  const carpeta = mkdtempSync(join(tmpdir(), 'notas-de-version-'));
  try {
    writeFileSync(join(carpeta, 'CHANGELOG.md'), DE_PRUEBA);
    const salida = execFileSync(process.execPath, [SCRIPT, '1.1.0'], { cwd: carpeta, encoding: 'utf8' });
    expect(salida).toBe('### Agregado\n\n- Lo nuevo.\n');
  } finally {
    rmSync(carpeta, { recursive: true, force: true });
  }
});

test('por línea de comandos, una versión ausente sale con 1 y el error en stderr', () => {
  const corrida = spawnSync(process.execPath, [SCRIPT, '9.9.9'], { encoding: 'utf8' });
  expect(corrida.status).toBe(1);
  expect(corrida.stdout).toBe('');
  expect(corrida.stderr).toContain('El CHANGELOG no tiene la versión 9.9.9');
});
