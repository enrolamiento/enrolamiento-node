// Lo que el README y docs/*.md afirman, contra el código: cada bloque `ts` o `js` compila con los tipos del
// paquete, cada método que nombran existe y la versión del contrato es la generada. Corre con
// `npm run test:package`, no con `npm test`: compila con tsc (unos segundos).

import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { afterAll, expect, test } from 'vitest';
import Enrolamiento from '../src/index.js';
import { VERSION_DEL_CONTRATO } from '../src/generated/operations.js';

const README = readFileSync('README.md', 'utf8');
const CHANGELOG = readFileSync('CHANGELOG.md', 'utf8');
/** El README y cada `docs/*.md`: lo que lee quien integra. */
const DOCUMENTOS: Record<string, string> = Object.fromEntries([
  ['README.md', README],
  ...(existsSync('docs') ? readdirSync('docs') : [])
    .filter((nombre) => nombre.endsWith('.md'))
    .sort()
    .map((nombre) => [`docs/${nombre}`, readFileSync(`docs/${nombre}`, 'utf8')]),
]);
/** Las páginas de referencia que el README enlaza. */
const PAGINAS = ['docs/avanzado.md', 'docs/cli.md', 'docs/errores-y-reintentos.md', 'docs/webhooks.md'];
/** Lo que lee quien mantiene el SDK. */
const DEL_MANTENEDOR = ['CONTRIBUTING.md', 'RELEASING.md'];
/** Un bloque que va a propósito incompleto se marca con este comentario en la línea anterior. */
const SIN_COMPILAR = '<!-- no-check -->';

interface Bloque {
  archivo: string;
  lenguaje: 'ts' | 'js';
  linea: number;
  codigo: string;
}

/** Los bloques ```ts y ```js de un archivo, salvo los marcados con `<!-- no-check -->`. */
function bloques(archivo: string, texto: string): Bloque[] {
  const lineas = texto.split('\n');
  const encontrados: Bloque[] = [];
  for (let i = 0; i < lineas.length; i++) {
    const apertura = /^```(ts|js)\s*$/.exec(lineas[i]!);
    if (!apertura) continue;
    const fin = lineas.indexOf('```', i + 1);
    if (fin === -1) throw new Error(`${archivo}:${i + 1}: bloque sin cerrar`);
    if (lineas[i - 1]?.trim() !== SIN_COMPILAR) {
      encontrados.push({ archivo, lenguaje: apertura[1] as 'ts' | 'js', linea: i + 1, codigo: lineas.slice(i + 1, fin).join('\n') });
    }
    i = fin;
  }
  return encontrados;
}

const temporal = mkdtempSync(join(tmpdir(), 'enrolamiento-readme-'));
afterAll(() => rmSync(temporal, { recursive: true, force: true }));

/** Compila los bloques con los tipos del paquete y devuelve los errores de tsc como `archivo:línea:columna`. */
function compilar(lista: Bloque[]): string {
  const carpeta = mkdtempSync(join(temporal, 'bloques-'));
  // Cada bloque es un módulo aparte; un `js` con `require(` es CommonJS. El nombre lleva el bloque y su línea.
  const nombres = lista.map(({ lenguaje, linea, codigo }, indice) => {
    const extension = lenguaje === 'ts' ? 'ts' : codigo.includes('require(') ? 'cjs' : 'js';
    const nombre = `bloque-${indice}-linea-${linea}.${extension}`;
    writeFileSync(join(carpeta, nombre), codigo);
    return nombre;
  });
  writeFileSync(join(carpeta, 'package.json'), JSON.stringify({ type: 'module' }));
  writeFileSync(
    join(carpeta, 'tsconfig.json'),
    JSON.stringify({
      compilerOptions: {
        target: 'ES2022',
        module: 'NodeNext',
        moduleResolution: 'NodeNext',
        moduleDetection: 'force',
        strict: true,
        noEmit: true,
        allowJs: true,
        checkJs: true,
        skipLibCheck: true,
        types: ['node'],
        typeRoots: [resolve('node_modules/@types')],
        paths: { enrolamiento: [resolve('src/index.ts')] },
      },
      files: nombres,
    }),
  );

  const tsc = resolve('node_modules/typescript/bin/tsc');
  let salida = '';
  try {
    execFileSync(process.execPath, [tsc, '-p', carpeta, '--pretty', 'false'], { encoding: 'utf8', stdio: 'pipe' });
  } catch (error: any) {
    salida = `${error.stdout ?? ''}${error.stderr ?? ''}`;
  }
  // `bloque-I-linea-N.ts(3,5)` apunta a la línea N + 3 del archivo del bloque I.
  return salida.replace(
    /\S*bloque-(\d+)-linea-(\d+)\.\w+\((\d+),(\d+)\)/g,
    (_, i, n, l, c) => `${lista[+i]!.archivo}:${+n + +l}:${c}`,
  );
}

test('el README tiene 250 líneas o menos', () => {
  expect(README.trimEnd().split('\n').length).toBeLessThanOrEqual(250);
});

