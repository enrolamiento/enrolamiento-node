// scripts/etiqueta-de-version.mjs: la etiqueta que crea el job `release` de .github/workflows/release.yml y la de
// prueba que crea y borra .github/workflows/probar-app.yml. Sin red: la API de GitHub es un `fetch` falso con
// estado, que guarda los objetos de etiqueta y las referencias. Las versiones son 7.x, que este paquete no tiene.

import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { expect, test } from 'vitest';
import {
  ErrorDeEtiqueta,
  borrarEtiquetaDePrueba,
  comprobarEtiqueta,
  crearEtiqueta,
} from '../scripts/etiqueta-de-version.mjs';

const SCRIPT = resolve('scripts/etiqueta-de-version.mjs');
const COMMIT = 'be1e599d8649c93bbc3f014d26542e9cd6851338';
const OTRO = '0123456789abcdef0123456789abcdef01234567';
const BASE = 'https://api.invalid/repos/enrolamiento/enrolamiento-node';

type Fallo = number | Error | 'despues';

/**
 * Una API de GitHub en memoria. `fallos` le hace fallar la llamada `MÉTODO ruta` las veces indicadas, en orden: con
 * un código HTTP, con un error de red, o con 'despues', que hace el cambio y pierde la respuesta (un 502 al cliente).
 */
class ApiFalsa {
  referencias = new Map<string, { type: string; sha: string }>();
  objetos = new Map<string, { tag: string; message: string; object: { type: string; sha: string } }>();
  llamadas: string[] = [];
  fallos = new Map<string, Fallo[]>();
  /** Rechaza crear o borrar referencias de etiquetas, como una regla sin la App en la lista de excepciones. */
  reglaSinExcepcion = false;
  private siguiente = 1;

  fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    const metodo = init?.method ?? 'GET';
    const ruta = String(url).slice(BASE.length + 1);
    const clave = `${metodo} ${ruta}`;
    this.llamadas.push(clave);
    expect(new Headers(init?.headers).get('authorization')).toBe('Bearer token-de-prueba');
    const fallo = this.fallos.get(clave)?.shift();
    if (fallo instanceof Error) throw fallo;
    if (typeof fallo === 'number') return Response.json({ message: 'Server Error' }, { status: fallo });
    const respuesta = this.contestar(metodo, ruta, init?.body === undefined ? undefined : JSON.parse(String(init.body)));
    return fallo === 'despues' ? Response.json({ message: 'Bad Gateway' }, { status: 502 }) : respuesta;
  }) as typeof fetch;

  private contestar(metodo: string, ruta: string, cuerpo: Record<string, string> | undefined): Response {
    if (metodo === 'POST' && ruta === 'git/tags' && cuerpo) {
      const sha = `${String(this.siguiente++).padStart(4, '0')}${'f'.repeat(36)}`;
      this.objetos.set(sha, { tag: cuerpo.tag!, message: cuerpo.message!, object: { type: cuerpo.type!, sha: cuerpo.object! } });
      return Response.json({ sha }, { status: 201 });
    }
    if (metodo === 'POST' && ruta === 'git/refs' && cuerpo) {
      if (this.reglaSinExcepcion) return Response.json({ message: 'Repository rule violations found' }, { status: 422 });
      if (this.referencias.has(cuerpo.ref!)) return Response.json({ message: 'Reference already exists' }, { status: 422 });
      const tipo = this.objetos.has(cuerpo.sha!) ? 'tag' : 'commit';
      this.referencias.set(cuerpo.ref!, { type: tipo, sha: cuerpo.sha! });
      return Response.json({ ref: cuerpo.ref }, { status: 201 });
    }
    const referencia = /^git\/refs?\/(tags\/.+)$/.exec(ruta);
    if (referencia) {
      const nombre = `refs/${referencia[1]}`;
      const objeto = this.referencias.get(nombre);
      if (metodo === 'GET') return objeto ? Response.json({ ref: nombre, object: objeto }) : Response.json({ message: 'Not Found' }, { status: 404 });
      if (metodo === 'DELETE') {
        if (this.reglaSinExcepcion) return Response.json({ message: 'Repository rule violations found' }, { status: 422 });
        if (!this.referencias.delete(nombre)) return Response.json({ message: 'Reference does not exist' }, { status: 422 });
        return new Response(null, { status: 204 });
      }
    }
    const objeto = /^git\/tags\/([0-9a-f]{40})$/.exec(ruta);
    if (metodo === 'GET' && objeto) {
      const etiqueta = this.objetos.get(objeto[1]!);
      return etiqueta ? Response.json({ sha: objeto[1], ...etiqueta }) : Response.json({ message: 'Not Found' }, { status: 404 });
    }
    return Response.json({ message: `ruta inesperada: ${metodo} ${ruta}` }, { status: 400 });
  }

  /** El commit al que apunta `etiqueta`, resolviendo la anotada; undefined si no existe. */
  commitDe(etiqueta: string): string | undefined {
    const ref = this.referencias.get(`refs/tags/${etiqueta}`);
    if (ref?.type === 'tag') return this.objetos.get(ref.sha)?.object.sha;
    return ref?.sha;
  }
}

