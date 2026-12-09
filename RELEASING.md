# Publicar una versión

Para quien mantiene el SDK. Cómo se trabaja en el repositorio está en [CONTRIBUTING.md](CONTRIBUTING.md).

Una versión se publica con un solo gesto: correr el flujo `Release` (`.github/workflows/release.yml`) sobre `main`,
con la versión. El flujo prueba el commit, deja el paquete **en espera** en npm, crea la etiqueta `vX.Y.Z` y deja un
borrador de GitHub Release. La versión llega a quien instala cuando un mantenedor la aprueba en npmjs.com con su
segundo factor; el borrador se publica solo después. Nadie crea etiquetas a mano (abajo, por qué).

## Lo que se configura una vez

- **La GitHub App `enrolamiento-etiquetas`**, de la organización `enrolamiento`: sin webhook, con los permisos de
  repositorio **Contents: Read and write** y **Metadata: Read-only** y ningún otro, instalable solo en esa cuenta, e
  instalada **solo** en `enrolamiento-node` y `enrolamiento-dotnet`. Es la única que puede crear y borrar etiquetas de
  versión (la regla de abajo). No es la App del SDK de PHP: allí una etiqueta es una publicación inmediata, y una
  clave de App alcanza a todos los repositorios donde la App está instalada.
- **El environment `release`** del repositorio:
  - el mantenedor que aprueba las versiones como **revisor obligatorio** (sin «Prevent self-review» si es el único revisor);
  - **«Allow administrators to bypass configured protection rules»** desmarcada: marcada, un administrador del
    repositorio puede correr el job `release` sin la aprobación;
  - en «Deployment branches and tags», solo la rama `main`;
  - la variable de environment `RELEASE_APP_CLIENT_ID`, con el **Client ID** de la App (empieza con `Iv`; está en
    la página de configuración de la App, en «General» › «About», junto al App ID, que no es lo mismo), y el secreto
    de environment `RELEASE_APP_PRIVATE_KEY`, con su clave privada (abajo, cómo se guarda y se rota). Al ser del
    environment, el secreto solo llega al job `release` (y a `probar-app.yml`), y solo después de la aprobación.
- **La publicación de confianza de npm** (npmjs.com › el paquete `enrolamiento` › Settings › Trusted Publisher): GitHub
  Actions, organización `enrolamiento`, repositorio `enrolamiento-node`, archivo de flujo `release.yml` y
  **environment `release`**. No hay token de npm en este repositorio. Si renombra el archivo o el environment, en
  el flujo o en GitHub, npm rechaza la publicación.
- **La regla de etiquetas de versión** (Settings › Rules › Rulesets), activa: objetivo etiquetas `v*`, con las reglas
  «Restrict creations», «Restrict updates», «Restrict deletions» y «Block force pushes», y en la lista de excepciones
  solo la App `enrolamiento-etiquetas`, siempre (`actor_type: Integration`, `bypass_mode: always`).

El secreto y la variable son del environment `release`: si lo renombra, el job `release` deja de verlos y falla sin
publicar nada.

## Cada versión

1. Con lo que la versión cambia ya escrito en la sección `## Sin publicar` de `CHANGELOG.md`, en una rama desde
   `main`, prepare la versión:

   ```sh
   npm run preparar -- X.Y.Z                        # o: node scripts/preparar-version.mjs X.Y.Z
   npm run preparar -- X.Y.Z --fecha AAAA-MM-DD     # otra fecha que la de hoy en UTC
   ```

   Sube `version` en `package.json`, `package-lock.json` y `src/version.ts` (una prueba exige que coincidan), cambia
   el título `## Sin publicar` por `## X.Y.Z - AAAA-MM-DD` y deja arriba una sección `## Sin publicar` nueva y vacía,
   para lo que cambie después. No commitea, y no toca nada, y dice por qué, si la versión no es `X.Y.Z` o no es mayor
   que la actual, si el CHANGELOG ya la tiene, o si `## Sin publicar` falta o está vacía. Revise el diff, commitéelo,
   llévelo a `main` por un pull request y espere la integración continua en verde. Si la fecha cambia antes de
   publicar, corríjala en un commit.

   Lo que la versión cambia de cara al integrador va en el CHANGELOG con la misma voz del README: esa sección es el
   texto del GitHub Release.
