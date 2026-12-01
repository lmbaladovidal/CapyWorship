/**
 * ProPresenter AI Studio - Stage Display & Timer Manager
 */

import { store } from './state.js';
import { getTimerRemainingSeconds } from './timer-utils.js';

const TIMER_TICK_MS = 250;

export class StageManager {
  constructor() {
    this.timerInterval = null;
    this.tickListeners = [];
  }

  /**
   * Suscribe un callback liviano (sin persistir ni difundir) que recibe los segundos restantes
   * en cada tick del operador. Devuelve la función para desuscribirse.
   */
  onTick(listener) {
    this.tickListeners.push(listener);
    return () => {
      this.tickListeners = this.tickListeners.filter(fn => fn !== listener);
    };
  }

  startTimer(durationSeconds) {
    store.state.timerValue = durationSeconds;
    store.state.timerRunning = true;
    store.state.timerEndsAt = Date.now() + durationSeconds * 1000;
    store.notify();

    this._ensureTimerInterval();
  }

  pauseTimer() {
    if (store.state.timerRunning) {
      store.state.timerValue = getTimerRemainingSeconds(store.state);
    }
    store.state.timerRunning = false;
    store.state.timerEndsAt = null;
    store.notify();
  }

  resumeTimer() {
    if (store.state.timerRunning) {
      store.notify();
      return;
    }
    if (!(store.state.timerValue > 0)) {
      this.stopTimer();
      return;
    }
    store.state.timerRunning = true;
    store.state.timerEndsAt = Date.now() + store.state.timerValue * 1000;
    store.notify();

    this._ensureTimerInterval();
  }

  stopTimer() {
    if (store.state.timerRunning) {
      store.state.timerValue = getTimerRemainingSeconds(store.state);
    }
    store.state.timerRunning = false;
    store.state.timerEndsAt = null;
    if (this.timerInterval) {
      clearInterval(this.timerInterval);
      this.timerInterval = null;
    }
    store.notify();
  }

  _ensureTimerInterval() {
    if (this.timerInterval) return;
    this.timerInterval = setInterval(() => this._tick(), TIMER_TICK_MS);
  }

  /**
   * Tick local del operador: no llama a store.notify() (ni persiste ni difunde). Las ventanas de
   * stage calculan su propio tiempo restante a partir de `timerEndsAt`. Solo se notifica al
   * terminar, para publicar el estado detenido.
   */
  _tick() {
    if (!store.state.timerRunning) return;
    const remaining = getTimerRemainingSeconds(store.state);
    store.state.timerValue = remaining;
    if (remaining <= 0) {
      this.stopTimer();
      return;
    }
    this.tickListeners.forEach(fn => {
      try {
        fn(remaining);
      } catch (err) {
        console.error("[StageManager] Error en un listener del timer:", err);
      }
    });
  }

  setStageMessage(msg) {
    store.state.stageMessage = msg;
    store.notify();
  }

  clearStageMessage() {
    store.state.stageMessage = "";
    store.notify();
  }

  static formatTime(seconds) {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  }
}

export const stageManager = new StageManager();