function api(falsa: ApiFalsa, lineas: string[] = []) {
  return {
    token: 'token-de-prueba',
    repositorio: 'enrolamiento/enrolamiento-node',
    url: 'https://api.invalid/',
    fetch: falsa.fetch,
    esperar: async () => {},
    registrar: (linea: string) => void lineas.push(linea),
  };
}

test('crea una etiqueta anotada sobre el commit, con el mensaje', async () => {
  const falsa = new ApiFalsa();
  const lineas: string[] = [];
  await expect(crearEtiqueta(api(falsa, lineas), 'v7.3.0', COMMIT, 'enrolamiento 7.3.0')).resolves.toBe('creada');
  const referencia = falsa.referencias.get('refs/tags/v7.3.0');
  expect(referencia?.type).toBe('tag');
  expect(falsa.objetos.get(referencia!.sha)).toEqual({
    tag: 'v7.3.0',
    message: 'enrolamiento 7.3.0',
    object: { type: 'commit', sha: COMMIT },
  });
  expect(lineas).toEqual([`v7.3.0 -> ${COMMIT}`]);
  expect(falsa.llamadas).toEqual(['GET git/ref/tags/v7.3.0', 'POST git/tags', 'POST git/refs']);
});

test('una etiqueta que ya existe sobre el mismo commit se deja: volver a correr el job sigue', async () => {
  const falsa = new ApiFalsa();
  await crearEtiqueta(api(falsa), 'v7.3.0', COMMIT, 'enrolamiento 7.3.0');
  const antes = new Map(falsa.referencias);
  await expect(crearEtiqueta(api(falsa), 'v7.3.0', COMMIT, 'enrolamiento 7.3.0')).resolves.toBe('ya-existia');
  expect(falsa.referencias).toEqual(antes);

  // También una liviana, como las de las versiones anteriores a este flujo.
  falsa.referencias.set('refs/tags/v7.2.0', { type: 'commit', sha: COMMIT });
  await expect(crearEtiqueta(api(falsa), 'v7.2.0', COMMIT, 'enrolamiento 7.2.0')).resolves.toBe('ya-existia');
});

test('una etiqueta que ya existe sobre otro commit no se mueve', async () => {
  const falsa = new ApiFalsa();
  await crearEtiqueta(api(falsa), 'v7.3.0', OTRO, 'enrolamiento 7.3.0');
  await expect(crearEtiqueta(api(falsa), 'v7.3.0', COMMIT, 'enrolamiento 7.3.0')).rejects.toThrow(
    new ErrorDeEtiqueta(`v7.3.0 ya existe y apunta a ${OTRO}, no a ${COMMIT}: no se mueve`),
  );
  expect(falsa.commitDe('v7.3.0')).toBe(OTRO);
});

