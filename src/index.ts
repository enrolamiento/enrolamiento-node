export { default, default as Enrolamiento } from './client.js';
export {
  EnrolamientoError,
  ErrorDeApi,
  ErrorDeAutenticacion,
  ErrorDeConexion,
  ErrorDeConfiguracion,
  ErrorDeFramework,
  ErrorDeLimite,
  ErrorDeNegocio,
  ErrorDeTiempoAgotado,
} from './errors.js';
export type { DatosDeErrorDeApi, Reintentable } from './errors.js';
export * from './generated/enums.js';
export { VERSION_DEL_CONTRATO } from './generated/operations.js';
export type { DatosYRespuesta, OpcionesDeCliente, OpcionesDePedido, PromesaDeApi } from './request.js';
export type { IdDeOperacion, ParamsDe, RespuestaDe } from './types.js';
export { VERSION } from './version.js';
export { ErrorDeFirma } from './errors.js';
export { webhooks } from './webhooks.js';
export type {
  CabecerasDeWebhook,
  EventoCertificacionFinalizada,
  EventoDeWebhook,
  EventoPrueba,
  EventoRespaldoFinalizado,
  OpcionesDeVerificacion,
  Respaldo,
} from './webhooks.js';

/**
 * La URL del sandbox público de la API, para pasar como `urlBase` y probar sin cuenta. Responde los ejemplos del
 * contrato y no guarda estado: lo que se crea no queda en ningún lado. Acepta cualquier credencial Basic bien formada
 * (por ejemplo, usuario `11111111-1` y APIKey `cualquiera`); no use la suya. Nunca devuelve datos reales ni llega al
 * SII.
 */
export const URL_DEL_SANDBOX = 'https://sandbox.enrolamiento.cl';
