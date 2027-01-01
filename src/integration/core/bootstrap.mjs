import { start } from '../../main.mjs';
import { registerRewards } from '../rewards/index.mjs';
import { registerTravel } from '../travel/index.mjs';
import { registerMonthlyRewards } from '../../monthly-rewards/index.mjs';

start([registerRewards, registerTravel, registerMonthlyRewards]).catch(() => {
  const app = document.querySelector('#app');
  if (app) app.textContent = 'TapWise could not access local storage. Reopen the app in Safari and try again.';
});
if ('serviceWorker' in navigator) {
  const base = new URL('../../../', import.meta.url);
  navigator.serviceWorker.register(new URL('sw.js', base), { scope: base.pathname }).catch(() => {});
}
