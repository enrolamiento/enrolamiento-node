// scripts/publicar-borradores.mjs: qué borradores de GitHub Release publica el flujo `Publish drafts`
// (.github/workflows/publicar-borradores.yml). Sin red: las releases, el registro de npm y las etiquetas llegan en
// archivos. Las versiones son 7.x, que este paquete no tiene.

import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';

const SCRIPT = resolve('scripts/publicar-borradores.mjs');
const SHA = 'be1e599d8649c93bbc3f014d26542e9cd6851338';

let carpeta: string;

beforeEach(() => {
  carpeta = mkdtempSync(join(tmpdir(), 'publicar-borradores-'));
});

afterEach(() => {
  rmSync(carpeta, { recursive: true, force: true });
});

function release(etiqueta: string, borrador = true): object {
  return { tagName: etiqueta, name: etiqueta, isDraft: borrador };
}

/** El documento del paquete en el registro, con estas versiones publicadas. */
function npm(...versiones: string[]): string {
  return JSON.stringify({
    name: 'enrolamiento',
    'dist-tags': { latest: versiones[0] ?? '7.0.0' },
    versions: Object.fromEntries(versiones.map((v) => [v, { name: 'enrolamiento', version: v }])),
    time: Object.fromEntries(versiones.map((v) => [v, '2026-12-01T00:00:00.000Z'])),
  });
}

function lsRemote(...etiquetas: string[]): string {
  return etiquetas.map((e) => `${SHA}\trefs/tags/${e}\n`).join('');
}

/** Corre el script con los tres archivos; cada uno es el texto que se escribe. */
function correr(releases: string, registro: string, etiquetas: string) {
  const archivos = ([['releases.json', releases], ['npm.json', registro], ['etiquetas.txt', etiquetas]] as const).map(
    ([nombre, texto]) => {
      const archivo = join(carpeta, nombre);
      writeFileSync(archivo, texto);
      return archivo;
    },
  );
  return proceso(archivos);
}

function proceso(argumentos: string[]) {
  const corrida = spawnSync(process.execPath, [SCRIPT, ...argumentos], { encoding: 'utf8' });
  return { salida: corrida.stdout, error: corrida.stderr, codigo: corrida.status };
}

test('sin borradores no publica nada, ni lee el registro', () => {
  const { salida, error, codigo } = correr(
    JSON.stringify([release('v7.2.0', false), release('v7.1.2', false)]),
    'esto no es JSON y no se lee',
    '',
  );
  expect(codigo, error).toBe(0);
  expect(salida).toBe('');
  expect(error).toContain('No hay borradores.');
});

test('una lista vacía tampoco publica nada', () => {
  const { salida, codigo } = correr('[]', 'no se lee', '');
  expect(codigo).toBe(0);
  expect(salida).toBe('');
});

test('publica el borrador que npm ya publicó y cuya etiqueta existe', () => {
  const { salida, error, codigo } = correr(
    JSON.stringify([release('v7.3.0'), release('v7.2.0', false)]),
    npm('7.3.0', '7.2.0'),
    lsRemote('v7.3.0', 'v7.2.0'),
  );
  expect(codigo, error).toBe(0);
  expect(salida).toBe('v7.3.0\n');
  expect(error).toContain('v7.3.0: npm ya la publicó y la etiqueta existe; se publica.');
});

test('deja el borrador de una versión que npm todavía no publicó (en espera o rechazada)', () => {
  const { salida, error, codigo } = correr(JSON.stringify([release('v7.3.0')]), npm('7.2.0'), lsRemote('v7.3.0'));
  expect(codigo, error).toBe(0);
  expect(salida).toBe('');
  expect(error).toContain('v7.3.0: queda como borrador, npm todavía no la publicó.');
});

test('deja el borrador sin etiqueta', () => {
  const { salida, error, codigo } = correr(JSON.stringify([release('v7.3.0')]), npm('7.3.0'), lsRemote('v7.2.0'));
  expect(codigo, error).toBe(0);
  expect(salida).toBe('');
  expect(error).toContain('la etiqueta no existe en el repositorio');
});

