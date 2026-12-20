/**
 * CapyWorship - Cálculo real de nivel de audio (RMS) para el vúmetro del monitor.
 *
 * Si el video no tiene pista de audio o su pista está en silencio (RMS por debajo del umbral de ruido),
 * devuelve 0 para que el vúmetro no muestre señal falsa.
 */

export const VU_SILENCE_RMS_THRESHOLD = 0.002; // ~ -54 dBFS
export const VU_MIN_DB = -54;

/**
 * Calcula el RMS real de un bloque de muestras PCM en rango [-1, 1].
 */
export function computeAudioRms(samples) {
  if (!samples || !samples.length) return 0;
  let sumSq = 0;
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    if (Number.isFinite(s)) {
      sumSq += s * s;
    }
  }
  return Math.sqrt(sumSq / samples.length);
}

/**
 * Convierte muestras PCM en un porcentaje de barra [0..100] para el vúmetro.
 * Devuelve 0 cuando no hay señal real (silencio o video sin sonido).
 */
export function computeVuLevelFromSamples(samples, { isAudioOff = false, volume = 1.0 } = {}) {
  const rms = computeAudioRms(samples);
  if (rms < VU_SILENCE_RMS_THRESHOLD) {
    return 0;
  }
  const db = 20 * Math.log10(rms);
  const normalized = Math.max(0, Math.min(1, (db - VU_MIN_DB) / Math.abs(VU_MIN_DB)));
  if (isAudioOff) {
    return Math.min(88, Math.max(6, Math.round(normalized * 85)));
  }
  const clampedVol = Math.max(0, Math.min(1, Number.isFinite(volume) ? volume : 1.0));
  if (clampedVol <= 0) return 0;
  return Math.min(100, Math.max(4, Math.round(normalized * clampedVol * 100)));
}
