import { partners, coverage } from '../../partners/index.mjs';
import { matchProperty } from '../../resorts/index.mjs';
import { mount as mountTravel } from '../../travel-ui/index.mjs';
import { mount as mountAlerts } from '../../alerts/index.mjs';
import { quoteTransfer } from '../../transfers/index.mjs';
import { routeFor } from './route.mjs';

const number = new Intl.NumberFormat('en-US');
const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

export function registerTravel({ routes, navigation, services }) {
  const clock = services.clock;
  const text = (target, value) => {
    const element = target.ownerDocument.createElement('p');
    element.textContent = value;
    target.append(element);
  };

  function getQuote(goal, account, state, bonus = null) {
    const now = clock.now();
    const route = routeFor(goal, account, state, now);
    if (!route) return null;
    return { route, quote: quoteTransfer(goal, route, bonus, now) };
  }

  function showQuote(target, goal, account, state) {
    const result = getQuote(goal, account, state);
    if (!result) { text(target, 'No usable transfer route for this funding account.'); return; }
    const { quote, route } = result;
    if (Number.isSafeInteger(quote.sourceRequired)) text(target,
      `Estimated transfer: ${number.format(quote.sourceRequired)} source points.`);
    if (quote.cashComparison?.savingsCents != null) text(target,
      `Estimated savings compared with cash: ${money.format(quote.cashComparison.savingsCents / 100)}.`);
    if (quote.status === 'ready') text(target, 'Recheck the award and transfer terms at the issuer before moving points.');
    else if (quote.status === 'cash-better') text(target, 'Cash appears to cost less with your current inputs.');
    else if (quote.status === 'no-transfer') text(target, 'You already have enough points for the entered award.');
    else if (quote.status === 'insufficient-points') text(target, 'This account does not have enough points for the transfer.');
    else text(target, 'Verify recent award availability, balance and issuer terms before transferring.');
    const link = target.ownerDocument.createElement('a');
    link.href = route.sourceUrl;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = 'Verify at issuer';
    target.append(link);
  }

  function showBonus(target, goal, bonus, account, state) {
    const result = getQuote(goal, account, state, bonus);
    const discounted = result?.quote.hypotheticalBonusSourceRequired;
    const full = result?.quote.baseSourceRequired;
    if (Number.isSafeInteger(discounted) && Number.isSafeInteger(full) && discounted < full) {
      text(target, `If eligible: ${number.format(discounted)} source points instead of ${number.format(full)}.`);
    }
  }

  navigation.push(['travel', 'Travel'], ['transfer-alerts', 'Bonuses']);
  routes.travel = root => mountTravel(root, { ...services, adapters: { partners, coverage, matchProperty, showQuote } });
  routes['transfer-alerts'] = root => mountAlerts(root, { ...services, adapters: { partners, showBonus } });

  services.adapters.tripPreferences = state => {
    const { products } = services.catalog(clock.now());
    const goals = state.goals.filter(goal => goal.preferTrip && goal.watch)
      .sort((a, b) => a.startDate.localeCompare(b.startDate) || a.id.localeCompare(b.id));
    for (const goal of goals) {
      const card = state.profile.cards.find(card => card.cardId === goal.fundingAccountId && card.enabled);
      const product = products.find(product => product.productId === card?.productId);
      if (!product) continue;
      const result = getQuote(goal, { ...card, ...product }, state);
      if (result?.quote.tripPreference) return { tripPreference: result.quote.tripPreference, nearTieCents: goal.nearTieCents ?? 0 };
    }
    return {};
  };
}
