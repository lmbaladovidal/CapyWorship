/**
 * ProPresenter AI Studio - Limitador de frecuencia para gestos continuos (sliders de volumen, fade y velocidad).
 *
 * Al arrastrar un slider, el navegador emite un evento `input` por cada movimiento. Cada uno costaba un render
 * completo del operador más la difusión a las salidas; en una PC modesta (CPU 4× más lenta) eso son ~57 ms por
 * evento y casi todos los frames perdidos. Con este throttle el valor viaja como máximo una vez cada `waitMs`:
 * - la primera llamada se ejecuta enseguida (respuesta inmediata al tocar el slider);
 * - las siguientes se agrupan y se ejecuta solo el último valor al vencer el intervalo;
 * - `cancel()` descarta lo pendiente (el evento `change` confirma luego el valor final).
 */
export function throttle(fn, waitMs) {
  let timer = null;
  let lastRun = -Infinity;
  let pendingArgs = null;

  const now = () => (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now());

  const run = () => {
    timer = null;
    lastRun = now();
    const args = pendingArgs;
    pendingArgs = null;
    fn(...args);
  };

  const throttled = (...args) => {
    pendingArgs = args;
    if (timer) return;
    const elapsed = now() - lastRun;
    if (elapsed >= waitMs) {
      run();
    } else {
      timer = setTimeout(run, waitMs - elapsed);
    }
  };

  throttled.cancel = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    pendingArgs = null;
  };

  throttled.flush = () => {
    if (!timer) return;
    clearTimeout(timer);
    run();
  };

  return throttled;
}