test('si otro la crea entre la lectura y la referencia, se compara su commit', async () => {
  const falsa = new ApiFalsa();
  falsa.fallos.set('GET git/ref/tags/v7.3.0', [404]);
  falsa.referencias.set('refs/tags/v7.3.0', { type: 'commit', sha: OTRO });
  await expect(crearEtiqueta(api(falsa), 'v7.3.0', COMMIT, 'm')).rejects.toThrow('no se mueve');
});

test('los errores de red y los 5xx se reintentan con espera creciente', async () => {
  const falsa = new ApiFalsa();
  const esperas: number[] = [];
  falsa.fallos.set('POST git/tags', [new TypeError('fetch failed'), 503]);
  falsa.fallos.set('POST git/refs', [500, 429]);
  const conEsperas = { ...api(falsa), esperar: async (ms: number) => void esperas.push(ms) };
  await expect(crearEtiqueta(conEsperas, 'v7.3.0', COMMIT, 'm')).resolves.toBe('creada');
  expect(esperas).toEqual([2000, 4000, 2000, 4000]);
  expect(falsa.commitDe('v7.3.0')).toBe(COMMIT);
});

test('una referencia creada cuya respuesta se perdió se reconoce en el reintento', async () => {
  const falsa = new ApiFalsa();
  falsa.fallos.set('POST git/refs', ['despues']);
  await expect(crearEtiqueta(api(falsa), 'v7.3.0', COMMIT, 'm')).resolves.toBe('ya-existia');
  expect(falsa.commitDe('v7.3.0')).toBe(COMMIT);
});

test('si la API no contesta después de los intentos, falla sin crear nada', async () => {
  const falsa = new ApiFalsa();
  falsa.fallos.set('POST git/tags', [502, 502, 502, 502, 502]);
  await expect(crearEtiqueta(api(falsa), 'v7.3.0', COMMIT, 'm')).rejects.toThrow(
    'POST git/tags no contestó después de 5 intentos (HTTP 502)',
  );
  expect(falsa.referencias.size).toBe(0);
});

test('un rechazo de la regla de etiquetas falla con el mensaje de la API y no se reintenta', async () => {
  const falsa = new ApiFalsa();
  falsa.reglaSinExcepcion = true;
  await expect(crearEtiqueta(api(falsa), 'v7.3.0', COMMIT, 'm')).rejects.toThrow(
    'la API no creó la referencia de v7.3.0 (HTTP 422: Repository rule violations found)',
  );
  expect(falsa.llamadas.filter((l) => l === 'POST git/refs')).toHaveLength(1);
});

test('existe: solo si la etiqueta está y apunta al commit', async () => {
  const falsa = new ApiFalsa();
  await expect(comprobarEtiqueta(api(falsa), 'v0.0.0-prueba.17', COMMIT)).rejects.toThrow('v0.0.0-prueba.17 no existe');
  await crearEtiqueta(api(falsa), 'v0.0.0-prueba.17', COMMIT, 'm');
  await expect(comprobarEtiqueta(api(falsa), 'v0.0.0-prueba.17', COMMIT)).resolves.toBeUndefined();
  await expect(comprobarEtiqueta(api(falsa), 'v0.0.0-prueba.17', OTRO)).rejects.toThrow(`apunta a ${COMMIT}, no a ${OTRO}`);
});

test('borra la etiqueta de prueba; si ya no estaba, no hay nada que borrar', async () => {
  const falsa = new ApiFalsa();
  await crearEtiqueta(api(falsa), 'v0.0.0-prueba.17', COMMIT, 'm');
  await expect(borrarEtiquetaDePrueba(api(falsa), 'v0.0.0-prueba.17')).resolves.toBe('borrada');
  expect(falsa.referencias.size).toBe(0);
  await expect(borrarEtiquetaDePrueba(api(falsa), 'v0.0.0-prueba.17')).resolves.toBe('no-existia');

  // El borrado se hizo y la respuesta se perdió: el reintento contesta 422, y la lectura confirma que no está.
  await crearEtiqueta(api(falsa), 'v0.0.0-prueba.18', COMMIT, 'm');
  falsa.fallos.set('DELETE git/refs/tags/v0.0.0-prueba.18', ['despues']);
  await expect(borrarEtiquetaDePrueba(api(falsa), 'v0.0.0-prueba.18')).resolves.toBe('no-existia');
  expect(falsa.referencias.size).toBe(0);
});

