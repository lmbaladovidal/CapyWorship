/**
 * ProPresenter AI Studio - Utilidades puras del timer de escenario.
 *
 * El timer se publica con una marca absoluta (`timerEndsAt`, epoch en ms). Cada ventana
 * (operador, stage) calcula el tiempo restante localmente, de modo que no depende de que
 * el renderer del operador siga emitiendo un mensaje por segundo (Chromium frena los
 * temporizadores de las ventanas ocultas o minimizadas).
 *
 * Módulo sin dependencias para poder importarlo desde stage.html sin cargar el store.
 */

/**
 * Segundos restantes del timer.
 * - En ejecución con `timerEndsAt` válido: se calcula contra `now` (redondeo hacia arriba,
 *   equivalente al contador anterior que mostraba el valor inicial durante el primer segundo).
 * - En pausa/detenido: se usa `timerValue` (segundos congelados).
 */
export function getTimerRemainingSeconds(timer, now = Date.now()) {
  if (timer && timer.timerRunning && Number.isFinite(timer.timerEndsAt)) {
    return Math.max(0, Math.ceil((timer.timerEndsAt - now) / 1000));
  }
  const frozen = Number(timer && timer.timerValue);
  return Number.isFinite(frozen) ? Math.max(0, Math.floor(frozen)) : 0;
}
