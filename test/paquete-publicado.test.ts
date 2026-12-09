// scripts/paquete-publicado.mjs: si la versión ya está en npm y de qué commit salió, para que el job `release` de
// .github/workflows/release.yml no publique dos veces ni etiquete un paquete de otra corrida. Sin red: el registro es
// un `fetch` falso. Las versiones son 7.x, que este paquete no tiene.

import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { resolve } from 'node:path';
import { expect, test } from 'vitest';
import { ErrorDeRegistro, OtroPaquete, estadoDelPaquete } from '../scripts/paquete-publicado.mjs';

const SCRIPT = resolve('scripts/paquete-publicado.mjs');
const REGISTRO = 'https://registro.invalid';
const COMMIT = 'be1e599d8649c93bbc3f014d26542e9cd6851338';
const OTRO = '0123456789abcdef0123456789abcdef01234567';
const TGZ = Buffer.from('el .tgz de prueba');
const INTEGRIDAD = `sha512-${createHash('sha512').update(TGZ).digest('base64')}`;
const SHA512 = createHash('sha512').update(TGZ).digest('hex');
const ATESTACIONES = (version: string) => `${REGISTRO}/-/npm/v1/attestations/enrolamiento@${version}`;

type Respuestas = Record<string, unknown>;

/** Un `fetch` que contesta cada URL con su JSON, un número (el código HTTP) o un Error (la red). */
function registro(respuestas: Respuestas, pedidos: string[] = []): typeof fetch {
  return (async (url: string | URL | Request) => {
    const direccion = String(url);
    pedidos.push(direccion);
    const respuesta = respuestas[direccion];
    if (respuesta === undefined) return new Response('{"error":"Not found"}', { status: 404 });
    if (respuesta instanceof Error) throw respuesta;
    if (typeof respuesta === 'number') return new Response('', { status: respuesta });
    if (Array.isArray(respuesta)) {
      // Una respuesta por pedido, en orden; la última se repite.
      const siguiente = respuesta.length > 1 ? respuesta.shift() : respuesta[0];
      if (siguiente instanceof Error) throw siguiente;
      if (typeof siguiente === 'number') return new Response('', { status: siguiente });
      return Response.json(siguiente);
    }
    if (typeof respuesta === 'string') return new Response(respuesta, { status: 200 });
    return Response.json(respuesta);
  }) as typeof fetch;
}

function documento(versiones: Record<string, object>, tiempos: Record<string, string> = {}): object {
  return { name: 'enrolamiento', 'dist-tags': { latest: '7.2.0' }, versions: versiones, time: tiempos };
}

function manifiesto(version: string, campos: { gitHead?: string; procedencia?: boolean } = {}): object {
  return {
    name: 'enrolamiento',
    version,
    ...(campos.gitHead === undefined ? {} : { gitHead: campos.gitHead }),
    dist: {
      integrity: INTEGRIDAD,
      ...(campos.procedencia ? { attestations: { url: ATESTACIONES(version), provenance: {} } } : {}),
    },
  };
}

function procedencia(
  version: string,
  commit: string,
  cambios: { uri?: string; sha512?: string; nombre?: string; payload?: string } = {},
): object {
  const declaracion = {
    _type: 'https://in-toto.io/Statement/v1',
    subject: [{ name: cambios.nombre ?? `pkg:npm/enrolamiento@${version}`, digest: { sha512: cambios.sha512 ?? SHA512 } }],
    predicateType: 'https://slsa.dev/provenance/v1',
    predicate: {
      buildDefinition: {
        externalParameters: { workflow: { ref: 'refs/heads/main', path: '.github/workflows/release.yml' } },
        resolvedDependencies: [
          {
            uri: cambios.uri ?? 'git+https://github.com/enrolamiento/enrolamiento-node@refs/heads/main',
            digest: { gitCommit: commit },
          },
        ],
      },
    },
  };
  const sobre = (tipo: string, payload: string) => ({
    predicateType: tipo,
    bundle: { dsseEnvelope: { payload, payloadType: 'application/vnd.in-toto+json', signatures: [] } },
  });
  return {
    attestations: [
      sobre('https://github.com/npm/attestation/tree/main/specs/publish/v0.1', Buffer.from('{}').toString('base64')),
      sobre('https://slsa.dev/provenance/v1', cambios.payload ?? Buffer.from(JSON.stringify(declaracion)).toString('base64')),
    ],
  };
}

const sinEspera = async () => {};

async function estado(respuestas: Respuestas, version = '7.3.0', commit = COMMIT, pedidos: string[] = []) {
  return estadoDelPaquete({ version, commit, registro: REGISTRO, fetch: registro(respuestas, pedidos), esperar: sinEspera });
}

