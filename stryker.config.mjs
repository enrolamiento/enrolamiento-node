// Pruebas de mutación de src/json.ts (U3: lectura tolerante de JSON). Ver CONTRIBUTING.md, «Pruebas de mutación».
//
// El umbral que corta sale de UMBRAL_DE_MUTACION (un entero de 0 a 100); sin la variable, 90.
const texto = process.env.UMBRAL_DE_MUTACION?.trim() || '90';
if (!/^\d{1,3}$/.test(texto) || Number(texto) > 100) {
  throw new Error(`UMBRAL_DE_MUTACION debe ser un entero de 0 a 100, no ${JSON.stringify(texto)}`);
}
const umbral = Number(texto);

/** @type {import('@stryker-mutator/api/core').PartialStrykerOptions} */
export default {
  testRunner: 'vitest',
  mutate: ['src/json.ts'],
  coverageAnalysis: 'perTest',
  vitest: { configFile: 'vitest.stryker.config.mjs', related: false },
  thresholds: { high: Math.max(95, umbral), low: Math.min(90, umbral), break: umbral },
  reporters: ['clear-text', 'progress', 'json', 'html'],
  timeoutMS: 60000,
};
