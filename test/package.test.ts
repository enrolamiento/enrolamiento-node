// El paquete tal como se publica: lo que trae el .tgz y que un proyecto lo puede importar con `import` y con
// `require()`. Corre con `npm run test:package`, no con `npm test`: compila, empaqueta e instala (unos segundos).

import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, test } from 'vitest';

const PAQUETE = JSON.parse(readFileSync('package.json', 'utf8'));
const SUELTOS = ['CHANGELOG.md', 'LICENSE', 'README.md', 'package.json'];
/** Lo único de `assets/` que se publica: el respaldo que sirve `webhooks enviar`. El script que lo arma
 * (`scripts/armar-respaldo-de-ejemplo.mjs`) no viaja: el código que escribe el .zip y los PDF queda en el repositorio.
 * Los respaldos por RUT de `assets/respaldos-de-ejemplo/` tampoco: quedan en el repositorio, para quien los quiera. */
const ASSETS = ['assets/respaldo-de-ejemplo.zip'];

let temporal = '';
let archivos: string[] = [];

/** Corre `npm` en `cwd` sin ruido en la consola de la prueba; devuelve stdout. */
function npm(argumentos: string[], cwd = process.cwd()): string {
  return execFileSync('npm', argumentos, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

/** El resultado de `npm pack --json`: un arreglo hasta npm 11, un objeto por nombre de paquete desde npm 12. */
function empaquetado(argumentos: string[], cwd?: string): { filename: string; files: { path: string }[] } {
  const salida = JSON.parse(npm(['pack', '--json', '--ignore-scripts', ...argumentos], cwd));
  return Array.isArray(salida) ? salida[0] : Object.values<any>(salida)[0];
}

beforeAll(() => {
  temporal = mkdtempSync(join(tmpdir(), 'enrolamiento-paquete-'));
  npm(['run', 'build']);
  archivos = empaquetado(['--dry-run'])
    .files.map((archivo) => archivo.path)
    .sort();
}, 120000);

afterAll(() => {
  if (temporal) rmSync(temporal, { recursive: true, force: true });
});

test('el paquete trae solo dist/**, el respaldo de ejemplo, README.md, CHANGELOG.md, LICENSE y package.json', () => {
  const fuera = archivos.filter((ruta) => !ruta.startsWith('dist/') && !SUELTOS.includes(ruta) && !ASSETS.includes(ruta));
  expect(fuera).toEqual([]);
  for (const ruta of [...SUELTOS, ...ASSETS, 'dist/index.js', 'dist/index.d.ts']) expect(archivos).toContain(ruta);
  for (const carpeta of ['src/', 'test/', 'contract/', 'scripts/']) {
    expect(archivos.filter((ruta) => ruta.startsWith(carpeta))).toEqual([]);
  }
});

test('cada archivo de dist sale de un .ts de src: nada viejo de un build anterior', () => {
  const fuentes = new Set(
    execFileSync('git', ['ls-files', 'src'], { encoding: 'utf8' })
      .split('\n')
      .filter((ruta) => ruta.endsWith('.ts')),
  );
  const huerfanos = archivos
    .filter((ruta) => ruta.startsWith('dist/'))
    .filter((ruta) => !fuentes.has(ruta.replace(/^dist\//, 'src/').replace(/(\.d)?\.js$|\.d\.ts$/, '.ts')));
  expect(huerfanos).toEqual([]);
});

test('los tipos publicados no exponen `pedir` ni `Operacion`', () => {
  for (const ruta of ['dist/index.d.ts', 'dist/client.d.ts']) {
    const texto = readFileSync(ruta, 'utf8');
    expect(texto, ruta).not.toMatch(/\bpedir\b/);
    expect(texto, ruta).not.toMatch(/\bOperacion\b/);
  }
});

test('publicar compila antes (prepack) y repository va en la forma explícita que compara la procedencia de npm', () => {
  expect(PAQUETE.scripts.prepack).toBe('npm run build');
  expect(PAQUETE.repository).toEqual({ type: 'git', url: 'git+https://github.com/enrolamiento/enrolamiento-node.git' });
});

test('la integración continua prueba el piso documentado de Node, 22.12.0', () => {
  expect(PAQUETE.engines.node).toBe('>=22.12');
  const matriz = /node: \[([^\]]*)\]/.exec(readFileSync('.github/workflows/ci.yml', 'utf8'))?.[1] ?? '';
  expect(matriz.split(',').map((version) => version.trim().replace(/^['"]|['"]$/g, ''))).toContain('22.12.0');
});

test('el binario `enrolamiento` apunta al CLI compilado, que no es parte de la librería', () => {
  // Sin `./` adelante: con él, npm avisa al publicar que el `bin` «was invalid and removed» y lo saca de lo que
  // el registro anota del paquete, y `npx enrolamiento` deja de encontrar el comando.
  expect(PAQUETE.bin).toEqual({ enrolamiento: 'dist/cli.js' });
  expect(archivos).toContain('dist/cli.js');
  expect(readFileSync('dist/cli.js', 'utf8').startsWith('#!/usr/bin/env node\n')).toBe(true);
  // Solo el punto de entrada: quien importa la librería no carga el CLI, y un bundler lo puede descartar.
  expect(Object.keys(PAQUETE.exports)).toEqual(['.']);
  expect(PAQUETE.sideEffects).toEqual(['./dist/cli.js']);
  for (const ruta of archivos.filter((r) => r.startsWith('dist/') && r.endsWith('.js') && !r.startsWith('dist/cli'))) {
    expect(readFileSync(ruta, 'utf8'), ruta).not.toMatch(/from '\.\.?\/cli(?:\.js|\/)/);
  }
});

test('npm no corrige nada del package.json al publicar', () => {
  // `--dry-run` arma la publicación sin enviarla. Lo que npm corrija ahí es lo que el registro anotaría distinto.
  const corrida = spawnSync('npm', ['publish', '--dry-run', '--ignore-scripts'], { encoding: 'utf8' });
  expect(corrida.stderr).not.toMatch(/auto-corrected|errors corrected|was invalid/);
  // Entre una versión publicada y la siguiente, el dry-run consulta el registro y termina con ese error. Las
  // correcciones de npm se revisan antes, así que la prueba sigue valiendo; cualquier otro error falla.
  const yaPublicada = /You cannot publish over the previously published versions/.test(corrida.stderr);
  expect(corrida.status === 0 || yaPublicada, corrida.stderr.split('\n').filter((l) => /npm error/.test(l)).join('\n')).toBe(true);
}, 60000);

test('sin dependencias de runtime', () => {
  expect(Object.keys(PAQUETE.dependencies ?? {})).toEqual([]);
  expect(Object.keys(PAQUETE.peerDependencies ?? {})).toEqual([]);
  expect(Object.keys(PAQUETE.optionalDependencies ?? {})).toEqual([]);
});

test('un proyecto que instala el .tgz lo carga con import y con require()', () => {
  const { filename } = empaquetado(['--pack-destination', temporal]);
  const proyecto = join(temporal, 'proyecto');
  mkdirSync(proyecto);
  writeFileSync(join(proyecto, 'package.json'), JSON.stringify({ name: 'prueba', private: true, type: 'module' }));
  npm(['install', join(temporal, filename), '--offline', '--ignore-scripts', '--no-audit', '--no-fund'], proyecto);

  // Lo mismo por los dos caminos: la clase por omisión, los errores y `webhooks`.
  const comprobar = (modulo: string) => `
    const Enrolamiento = ${modulo}.default;
    const cliente = new Enrolamiento({ usuario: 'u', apikey: 'k', ambiente: ${modulo}.Ambiente.Homologacion });
    const errores = ['ErrorDeApi', 'ErrorDeAutenticacion', 'ErrorDeConexion', 'ErrorDeConfiguracion', 'ErrorDeFirma',
      'ErrorDeFramework', 'ErrorDeLimite', 'ErrorDeNegocio', 'ErrorDeTiempoAgotado'];
    const bien = typeof cliente.caf.descargar === 'function'
      && ${modulo}.Enrolamiento === Enrolamiento
      && !('pedir' in cliente)
      && typeof cliente.certificaciones.v1.consultar === 'function'
      && errores.every((nombre) => ${modulo}[nombre].prototype instanceof ${modulo}.EnrolamientoError)
      && typeof ${modulo}.webhooks.verificar === 'function'
      && typeof ${modulo}.VERSION_DEL_CONTRATO === 'string';
    console.log(bien ? 'ok' : 'mal');`;
  writeFileSync(join(proyecto, 'esm.mjs'), `import * as m from 'enrolamiento';\n${comprobar('m')}`);
  writeFileSync(join(proyecto, 'cjs.cjs'), `const m = require('enrolamiento');\n${comprobar('m')}`);
  writeFileSync(
    join(proyecto, 'con-nombre.cjs'),
    "const { Enrolamiento } = require('enrolamiento');\nconsole.log(typeof Enrolamiento === 'function' ? 'ok' : 'mal');",
  );
  writeFileSync(
    join(proyecto, 'por-omision.mjs'),
    "import Enrolamiento from 'enrolamiento';\nconsole.log(typeof Enrolamiento === 'function' ? 'ok' : 'mal');",
  );

  // El binario instalado corre: la versión, y un comando que no existe sale con 2.
  const binario = join(proyecto, 'node_modules', '.bin', 'enrolamiento');
  const version = spawnSync(binario, ['--version'], { cwd: proyecto, encoding: 'utf8' });
  expect({ status: version.status, salida: version.stdout.trim() }).toEqual({
    status: 0,
    salida: expect.stringMatching(new RegExp(`^${PAQUETE.version.replaceAll('.', '\\.')} \\(contrato `)),
  });
  expect(spawnSync(binario, ['no-existe'], { cwd: proyecto, encoding: 'utf8' }).status).toBe(2);
  const casos = spawnSync(binario, ['webhooks', 'probar', '--listar', '--json'], { cwd: proyecto, encoding: 'utf8' });
  expect(JSON.parse(casos.stdout).length).toBeGreaterThan(10);

  // `webhooks enviar` busca el respaldo en `../../assets/` desde dist/cli/: en el paquete instalado tiene que estar
  // ahí, con los mismos bytes que el del repositorio.
  const instalado = join(proyecto, 'node_modules', 'enrolamiento');
  expect(readFileSync(join(instalado, 'dist', 'cli', 'webhooks-enviar.js'), 'utf8')).toContain("'../../assets/respaldo-de-ejemplo.zip'");
  expect(readFileSync(join(instalado, 'assets', 'respaldo-de-ejemplo.zip')).equals(readFileSync('assets/respaldo-de-ejemplo.zip'))).toBe(true);

  for (const archivo of ['esm.mjs', 'por-omision.mjs', 'cjs.cjs', 'con-nombre.cjs']) {
    const corrida = spawnSync(process.execPath, [archivo], { cwd: proyecto, encoding: 'utf8' });
    expect({ archivo, status: corrida.status, salida: corrida.stdout.trim() }).toEqual({ archivo, status: 0, salida: 'ok' });
  }
}, 120000);