test('una versión que npm no tiene está ausente', async () => {
  const pedidos: string[] = [];
  const respuestas = { [`${REGISTRO}/enrolamiento`]: documento({ '7.2.0': manifiesto('7.2.0', { gitHead: OTRO }) }) };
  await expect(estado(respuestas, '7.3.0', COMMIT, pedidos)).resolves.toBe('ausente');
  expect(pedidos).toEqual([`${REGISTRO}/enrolamiento`]);
});

test('un paquete que npm no conoce tampoco tiene la versión', async () => {
  await expect(estado({})).resolves.toBe('ausente');
});

test('la versión publicada con la procedencia del mismo commit sigue: es la publicación de un .tgz, sin gitHead', async () => {
  const respuestas = {
    [`${REGISTRO}/enrolamiento`]: documento({ '7.3.0': manifiesto('7.3.0', { procedencia: true }) }),
    [ATESTACIONES('7.3.0')]: procedencia('7.3.0', COMMIT),
  };
  await expect(estado(respuestas)).resolves.toBe('mismo-commit');
});

test('la versión publicada con gitHead del mismo commit sigue, aunque no traiga procedencia', async () => {
  const respuestas = { [`${REGISTRO}/enrolamiento`]: documento({ '7.3.0': manifiesto('7.3.0', { gitHead: COMMIT }) }) };
  await expect(estado(respuestas)).resolves.toBe('mismo-commit');
});

test('con gitHead y procedencia, los dos tienen que ser el mismo commit', async () => {
  const ambos = (gitHead: string, deLaProcedencia: string) => ({
    [`${REGISTRO}/enrolamiento`]: documento({ '7.3.0': manifiesto('7.3.0', { gitHead, procedencia: true }) }),
    [ATESTACIONES('7.3.0')]: procedencia('7.3.0', deLaProcedencia),
  });
  await expect(estado(ambos(COMMIT, COMMIT))).resolves.toBe('mismo-commit');
  await expect(estado(ambos(COMMIT, OTRO))).rejects.toThrow(
    new OtroPaquete(`enrolamiento@7.3.0 ya está en npm y la procedencia dice ${OTRO}, no ${COMMIT}`),
  );
  await expect(estado(ambos(OTRO, COMMIT))).rejects.toThrow(`gitHead dice ${OTRO}, no ${COMMIT}`);
});

test('la versión publicada desde otro commit falla', async () => {
  const respuestas = {
    [`${REGISTRO}/enrolamiento`]: documento({ '7.3.0': manifiesto('7.3.0', { procedencia: true }) }),
    [ATESTACIONES('7.3.0')]: procedencia('7.3.0', OTRO),
  };
  await expect(estado(respuestas)).rejects.toBeInstanceOf(OtroPaquete);
});

test('la versión publicada sin gitHead ni procedencia falla: no se puede saber de qué commit salió', async () => {
  const respuestas = { [`${REGISTRO}/enrolamiento`]: documento({ '7.3.0': manifiesto('7.3.0') }) };
  await expect(estado(respuestas)).rejects.toThrow('no declara de qué commit salió (ni gitHead ni procedencia)');
});

test('la procedencia de otro repositorio, de otro .tgz o ilegible falla', async () => {
  const con = (cambios: Parameters<typeof procedencia>[2]) => ({
    [`${REGISTRO}/enrolamiento`]: documento({ '7.3.0': manifiesto('7.3.0', { procedencia: true }) }),
    [ATESTACIONES('7.3.0')]: procedencia('7.3.0', COMMIT, cambios),
  });
  await expect(estado(con({ uri: 'git+https://github.com/otra/enrolamiento-node@refs/heads/main' }))).rejects.toThrow(
    'es de otro repositorio',
  );
  await expect(estado(con({ uri: 'git+https://github.com/enrolamiento/enrolamiento-node-copia@refs/heads/main' }))).rejects.toThrow(
    'es de otro repositorio',
  );
  await expect(estado(con({ sha512: 'ab'.repeat(64) }))).rejects.toThrow('no es la del paquete que npm sirve');
  await expect(estado(con({ nombre: 'pkg:npm/enrolamiento@7.2.0' }))).rejects.toThrow('no es la del paquete que npm sirve');
  await expect(estado(con({ payload: 'esto no es base64 de JSON' }))).rejects.toThrow('no se puede decodificar');
});

test('una versión despublicada falla: npm no deja reusarla', async () => {
  const respuestas = { [`${REGISTRO}/enrolamiento`]: documento({}, { '7.3.0': '2026-12-01T00:00:00.000Z' }) };
  await expect(estado(respuestas)).rejects.toThrow('se publicó y se despublicó');
});

