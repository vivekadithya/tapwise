import { discover } from '../../discovery/index.mjs';
import { mount as mountOffers } from '../../offers-ui/index.mjs';
import { mount as mountImport } from '../../import/ui.mjs';
import { mount as mountHistory } from '../../history/index.mjs';

export function registerRewards({ routes, navigation, services }) {
  let capture;
  navigation.push(['offers', 'Offers'], ['offer-import', 'Import'], ['history', 'History']);
  routes.offers = root => mountOffers(root, { ...services, detectedMerchant: services.adapters.detectedMerchant?.(), adapters: { discover } });
  routes['offer-import'] = root => mountImport(root, services);
  routes.history = root => {
    const checkout = capture;
    capture = undefined;
    return mountHistory(root, { ...services, checkout, calculators: { catalog: services.catalog } });
  };
  services.adapters.recordPayment = ({ navigate, ...checkout }) => {
    capture = checkout;
    navigate('history');
  };
}