test('una etiqueta de prueba que la regla no deja borrar falla y sigue ahí', async () => {
  const falsa = new ApiFalsa();
  await crearEtiqueta(api(falsa), 'v0.0.0-prueba.17', COMMIT, 'm');
  falsa.reglaSinExcepcion = true;
  await expect(borrarEtiquetaDePrueba(api(falsa), 'v0.0.0-prueba.17')).rejects.toThrow(
    'v0.0.0-prueba.17 no se pudo borrar (HTTP 422: Repository rule violations found)',
  );
  expect(falsa.commitDe('v0.0.0-prueba.17')).toBe(COMMIT);
});

test('nunca borra una etiqueta que no es de prueba, ni llama a la API para intentarlo', async () => {
  const falsa = new ApiFalsa();
  for (const etiqueta of ['v7.3.0', 'v0.0.0-prueba', 'v0.0.0-prueba.', 'v0.0.0-prueba.0', 'v0.0.0-prueba.1x', 'v0.0.1-prueba.1', 'x/v0.0.0-prueba.1']) {
    await expect(borrarEtiquetaDePrueba(api(falsa), etiqueta), etiqueta).rejects.toThrow('no es una etiqueta de prueba');
  }
  expect(falsa.llamadas).toEqual([]);
});

test('el nombre y el commit se validan antes de llamar a la API', async () => {
  const falsa = new ApiFalsa();
  await expect(crearEtiqueta(api(falsa), '7.3.0', COMMIT, 'm')).rejects.toBeInstanceOf(TypeError);
  await expect(crearEtiqueta(api(falsa), 'v7.3.0/../x', COMMIT, 'm')).rejects.toBeInstanceOf(TypeError);
  await expect(crearEtiqueta(api(falsa), 'v7.3.0', 'main', 'm')).rejects.toThrow('no es un commit');
  expect(falsa.llamadas).toEqual([]);
});

test('por línea de comandos, sin token, sin repositorio o con otra orden sale con 2 sin llamar a nadie', () => {
  const casos: [string[], Record<string, string>][] = [
    [['crear', 'v7.3.0', COMMIT, 'm'], { GITHUB_REPOSITORY: 'enrolamiento/enrolamiento-node' }],
    [['crear', 'v7.3.0', COMMIT, 'm'], { GH_TOKEN: 't' }],
    [['mover', 'v7.3.0', COMMIT], { GH_TOKEN: 't', GITHUB_REPOSITORY: 'enrolamiento/enrolamiento-node' }],
    [['borrar'], { GH_TOKEN: 't', GITHUB_REPOSITORY: 'enrolamiento/enrolamiento-node' }],
  ];
  for (const [argumentos, entorno] of casos) {
    const { GH_TOKEN: _t, GITHUB_REPOSITORY: _r, ...resto } = process.env;
    const corrida = spawnSync(process.execPath, [SCRIPT, ...argumentos], { encoding: 'utf8', env: { ...resto, ...entorno } });
    expect(corrida.status, argumentos.join(' ')).toBe(2);
    expect(corrida.stderr).toContain('Uso: node scripts/etiqueta-de-version.mjs crear');
  }
});

test('por línea de comandos, borrar una etiqueta de versión sale con 1 sin llamar a la API', () => {
  const corrida = spawnSync(process.execPath, [SCRIPT, 'borrar', 'v7.3.0'], {
    encoding: 'utf8',
    env: { ...process.env, GH_TOKEN: 't', GITHUB_REPOSITORY: 'enrolamiento/enrolamiento-node', GITHUB_API_URL: 'http://127.0.0.1:9' },
  });
  expect(corrida.status).toBe(1);
  expect(corrida.stderr).toContain('«v7.3.0» no es una etiqueta de prueba');
});
