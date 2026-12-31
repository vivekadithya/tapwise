import { startCore } from './integration/core/index.mjs';

export function start(features = [], { root = document.querySelector('#app'), ...options } = {}) {
  return startCore(root, features, options);
}