test('existen las páginas de referencia en docs/ y las del mantenedor', () => {
  expect(Object.keys(DOCUMENTOS)).toEqual(expect.arrayContaining(PAGINAS));
  for (const archivo of DEL_MANTENEDOR) expect(existsSync(archivo), archivo).toBe(true);
});

test('el README tiene bloques de código y cada uno compila contra los tipos del paquete', () => {
  const lista = bloques('README.md', README);
  expect(lista.length).toBeGreaterThan(3);
  expect(compilar(lista)).toBe('');
}, 120000);

test('cada bloque ts/js de docs/*.md compila contra los tipos del paquete', () => {
  const lista = Object.entries(DOCUMENTOS)
    .filter(([archivo]) => archivo.startsWith('docs/'))
    .flatMap(([archivo, texto]) => bloques(archivo, texto));
  expect(lista.length).toBeGreaterThan(5);
  expect(compilar(lista)).toBe('');
}, 120000);

test('el primer bloque del README llama a stats, no a consultar', () => {
  const codigo = bloques('README.md', README)[0]?.codigo ?? '';
  const stats = codigo.indexOf('certificaciones.v1.stats({})');
  expect(stats).toBeGreaterThan(-1);
  const consultar = codigo.indexOf('.consultar(');
  if (consultar !== -1) expect(stats).toBeLessThan(consultar);
});

test('cada método que nombran el README y docs/*.md existe en el cliente', () => {
  const cliente: any = new Enrolamiento({ usuario: 'u', apikey: 'k' });
  const grupos = 'certificaciones\\.v[12]|caf|certificados|empresas|portabilidad|respaldos';
  const todos = new Set<string>();
  for (const [archivo, texto] of Object.entries(DOCUMENTOS)) {
    const nombrados = [...texto.matchAll(new RegExp(`\\b(${grupos})\\.(\\w+)\\(?`, 'g'))].map((m) => `${m[1]}.${m[2]}`);
    nombrados.forEach((ruta) => todos.add(ruta));
    const faltan = [...new Set(nombrados)].filter((ruta) => typeof ruta.split('.').reduce((o, k) => o?.[k], cliente) !== 'function');
    expect(faltan, archivo).toEqual([]);
  }
  expect(todos.size).toBeGreaterThan(5);
});

test('el README y el CHANGELOG dicen la versión del contrato con que se generó el SDK', () => {
  expect(README).toContain(VERSION_DEL_CONTRATO);
  expect(CHANGELOG).toContain(VERSION_DEL_CONTRATO);
});

test('el README y docs/*.md mandan la APIKey a «Mi cuenta › API», como dice el portal', () => {
  expect(README).toContain('**Mi cuenta › API**');
  expect(DOCUMENTOS['docs/cli.md']).toContain('**Mi cuenta › API**');
  for (const [archivo, texto] of Object.entries(DOCUMENTOS)) {
    expect(texto, archivo).not.toMatch(/pestaña \*\*Integración\*\*|Mis Datos/);
  }
});

test('el README y docs/*.md corren el CLI con npx y --env-file, sin la ruta del script dentro de node_modules', () => {
  for (const [archivo, texto] of Object.entries(DOCUMENTOS)) {
    expect(texto, archivo).not.toContain('node_modules/enrolamiento/dist/cli.js');
  }
  expect(README).toContain('npx enrolamiento --env-file .env doctor');
  expect(DOCUMENTOS['docs/cli.md']).toContain('npx enrolamiento --env-file .env doctor');
});

test('el README no nombra herramientas internas, ni docs/*.md ni lo del mantenedor', () => {
  const textos: Record<string, string> = { ...DOCUMENTOS };
  for (const archivo of DEL_MANTENEDOR) textos[archivo] = existsSync(archivo) ? readFileSync(archivo, 'utf8') : '';
  for (const [archivo, texto] of Object.entries(textos)) expect(texto, archivo).not.toMatch(/herramienta interna/i);
  expect(textos['RELEASING.md']).toContain('valide el respaldo de ejemplo con el procedimiento interno de respaldos');
});

test('los enlaces del README a docs/ son absolutos y llevan a un archivo que existe', () => {
  // Uno relativo se rompería en npmjs.com, que muestra el README pero no recibe docs/: no va en el paquete.
  expect(README).not.toMatch(/\]\((\.\/)?(docs\/|CONTRIBUTING|RELEASING)/);
  const enlazados = [...README.matchAll(/https:\/\/github\.com\/enrolamiento\/enrolamiento-node\/blob\/main\/([\w./-]+?\.md)/g)].map(
    (m) => m[1]!,
  );
  for (const ruta of enlazados) expect(existsSync(ruta), ruta).toBe(true);
  expect(enlazados).toEqual(expect.arrayContaining(PAGINAS));
});

test('los enlaces relativos entre docs/*.md llevan a un archivo que existe', () => {
  for (const [archivo, texto] of Object.entries(DOCUMENTOS)) {
    if (!archivo.startsWith('docs/')) continue;
    for (const [, destino] of texto.matchAll(/\]\((?!https?:|mailto:|#)([^)#\s]+)(?:#[^)]*)?\)/g)) {
      expect(existsSync(join(dirname(archivo), destino!)), `${archivo} → ${destino}`).toBe(true);
    }
  }
});