test('el registro caído se reintenta y, si no vuelve, falla sin decidir', async () => {
  const esperas: number[] = [];
  const pedidos: string[] = [];
  const caido = estadoDelPaquete({
    version: '7.3.0',
    commit: COMMIT,
    registro: REGISTRO,
    fetch: registro({ [`${REGISTRO}/enrolamiento`]: [new TypeError('fetch failed'), 503, 502, 500] }, pedidos),
    esperar: async (ms) => {
      esperas.push(ms);
    },
  });
  await expect(caido).rejects.toThrow(new ErrorDeRegistro(`${REGISTRO}/enrolamiento no contestó después de 4 intentos (HTTP 500)`));
  expect(pedidos).toHaveLength(4);
  expect(esperas).toEqual([2000, 4000, 8000]);
});

test('un corte pasajero del registro no cambia la respuesta', async () => {
  const respuestas = {
    [`${REGISTRO}/enrolamiento`]: [429, documento({ '7.3.0': manifiesto('7.3.0', { procedencia: true }) })],
    [ATESTACIONES('7.3.0')]: [new TypeError('fetch failed'), procedencia('7.3.0', COMMIT)],
  };
  await expect(estado(respuestas)).resolves.toBe('mismo-commit');
});

test('una respuesta que no es el paquete, o un 4xx que no es 404, falla sin decidir', async () => {
  await expect(estado({ [`${REGISTRO}/enrolamiento`]: 'no es JSON' })).rejects.toThrow('no contestó JSON');
  await expect(estado({ [`${REGISTRO}/enrolamiento`]: { name: 'otro', versions: {} } })).rejects.toBeInstanceOf(ErrorDeRegistro);
  await expect(estado({ [`${REGISTRO}/enrolamiento`]: 403 })).rejects.toThrow('contestó HTTP 403');
  const sinAtestaciones = {
    [`${REGISTRO}/enrolamiento`]: documento({ '7.3.0': manifiesto('7.3.0', { procedencia: true }) }),
    [ATESTACIONES('7.3.0')]: { otra: 'cosa' },
  };
  await expect(estado(sinAtestaciones)).rejects.toThrow('las atestaciones de 7.3.0 no se pueden leer');
});

test('la versión y el commit se validan antes de llamar al registro', async () => {
  const pedidos: string[] = [];
  await expect(estado({}, 'v7.3.0', COMMIT, pedidos)).rejects.toThrow('no es una versión X.Y.Z');
  await expect(estado({}, '7.3.0', 'main', pedidos)).rejects.toThrow('no es un commit');
  expect(pedidos).toEqual([]);
});

/** Corre el script contra un registro HTTP local que contesta `cuerpo` (o `codigo`) a cualquier pedido. */
async function porLineaDeComandos(argumentos: string[], cuerpo: object | null, codigo = 200) {
  const servidor = createServer((_pedido, respuesta) => {
    respuesta.writeHead(codigo, { 'content-type': 'application/json' });
    respuesta.end(cuerpo === null ? '' : JSON.stringify(cuerpo));
  });
  await new Promise<void>((listo) => servidor.listen(0, '127.0.0.1', listo));
  const { port } = servidor.address() as AddressInfo;
  try {
    const hijo = spawn(process.execPath, [SCRIPT, ...argumentos], {
      env: { ...process.env, ENROLAMIENTO_REGISTRO_NPM: `http://127.0.0.1:${port}` },
    });
    let stdout = '';
    let stderr = '';
    hijo.stdout.on('data', (d) => (stdout += d));
    hijo.stderr.on('data', (d) => (stderr += d));
    const status = await new Promise<number | null>((listo) => hijo.on('close', listo));
    return { status, stdout, stderr };
  } finally {
    servidor.close();
  }
}

test('por línea de comandos escribe el estado en stdout y sale con 0, 1 o 2', async () => {
  const conGitHead = (gitHead: string) => documento({ '7.3.0': manifiesto('7.3.0', { gitHead }) });

  let corrida = await porLineaDeComandos(['7.3.0', COMMIT], conGitHead(COMMIT));
  expect(corrida).toMatchObject({ status: 0, stdout: 'mismo-commit\n' });

  corrida = await porLineaDeComandos(['7.4.0', COMMIT], conGitHead(COMMIT));
  expect(corrida).toMatchObject({ status: 0, stdout: 'ausente\n' });

  corrida = await porLineaDeComandos(['7.3.0', COMMIT], conGitHead(OTRO));
  expect(corrida).toMatchObject({ status: 1, stdout: '' });
  expect(corrida.stderr).toContain(`gitHead dice ${OTRO}`);

  corrida = await porLineaDeComandos(['7.3.0', COMMIT], null, 403);
  expect(corrida).toMatchObject({ status: 2, stdout: '' });
});

test('por línea de comandos, sin los dos argumentos sale con 2 y el uso', () => {
  const corrida = spawnSync(process.execPath, [SCRIPT, '7.3.0'], { encoding: 'utf8' });
  expect(corrida.status).toBe(2);
  expect(corrida.stderr).toContain('Uso: node scripts/paquete-publicado.mjs <versión> <commit>');
});