2. Si cambió `assets/respaldo-de-ejemplo.zip`, valide el respaldo de ejemplo con el procedimiento interno de respaldos
   antes de publicar, con el bloque `respaldo` del aviso como lo esperado: tiene que pasar todas las reglas, con solo
   el aviso de que los XML no traen firma. Es un paso manual, a propósito: ese procedimiento no es parte de este
   repositorio, y las pruebas de aquí cubren solo una parte de sus reglas.
3. En GitHub › Actions › **Release** › **Run workflow**, con «Use workflow from» en `main`, escriba la versión sin la
   `v` (`X.Y.Z`). El flujo toma el commit de `main` de ese momento (el que muestra la ejecución): si alguien pushea a
   `main` mientras corre, se publica y se etiqueta igual el commit que se probó.
4. Antes de pedir la aprobación, tres jobs sin secretos comprueban el commit. `checks` (**Release checks**): que la
   versión tenga la forma `X.Y.Z`, que la etiqueta `vX.Y.Z` todavía no exista, que la versión sea la de
   `package.json`, que el CHANGELOG tenga el título con fecha (`node scripts/notas-de-version.mjs --verificar X.Y.Z`)
   y que npm no tenga ya esa versión publicada desde otro commit (`node scripts/paquete-publicado.mjs X.Y.Z <commit>`);
   saca las notas sin instalar nada. `suite` (**Suite / Verify**) corre sobre ese commit, en Node 24, el mismo flujo
   que la integración continua (`.github/workflows/verify.yml`) con las comprobaciones completas (el humo contra
   Prism, publint y attw, el paquete y los bloques de código del README, los vectores de conformidad), y arma el
   `.tgz` con `npm pack` en el mismo job que lo probó. `verify` (**Verify the commit and the package**) comprueba que
   la suite probó ese commit y que el `.tgz` es `enrolamiento@X.Y.Z`, y lo prueba contra el registro con
   `npm stage publish --dry-run`.
5. El job `release` **espera la aprobación** del environment `release`: el revisor la da en la ejecución del flujo,
   en GitHub › Actions › **Review deployments**. Antes de aprobar, revise que el commit de la ejecución sea el que
   quiere publicar y que `verify` esté en verde. Rechazar no crea nada. Aprobado, el job no baja el repositorio ni
   instala dependencias, y hace, en este orden:
   1. pide con la clave de la App un token de instalación que vence en una hora (`actions/create-github-app-token`,
      revocado al terminar el job) y comprueba que alcanza solo a este repositorio. Lo que puede fallar por
      configuración falla acá, antes de publicar;
   2. deja **en espera** en npm el `.tgz` que armó `suite`, con `npm stage publish` y la publicación de confianza. npm
      no corre ningún script del paquete, y guarda la procedencia (SLSA), que declara el commit de la ejecución;
   3. crea con el token la etiqueta anotada `vX.Y.Z` sobre el commit que `verify` probó, reintentando ante errores de
      red (`scripts/etiqueta-de-version.mjs`);
   4. deja un **borrador** de GitHub Release titulado `vX.Y.Z`, con las notas.
6. Un mantenedor aprueba la versión con su segundo factor en npmjs.com, en la página del paquete, pestaña
   **Staged Packages**. Hasta entonces la versión no existe para quien instala. La publicación de confianza no tiene
   permiso para `npm publish` directo: el flujo solo no puede poner una versión frente a los usuarios. Compruebe que
   se instala, en una carpeta vacía: `npm install enrolamiento@X.Y.Z --prefer-online`.
7. El borrador de GitHub Release se publica solo: el flujo **Publish drafts**
   (`.github/workflows/publicar-borradores.yml`) corre cada hora y publica cada borrador `vX.Y.Z` cuya versión npm ya
   publicó (aprobada, no en espera) y cuya etiqueta existe (`scripts/publicar-borradores.mjs`); los demás los deja
   para la hora siguiente. Para no esperar, córralo a mano en GitHub › Actions › **Publish drafts** ›
   **Run workflow**. Si falla, o el borrador sigue sin publicar una hora después de que npm muestra la versión, mire
   su ejecución (dice por qué deja cada borrador) y publíquelo a mano: Releases › el borrador › **Publish release**,
   o `gh release edit vX.Y.Z --draft=false`.
