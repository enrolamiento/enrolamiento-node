# Línea de comandos

El paquete trae el comando `enrolamiento`, con tres herramientas para integrar. Es **experimental**: sus opciones y
su salida pueden cambiar en una versión menor. Ningún comando escribe en la API ni guarda credenciales. Volver al
[README](../README.md).

```sh
npx enrolamiento --env-file .env doctor                                        # comprueba la configuración
npx enrolamiento --env-file .env webhooks probar --url http://localhost:3000    # prueba su receptor
npx enrolamiento --env-file .env webhooks enviar certificacion.finalizada --url http://localhost:3000/webhooks
```

## Credenciales y `--env-file`

Las credenciales y el secreto de los webhooks se leen del entorno. Con `--env-file .env`, en cualquier posición,
el comando también los lee de ese archivo, en el formato de `node --env-file`; lo que ya está definido en el
entorno gana.

Si el archivo de `--env-file` no existe, Node mismo se detiene antes de que corra el SDK: imprime
`node: <ruta>: not found` y sale con el código 9. Si el archivo existe, lo carga el SDK.

## Probar su receptor de webhooks

Enrolamiento entrega solo a direcciones `https` públicas, así que un receptor en desarrollo no recibe avisos
reales. `webhooks probar` le envía, en su máquina, avisos firmados como los firma Enrolamiento: los de cada evento,
con y sin respaldo y en cada estado del respaldo, que debe aceptar con un 2xx en menos de 10 segundos, y cuatro
que debe rechazar (firmado con otro secreto, con el cuerpo alterado, con una fecha de hace 10 minutos y sin
firma). Sirve para un receptor escrito en cualquier lenguaje.

```sh
ENROLAMIENTO_WEBHOOK_SECRETO=secreto-de-prueba npx enrolamiento webhooks probar --url http://localhost:3000
```

Si su receptor lee el secreto de un `.env`, pruebe con ese mismo archivo:

```sh
npx enrolamiento --env-file .env webhooks probar --url http://localhost:3000
```

```text
Receptor: http://localhost:3000/

Avisos que debe aceptar (2xx):
  ok     prueba                             204      4 ms
  ok     certificacion-sin-respaldo         204      1 ms
  …
Avisos que debe rechazar:
  ok     firma-de-otro-secreto              401      1 ms
  FALLA  fecha-vencida                      204      1 ms  aceptó un aviso que no viene de Enrolamiento: verifique la firma y la fecha
  …
14 de 15 casos respondieron como se esperaba.
```

- El secreto se lee solo de `ENROLAMIENTO_WEBHOOK_SECRETO`, con el mismo valor con el que corre su receptor. Para
  probar puede ser cualquier texto: no hace falta el secreto real.
- Sale con 0 si todos los casos respondieron como se esperaba y con 1 si alguno no: sirve en su integración
  continua. `--json` imprime el resultado como JSON, también cuando no logra conectar (`"conecto": false`).
- `--caso <nombre>` corre uno solo (se puede repetir) y `--listar` muestra los nombres.
- Una dirección que no es `localhost`, `127.x.x.x` ni `[::1]` exige `--permitir-remoto`: un receptor real
  procesaría estos avisos como verdaderos.
- El caso `repetida` envía dos veces la misma entrega, como en un reintento: el mismo cuerpo y el mismo `id`, con
  otra fecha y otra firma. Desde afuera no se ve si su receptor la procesó una o dos veces: revíselo en su
  registro.

## Probar la descarga del respaldo

`webhooks probar` comprueba que su receptor acepte y rechace los avisos correctos; `webhooks enviar` sigue un aviso
hasta el final. Manda a su receptor un aviso de prueba firmado como los firma Enrolamiento, con el respaldo MiPyme
en `listo`, y deja el respaldo de ejemplo del paquete para descargar desde `127.0.0.1`, en dos puertos libres que
imitan la descarga de la API: uno es la API y el otro el almacenamiento del archivo. Así ve, en su máquina, el
camino completo: el aviso, el pedido de la URL y la descarga del `.zip`.

```sh
npx enrolamiento --env-file .env webhooks enviar certificacion.finalizada --url http://localhost:3000/webhooks
```

