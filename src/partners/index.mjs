import { validateRecord } from '../contracts/index.mjs';

const checkedAt = '2026-12-31T08:00:00Z';
const chase = 'https://www.chase.com/sapphire-cards/personal/preferred';
const amex = 'https://global.americanexpress.com/rewards/transfer';
const amexDirectory = 'https://awardsecrets.com/transfers/amex-membership-rewards/';
const wells = 'https://financebuzz.com/wells-fargo-transfer-partners';
const marriott = 'https://www.marriott.com/en-us/loyalty/redeem/travel/points-to-miles.mi';

const names = {
  aegean: 'Aegean Miles+Bonus', 'aer-lingus': 'Aer Lingus AerClub', aeromexico: 'Aeromexico Rewards',
  aeroplan: 'Air Canada Aeroplan', 'air-china': 'Air China PhoenixMiles', 'flying-blue': 'Air France-KLM Flying Blue',
  koru: 'Air New Zealand Koru', aadvantage: 'American Airlines AAdvantage', ana: 'ANA Mileage Club',
  atmos: 'Atmos Rewards', lifemiles: 'Avianca LifeMiles', 'british-airways': 'The British Airways Club',
  cathay: 'Cathay Pacific Asia Miles', 'china-southern': 'China Southern Sky Pearl Club', copa: 'Copa ConnectMiles',
  delta: 'Delta SkyMiles', emirates: 'Emirates Skywards', ethiopian: 'Ethiopian ShebaMiles', etihad: 'Etihad Guest',
  frontier: 'Frontier Miles', hainan: 'Hainan Fortune Wings Club', iberia: 'Iberia Club',
  jal: 'Japan Airlines Mileage Bank', latam: 'LATAM Pass', 'latam-brazil': 'LATAM Pass Brazil',
  qantas: 'Qantas Frequent Flyer', qatar: 'Qatar Airways Privilege Club', saudia: 'Saudia Alfursan',
  singapore: 'Singapore Airlines KrisFlyer', southwest: 'Southwest Rapid Rewards', tap: 'TAP Miles&Go',
  thai: 'Thai Royal Orchid Plus', turkish: 'Turkish Airlines Miles&Smiles', united: 'United MileagePlus',
  'virgin-atlantic': 'Virgin Atlantic Flying Club', 'virgin-australia': 'Virgin Australia Velocity',
  vueling: 'Vueling Club', jetblue: 'JetBlue TrueBlue', 'world-of-hyatt': 'World of Hyatt',
  bonvoy: 'Marriott Bonvoy', ihg: 'IHG One Rewards', wyndham: 'Wyndham Rewards',
  'choice-privileges': 'Choice Privileges', 'hilton-honors': 'Hilton Honors', 'leaders-club': 'Leaders Club',
};

const dataset = [
  {
    program: 'ultimate-rewards', product: 'chase-sapphire-preferred', source: chase, increment: 1000,
    delay: 'Most transfers complete by the next business day. Allow up to seven business days.',
    rows: [['world-of-hyatt', 3, 4], ...'aer-lingus aeroplan flying-blue british-airways iberia jetblue singapore southwest united virgin-atlantic bonvoy ihg wyndham'.split(' ')],
  },
  {
    program: 'membership-rewards', product: 'amex-everyday', source: amex, sourceDirectory: amexDirectory, increment: null,
    rows: ['aeroplan', 'ana', 'aer-lingus', 'flying-blue', 'lifemiles', 'british-airways', 'delta', 'iberia',
      'qantas', 'qatar', 'singapore', 'virgin-atlantic', ['aeromexico', 8, 5], ['jetblue', 4, 5], ['cathay', 4, 5],
      ['emirates', 4, 5], 'choice-privileges', ['hilton-honors', 2, 1], 'bonvoy', ['leaders-club', 1, 4]],
  },
  {
    program: 'wells-fargo-rewards', product: 'wells-fargo-autograph', source: 'https://www.wellsfargo.com/rewards/',
    sourceDirectory: wells, increment: null,
    rows: [...'aer-lingus flying-blue lifemiles british-airways cathay iberia jetblue virgin-atlantic'.split(' '),
      ['choice-privileges', 2, 1], ['wyndham', 2, 1]],
  },
  {
    program: 'bonvoy', product: 'marriott-bonvoy-boundless', source: marriott, increment: null,
    rows: 'aegean aer-lingus aeromexico aeroplan air-china flying-blue koru aadvantage ana atmos lifemiles british-airways cathay china-southern copa delta emirates ethiopian etihad frontier hainan iberia jal latam latam-brazil qantas qatar saudia singapore southwest tap thai turkish united virgin-atlantic virgin-australia vueling'
      .split(' ').map(id => [id, 1, id === 'koru' ? 200 : 3]),
  },
];

export const coverage = [
  ...dataset.map(({ program, product, source, sourceDirectory }) => ({
    program, product, source, sourceDirectory: sourceDirectory ?? source,
    checkedAt, accountDependent: true,
  })),
  { program: 'cashback-cents', product: 'costco-anywhere-visa', note: 'Cashback certificate. No direct transfer partners.' },
];

export function partners(program, product, asOf) {
  const now = typeof asOf === 'string' ? Date.parse(asOf) : NaN;
  if (!Number.isFinite(now) || !asOf.endsWith('Z')) throw new TypeError('Use a UTC date.');
  if (now < Date.parse(checkedAt)) return [];
  const data = dataset.find(row => row.program === program && row.product === product);
  if (!data) return [];
  return data.rows.map(row => {
    const [destination, numerator, denominator] = typeof row === 'string' ? [row, 1, 1] : row;
    const stale = now - Date.parse(checkedAt) > 45 * 86400000;
    return validateRecord('Partner', {
      version: 1, sourceProgram: program, productId: product, destination, label: names[destination],
      ratio: { numerator, denominator }, increment: data.increment, limits: null,
      estimatedDelay: data.delay ?? null, effectiveFrom: checkedAt, effectiveUntil: null, registration: null,
      eligibility: 'Confirm the ratio, minimum and eligibility in your account before transferring.',
      sourceUrl: data.source, directoryUrl: data.sourceDirectory ?? data.source, checkedAt,
      needsVerification: stale || data.increment === null,
    });
  });
}