test('deja el borrador cuya etiqueta no es una versión', () => {
  for (const etiqueta of ['7.3.0', 'v7.3', 'v7.3.0-rc.1', 'v0.0.0-prueba.17', 'v07.3.0', 'notas', 'v7.3.0 ']) {
    const { salida, error, codigo } = correr(JSON.stringify([release(etiqueta)]), npm(etiqueta.replace(/^v/, '')), lsRemote(etiqueta));
    expect(codigo, etiqueta).toBe(0);
    expect(salida, etiqueta).toBe('');
    expect(error, etiqueta).toContain('su etiqueta no es vX.Y.Z');
  }
});

test('deja el borrador con otro título', () => {
  const { salida, error, codigo } = correr(
    JSON.stringify([{ tagName: 'v7.3.0', name: 'Versión 7.3.0', isDraft: true }]),
    npm('7.3.0'),
    lsRemote('v7.3.0'),
  );
  expect(codigo, error).toBe(0);
  expect(salida).toBe('');
  expect(error).toContain('su título no es v7.3.0');
});

test('la versión de npm se compara sin la v', () => {
  const { salida, codigo } = correr(JSON.stringify([release('v7.3.0')]), npm('v7.3.0'), lsRemote('v7.3.0'));
  expect(codigo).toBe(0);
  expect(salida).toBe('');
});

test('una versión solo en `time` (despublicada) no cuenta como publicada', () => {
  const registro = JSON.stringify({ name: 'enrolamiento', versions: {}, time: { '7.3.0': '2026-12-01T00:00:00.000Z' } });
  const { salida, error, codigo } = correr(JSON.stringify([release('v7.3.0')]), registro, lsRemote('v7.3.0'));
  expect(codigo, error).toBe(0);
  expect(salida).toBe('');
});

test('varios borradores, en el orden de la lista', () => {
  const { salida, error, codigo } = correr(
    JSON.stringify([release('v7.4.0'), release('v7.3.1'), release('v7.3.0')]),
    npm('7.3.1', '7.3.0'),
    lsRemote('v7.4.0', 'v7.3.1', 'v7.3.0'),
  );
  expect(codigo, error).toBe(0);
  expect(salida).toBe('v7.3.1\nv7.3.0\n');
  expect(error).toContain('v7.4.0: queda como borrador');
});

test('las etiquetas son las de git ls-remote', () => {
  const etiquetas = `${SHA}\trefs/tags/v7.3.0x\n${SHA}\trefs/tags/v7.3.0^{}\n${SHA}\trefs/heads/v7.3.0\nv7.3.0\n`;
  let corrida = correr(JSON.stringify([release('v7.3.0')]), npm('7.3.0'), etiquetas);
  expect(corrida.codigo, corrida.error).toBe(0);
  expect(corrida.salida).toBe('');
  expect(corrida.error).toContain('la etiqueta no existe');

  corrida = correr(
    JSON.stringify([release('v7.3.0')]),
    npm('7.3.0'),
    `${etiquetas.replaceAll('\n', '\r\n')}${SHA}\trefs/tags/v7.3.0\r\n`,
  );
  expect(corrida.codigo).toBe(0);
  expect(corrida.salida).toBe('v7.3.0\n');
});

test('un registro sin el paquete sale con 2', () => {
  for (const registro of ['no es JSON', '{}', '{"name":"otro","versions":{}}', '{"name":"enrolamiento","versions":[]}', '[]']) {
    const { salida, error, codigo } = correr(JSON.stringify([release('v7.3.0')]), registro, lsRemote('v7.3.0'));
    expect(codigo, registro).toBe(2);
    expect(salida).toBe('');
    expect(error).toContain('no trae el paquete enrolamiento');
  }
});

test('una lista de releases mal formada sale con 2', () => {
  for (const releases of ['no es JSON', '{"tagName":"v7.3.0"}', '[{"tagName":"v7.3.0","name":"v7.3.0"}]', '[1]', '[null]']) {
    const { salida, codigo } = correr(releases, npm('7.3.0'), '');
    expect(codigo, releases).toBe(2);
    expect(salida).toBe('');
  }
});

test('argumentos o archivos que faltan salen con 2', () => {
  let corrida = proceso(['solo-uno.json']);
  expect(corrida.codigo).toBe(2);
  expect(corrida.error).toContain('Uso:');

  const falta = join(carpeta, 'no-existe');
  corrida = proceso([falta, falta, falta]);
  expect(corrida.codigo).toBe(2);
  expect(corrida.error).toContain('no se pudo leer');
});