```text
Aviso certificacion.finalizada enviado a http://localhost:3000/webhooks: respondió 204 en 12 ms.
Esperando que su receptor descargue el respaldo, hasta 120 s.
Su receptor pidió la URL firmada, con Authorization: Basic.
Su receptor descargó el respaldo: 221994 bytes.
Listo: su receptor aceptó el aviso y descargó el respaldo.
```

- El evento es `certificacion.finalizada`, el aviso de siempre, que trae la resolución y el respaldo, o
  `respaldo.finalizado`, el respaldo que llega tarde, en su propio aviso. Los dos traen el mismo bloque `respaldo`.
- El aviso trae `"prueba": true` como segunda clave, como los avisos de prueba de Enrolamiento. Si su receptor
  descarta los avisos de prueba sin descargar, el comando sale con 1 al vencer `--esperar`.
- El respaldo de ejemplo es de «Ferretería El Faro SpA» (`11111111-1`, un RUT sintético), con 20 ventas y 10
  compras en los tipos 33, 34 y 61, su XML y su PDF, en el formato del respaldo real. Los documentos son de
  ejemplo, sin firma ni validez tributaria.
- Su receptor descarga como lo haría en producción: pide `respaldo.url` con `Authorization: Basic` (el servidor no
  valida las credenciales, solo las exige: sin el header responde 401) y con `?formato=json` recibe
  `{ url, vence }`; sin `formato`, un `302` a la URL firmada.
  La URL firmada se baja **sin** `Authorization`: como el almacenamiento real, el servidor rechaza con 400 un
  pedido que la trae. Está en el otro puerto, otro origen, como en producción el almacenamiento está en otro
  host: un cliente que sigue el `302` y quita `Authorization` al cambiar de origen (`fetch`, `requests` de
  Python) descarga aquí igual que allá.
- `--esperar <segundos>` es cuánto se espera la descarga, de 1 a 3600; por omisión, 120.
- Sale con 0 si su receptor respondió un 2xx y descargó el respaldo a tiempo, con 1 si no, y con 2 si falta
  configuración o una opción está mal escrita. Escribe una línea por cada paso que su receptor alcanzó a dar, para
  ver dónde se quedó, también cuando no respondió un 2xx. Si su receptor pide el archivo con `Authorization`, sale
  con 1 en ese momento, sin esperar a `--esperar`: ese mismo código no lo va a descargar.
- Una dirección que no es `localhost`, `127.x.x.x` ni `[::1]` exige `--permitir-remoto`, como en `webhooks probar`.
  La descarga sigue en `127.0.0.1` de esta máquina: su receptor tiene que alcanzarla, por ejemplo con un túnel al
  localhost de esta máquina.

**Por qué el secreto no va en una opción.** El secreto se lee solo de `ENROLAMIENTO_WEBHOOK_SECRETO`, con el mismo
valor con el que corre su receptor; para probar puede ser cualquier texto. `--secreto` se rechaza: lo que se
escribe en la línea de comandos queda en el historial de la consola, en la lista de procesos de la máquina y en el
registro de su integración continua. `--env-file .env` lo toma del mismo `.env` que usa su receptor.

## Comprobar la configuración

```sh
npx enrolamiento --env-file .env doctor
```

`doctor` revisa la versión de Node, que estén `ENROLAMIENTO_USUARIO` y `ENROLAMIENTO_APIKEY`, que la API los
acepte (con una lectura de su cuenta, sin RUT ni `ambiente`), que el reloj no difiera más de lo que toleran los
webhooks y la forma de `ENROLAMIENTO_WEBHOOK_SECRETO`. Sale con 1 si algo falla. Si faltan las credenciales, dice
dónde están (**Mi cuenta › API**) y cómo cargarlas con `--env-file .env`.

Un comando mal escrito sugiere el parecido: `enrolamiento doctr` responde `¿Quiso decir «doctor»?`.

Ningún comando imprime una credencial, y un mensaje de uso tampoco repite lo que usted escribió: un secreto pegado
en el lugar equivocado no termina en la consola ni en el registro de su integración continua.
