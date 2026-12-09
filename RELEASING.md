# Publicar una versión

Para quien mantiene el SDK. Cómo se trabaja en el repositorio está en [CONTRIBUTING.md](CONTRIBUTING.md).

1. Con `main` al día, en una rama, corra `npm run preparar -- X.Y.Z`. Sube `version` en `package.json`,
   `package-lock.json` y `src/version.ts` (una prueba exige que coincidan), cambia el título `## Sin publicar` del
   `CHANGELOG.md` por `## X.Y.Z - AAAA-MM-DD`, con la fecha de hoy en UTC, y deja arriba una sección
   `## Sin publicar` vacía para lo que venga después: no hay que reabrirla a mano al publicar. No commitea: revise
   el diff y commitéelo. Falla sin tocar nada si la versión no es `X.Y.Z` o no es mayor que la actual, si el
   CHANGELOG no tiene la sección `## Sin publicar` o la tiene vacía (no hay nada que publicar), o si ya tiene la
   versión. Si la fecha cambia antes de etiquetar, corríjala en un commit. El flujo `Release` falla antes de
   publicar si el título de la versión no trae fecha (`node scripts/notas-de-version.mjs --verificar X.Y.Z`).
2. Si cambió `assets/respaldo-de-ejemplo.zip`, valide el respaldo de ejemplo con el procedimiento interno de respaldos
   antes de etiquetar, con el bloque `respaldo` del aviso como lo esperado: tiene que pasar todas las reglas, con
   solo el aviso de que los XML no traen firma. Es un paso manual, a propósito: ese procedimiento no es parte de
   este repositorio, y las pruebas de aquí cubren solo una parte de sus reglas. Si falla, todavía no hay nada
   etiquetado.
3. Con la integración continua en verde sobre `main`, etiquete el commit: `git tag vX.Y.Z && git push origin vX.Y.Z`.
4. El flujo `Release` vuelve a correr todas las pruebas y deja la versión **en espera** en npm, con
   `npm stage publish`. No usa ningún token: se autentica con la publicación de confianza de npm (OIDC),
   configurada en npmjs.com para este repositorio y para el archivo `release.yml`. Renombrar ese archivo la rompe.
5. Un mantenedor la aprueba con su segundo factor en npmjs.com, en la página del paquete, pestaña
   **Staged Packages**. Hasta entonces la versión no existe para quien instala. La publicación de confianza no
   tiene permiso para `npm publish` directo: el flujo solo no puede poner una versión frente a los usuarios.
6. Después de dejarla en espera, el mismo flujo crea un **borrador** de GitHub Release titulado con la etiqueta y
   con la sección de esa versión del `CHANGELOG.md` como notas (`node scripts/notas-de-version.mjs X.Y.Z`). Al
   aprobar en npm, publique el borrador de GitHub Release.
7. Con la versión aprobada, suba el lock de [`enrolamiento/examples`](https://github.com/enrolamiento/examples): en
   `node/`, en una rama desde `main`, `npm install enrolamiento@X.Y.Z --prefer-online` y commit de
   `package-lock.json` y `package.json`. Sin ese paso, los ejemplos siguen instalando la versión anterior aunque
   `latest` ya apunte a la nueva. Sin `--prefer-online`, npm puede contestar con su caché, que todavía no conoce la
   versión recién aprobada. Compruébelo en un clon limpio: `npm ci` en `node/` instala la versión nueva
   (`npm ls enrolamiento` la muestra) y `npm test` pasa.
