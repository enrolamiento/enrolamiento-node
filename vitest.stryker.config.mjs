import { defineConfig } from 'vitest/config';

// Las pruebas que ejercitan src/json.ts, para Stryker (stryker.config.mjs). Las de conformidad se saltan sin
// ENROLAMIENTO_VECTORES. Sin las de rendimiento: con la instrumentación de Stryker el código tarda más y la puerta de
// tiempo deja de medir lo que mide. Por lo mismo, sin el tope de 5 s por prueba: la de 100 000 niveles puede pasarlo
// instrumentada, y un mutante que no cambia nada saldría muerto por tiempo. Un mutante que no termina lo corta Stryker
// (`timeoutMS`).
export default defineConfig({
  test: {
    include: ['test/json.test.ts', 'test/conformance.test.ts'],
    testNamePattern: /^(?!.*rendimiento)/,
    testTimeout: 120_000,
  },
});
