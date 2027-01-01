/** Read one position for an opening. A fix is transient and is never stored by this module. */

const MESSAGES = {
  denied: 'Location is off for TapWise.',
  unavailable: 'Location is unavailable right now.',
  timeout: 'A location fix was not found in time.',
};

export function locationError(code, cause) {
  if (!Object.hasOwn(MESSAGES, code)) throw new TypeError(`Unknown location error: ${code}`);
  return Object.assign(new Error(MESSAGES[code]), { name: 'LocationError', code, cause });
}

export const isLocationError = error => error?.name === 'LocationError';

const DEFAULT_ACCURACY_M = 100;

function toFix(position) {
  const { coords, timestamp } = position ?? {};
  const latitude = coords?.latitude;
  const longitude = coords?.longitude;
  const accuracy = coords?.accuracy;
  if (!Number.isFinite(latitude) || Math.abs(latitude) > 90 || !Number.isFinite(longitude) || Math.abs(longitude) > 180) return null;
  const at = Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : null;
  return {
    latitude, longitude,
    accuracy: Number.isFinite(accuracy) && accuracy >= 0 ? accuracy : DEFAULT_ACCURACY_M,
    at,
  };
}

/**
 * Resolve the most accurate fix within a time budget, or reject with a LocationError whose code is
 * 'denied', 'unavailable' or 'timeout'. A fix at or under `goodAccuracyM` resolves early.
 * A transient error is reported by the last error seen once the budget ends. A permission denial ends
 * immediately unless a fix is already in hand.
 * All timing is injected: setTimer, clearTimer and the provider's own timeout option.
 */
export function locate({
  provider = globalThis.navigator?.geolocation,
  setTimer = globalThis.setTimeout,
  clearTimer = globalThis.clearTimeout,
  budgetMs = 5000,
  goodAccuracyM = 20,
  maxAgeMs = 5000,
} = {}) {
  if (!Number.isFinite(budgetMs) || budgetMs <= 0) throw new TypeError('locate requires a positive time budget.');
  return new Promise((resolve, reject) => {
    if (typeof provider?.getCurrentPosition !== 'function') {
      reject(locationError('unavailable'));
      return;
    }
    let done = false;
    let watch;
    let timer;
    let best = null;
    let failure = null;

    const settle = run => {
      if (done) return;
      done = true;
      clearTimer(timer);
      if (watch !== undefined && typeof provider.clearWatch === 'function') provider.clearWatch(watch);
      run();
    };
    const accept = position => {
      const fix = toFix(position);
      if (!fix) return;
      if (!best || fix.accuracy < best.accuracy) best = fix;
      if (fix.accuracy <= goodAccuracyM) settle(() => resolve(fix));
    };
    const fail = (code, cause) => settle(() => reject(locationError(code, cause)));
    const onError = cause => {
      const code = cause?.code === 1 ? 'denied' : cause?.code === 3 ? 'timeout' : 'unavailable';
      if (best) {
        settle(() => resolve(best));
        return;
      }
      if (code === 'denied' || typeof provider.watchPosition !== 'function') {
        fail(code, cause);
        return;
      }
      failure = code;
    };

    timer = setTimer(() => {
      if (best) settle(() => resolve(best));
      else fail(failure ?? 'timeout');
    }, budgetMs);
    const options = { enableHighAccuracy: true, timeout: budgetMs, maximumAge: maxAgeMs };
    try {
      if (typeof provider.watchPosition === 'function') watch = provider.watchPosition(accept, onError, options);
      else provider.getCurrentPosition(accept, onError, options);
    } catch (cause) {
      fail('unavailable', cause);
    }
  });
}
