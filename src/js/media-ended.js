/**
 * ProPresenter AI Studio - Decisión de avance de cola ante un aviso de "fin de medio".
 *
 * El fin de un medio se informa desde varias fuentes: la audiencia (por IPC y por BroadcastChannel, es decir dos
 * copias del mismo aviso) y la vista previa del operador. También llega cuando un video no se pudo cargar
 * (archivo inaccesible), y en ese caso varios medios seguidos pueden fallar en milisegundos.
 *
 * Reglas:
 * - Un aviso con URL de un medio que ya no es el activo se ignora: es una copia o llegó tarde, y avanzar de nuevo
 *   saltearía un medio.
 * - Dos avisos del mismo medio (o sin URL) dentro de `dedupMs` son duplicados.
 * - Un aviso de OTRO medio se procesa aunque llegue enseguida.
 */
export function shouldAdvanceOnMediaEnded({ endedUrl = '', activeUrl = '', now = Date.now(), lastAdvanceTime = 0, lastAdvanceUrl = '', dedupMs = 750 } = {}) {
  const url = typeof endedUrl === 'string' ? endedUrl : '';
  if (url && activeUrl && url !== activeUrl) return false;
  const sameMedia = !url || url === lastAdvanceUrl;
  if (lastAdvanceTime && (now - lastAdvanceTime < dedupMs) && sameMedia) return false;
  return true;
}