8. En [`enrolamiento/examples`](https://github.com/enrolamiento/examples), Dependabot revisa a diario las
   dependencias de `node/` y abre el pull request que sube `enrolamiento` a la versión nueva, con su integración
   continua. Mérgelo cuando esté en verde: sin ese paso, los ejemplos siguen instalando la versión anterior.

Una versión publicada no se cambia: ni la etiqueta ni lo que npm sirve. Si salió con un error, publique `X.Y.Z+1`
con la corrección.

## Por qué no hay etiquetas a mano

La etiqueta `vX.Y.Z` dice de qué commit salió el paquete que npm sirve, y la procedencia de npm declara ese mismo
commit. Una etiqueta movida o creada a mano diría otra cosa. La regla de etiquetas de versión impide crearlas,
moverlas o borrarlas a todos, también a `enrolabot` y a los administradores; la única excepción es la App, y su
clave solo la usan el job `release`, después de la aprobación, y `probar-app.yml`. Así cada etiqueta de versión
apunta al commit que pasó por `verify` y que npm publicó.

Un `git push origin vX.Y.Z` es rechazado: es lo esperado. El `GITHUB_TOKEN` del flujo tampoco puede etiquetar: las
reglas de etiquetas no lo aceptan como excepción. Por eso hace falta la App.

**El flujo publica antes de etiquetar.** Si etiquetara primero y npm rechazara el paquete, la etiqueta quedaría sin
paquete y la regla no deja borrarla. **Pero la etiqueta se crea antes de la aprobación en npm:** si esa versión se
rechaza en «Staged Packages», la etiqueta queda y el número no se reusa; se publica la siguiente (abajo). Se acepta:
los números de versión son baratos, y mover la etiqueta a después de npm pediría una segunda aprobación.

## Rotar la clave de la App

La clave privada de la App es una credencial de larga vida, la única del repositorio, y es **la misma en
`enrolamiento-node` y `enrolamiento-dotnet`**: la App es una y está instalada en los dos. Rótela una vez al año,
cuando alguien que la tuvo deja de mantener los SDK, o en cuanto sospeche que se expuso. La clave vive solo en los
secretos de los dos environments: nadie la guarda en otro lado.

1. En GitHub › la organización `enrolamiento` › Settings › Developer settings › GitHub Apps ›
   `enrolamiento-etiquetas` › **Private keys**, use **Generate a private key**. El navegador baja un archivo `.pem`.
2. Guárdela en el secreto de los dos repositorios, desde la carpeta donde quedó el archivo, y borre el archivo.
   Cambie `clave.pem` por el nombre del archivo que bajó (`enrolamiento-etiquetas.AAAA-MM-DD.private-key.pem`). La
   cuenta de `gh` que corre `gh secret set` tiene que ser administradora de los repositorios: los secretos de un
   environment no los escribe otra.

   ```sh
   gh secret set RELEASE_APP_PRIVATE_KEY --env release --repo enrolamiento/enrolamiento-node < clave.pem
   gh secret set RELEASE_APP_PRIVATE_KEY --env release --repo enrolamiento/enrolamiento-dotnet < clave.pem
   rm clave.pem
   ```

3. Pruebe la clave nueva en los dos repositorios (abajo, «Probar la App sin publicar»).
4. En la misma página de la App, borre la clave anterior (**Delete**). Hasta que la borre, las dos funcionan.

**Si la clave se expuso**, el orden cambia, porque GitHub no deja borrar la única clave de una App:

1. Genere la clave nueva (paso 1 de arriba).
2. Borre en seguida la clave expuesta (**Delete**): desde ese momento no sirve para nada.
3. Guarde la nueva en los dos secretos (paso 2 de arriba) y pruébela.

Entre el segundo y el tercer paso no se puede etiquetar, y es lo que se quiere. Para cortar todo al instante, antes
incluso de generar la clave nueva, suspenda la instalación de la App: en la organización `enrolamiento` › Settings ›
GitHub Apps › `enrolamiento-etiquetas` › **Configure** › **Suspend**. Suspendida, ninguna clave obtiene un token;
para volver a publicar, **Unsuspend** en la misma página. Una clave expuesta no publica en npm: eso lo hace solo
`release.yml`, con la publicación de confianza y la aprobación en npm.

### Probar la App sin publicar

Use el flujo **Check the release App** (`.github/workflows/probar-app.yml`): GitHub › Actions ›
**Check the release App** › **Run workflow**, sobre `main`. Córralo antes de la primera versión con este flujo,
después de guardar una clave nueva y después de cambiar la regla de etiquetas. Espera la aprobación del environment
`release`, como una publicación, y recorre el camino del job `release` que toca a la App, completo: pide el token con
la misma acción y las mismas entradas, comprueba que alcanza solo a este repositorio, crea la etiqueta anotada
`v0.0.0-prueba.<número de la corrida>` sobre el commit de `main` con el mismo script, comprueba que existe y la borra,
aunque un paso anterior haya fallado. No publica nada: en este repositorio una etiqueta no es una publicación (la
etiqueta de prueba dispara `ci.yml`, cuyos jobs se saltean para las etiquetas `v0.0.0-prueba.<n>`). Si falla en «Installation token of the tag App»,
la clave, la variable `RELEASE_APP_CLIENT_ID` o la instalación de la App están mal; si falla al crear o borrar la
etiqueta, mire la regla de etiquetas: su única excepción tiene que ser la App. Corríjalo y vuelva a correrlo.

Si el paso de borrar falló y la etiqueta de prueba quedó, vuelva a correr el flujo con **Re-run all jobs**: la misma
corrida usa el mismo nombre de etiqueta, la encuentra sobre el mismo commit y la borra. `enrolabot` no puede borrarla:
la regla solo se lo permite a la App.

## Cuando algo sale mal

En cada caso, mire primero el paso que falló: dice por qué. **Re-run failed jobs** vuelve a correr solo el job
`release`, que pide otra vez la aprobación y usa el mismo commit, el mismo `.tgz` y las mismas notas de `verify`.

**Si falla `checks`, `suite` o `verify`, o el revisor rechaza la aprobación.** No se creó nada. Corrija en `main` si
hace falta y vuelva a correr el flujo.

**Si nadie aprueba.** El job `release` espera hasta 30 días y después la ejecución termina sin crear nada. Vuelva a
correr el flujo.

**Si `release` falla al pedir el token o al comprobar a qué repositorios alcanza** (falta la variable o el secreto,
la clave no es de la App, la App no está instalada en el repositorio o está instalada en otros). No se publicó nada.
Corrija la configuración, pruébela con `probar-app.yml` y use **Re-run failed jobs**.

**Si `release` falla en «Stage the package on npm».**

- *npm rechaza la autenticación* (`ENEEDAUTH`, 404 o 403 al publicar): la publicación de confianza no reconoce este
  flujo. Revise en npmjs.com que nombre el repositorio, el archivo `release.yml` y el environment `release`. No se
  publicó nada: corríjalo y use **Re-run failed jobs**.
- *npm ya tiene la versión y declara otro commit* (`paquete-publicado: … dice …, no …`): esa versión salió de otra
  corrida y no se etiqueta desde esta. No vuelva a correr el flujo: suba la versión y vuelva a empezar.
- *El registro no contesta* (`no contestó después de 4 intentos`): no se publicó nada; espere y use
  **Re-run failed jobs**.

**Si `release` falla después de «Stage the package on npm»** (al etiquetar o al crear el borrador). La versión ya
quedó en espera en npm. Una versión en espera no se ve en el registro, así que el job no la distingue de una que no
existe: **antes de volver a correr el job, apruébela** en Staged Packages (revise que sea la versión que dejó esta
ejecución). Aprobada, **Re-run failed jobs** encuentra la versión con el mismo commit, no la publica de
nuevo, y sigue: crea la etiqueta, o la deja si ya existe sobre ese commit, y crea el borrador si no existe.

- Si el error fue que la etiqueta **ya existe sobre otro commit**, el flujo no la mueve, y no hay que volver a
  correrlo: rechace la versión en Staged Packages, suba la versión y vuelva a empezar.
- Si no quiere volver a correr el job, cree el borrador a mano, desde el commit de la etiqueta, con la misma
  herramienta del flujo:

  ```sh
  git fetch origin tag vX.Y.Z && git checkout vX.Y.Z
  node scripts/notas-de-version.mjs X.Y.Z > notas.md
  gh release create vX.Y.Z --verify-tag --draft --title vX.Y.Z --notes-file notas.md
  ```

**Si la versión se rechaza en Staged Packages** (porque salió con un error, o no era la que se quería publicar). La
etiqueta `vX.Y.Z` ya existe y queda: la regla no deja borrarla, y npm no deja reusar el número. El borrador de GitHub
Release nunca se publica solo (npm nunca lista la versión): bórrelo, sin la etiqueta,
con `gh release delete vX.Y.Z --yes`. En el CHANGELOG, devuelva las entradas de esa versión a `## Sin publicar` y
quite su título, así el CHANGELOG lista solo versiones publicadas. Después publique la siguiente, `X.Y.Z+1`, desde el
paso 1.
