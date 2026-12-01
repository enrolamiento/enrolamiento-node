// `--env-file <ruta>`: carga las variables de un archivo .env antes de correr el comando, como
// `node --env-file`, pero sin pedir la ruta del script dentro de node_modules.

import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { ErrorDeUso } from './main.js';

const OPCION = '--env-file';

/**
 * Devuelve un entorno nuevo con las variables del archivo en `ruta`. Lo que ya está en `env` gana: una variable
 * definida en la consola o en la integración continua no la pisa el archivo. El formato es el de `node --env-file`.
 */
export function cargarArchivoDeEntorno(
  ruta: string,
  env: Record<string, string | undefined>,
  leer: (ruta: string) => string = (r) => readFileSync(r, 'utf8'),
): Record<string, string | undefined> {
  let contenido: string;
  try {
    contenido = leer(ruta);
  } catch {
    // El error de lectura nombra la ruta, que no se repite.
    throw new ErrorDeUso('No se pudo leer el archivo de entorno.');
  }
  return { ...parseEnv(contenido), ...env };
}

/**
 * Saca de `argumentos` cada `--env-file <ruta>` y `--env-file=<ruta>`, en cualquier posición. Devuelve las rutas,
 * en orden, y el resto de los argumentos. Una opción sin valor es un error de uso.
 */
export function separarArchivosDeEntorno(argumentos: string[], sinValor: string): { rutas: string[]; resto: string[] } {
  const rutas: string[] = [];
  const resto: string[] = [];
  for (let i = 0; i < argumentos.length; i++) {
    const argumento = argumentos[i]!;
    let ruta: string | undefined;
    if (argumento === OPCION) {
      ruta = argumentos[++i];
      if (ruta?.startsWith('-')) ruta = undefined;
    } else if (argumento.startsWith(`${OPCION}=`)) {
      ruta = argumento.slice(OPCION.length + 1);
    } else {
      resto.push(argumento);
      continue;
    }
    if (!ruta) throw new ErrorDeUso(sinValor);
    rutas.push(ruta);
  }
  return { rutas, resto };
}
