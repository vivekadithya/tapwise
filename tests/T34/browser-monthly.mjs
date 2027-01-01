import { mount } from '../../src/monthly-rewards/index.mjs';
import { catalog } from '../../src/catalog/index.mjs';
const shopperId = 'demo';
const transaction = {version:1,transactionId:'one',shopperId,connectionId:'sample',accountId:'sample',cardId:'card',postedDate:'2027-01-12',amountCents:10000,currency:'USD',merchantName:'Demo Store',category:null,categoryConfirmed:false};
const snapshot = {version:1,shopperId,transactions:[transaction]};
export async function run(root) {
 const styles = document.createElement('link'); styles.rel='stylesheet'; styles.href='/src/checkout/checkout.css'; document.head.append(styles);
 const dispose = mount(root,{shopperId,clock:{now:()=> '2027-01-20T00:00:00Z'},catalog,repository:{read:async()=>({state:{profile:{cards:[{shopperId,cardId:'card',productId:'amex-everyday'}]}}})}});
 await new Promise(resolve => setTimeout(resolve,50));
 const buttons = [...root.querySelectorAll('button')], text = root.querySelector('textarea');
 text.value = JSON.stringify(snapshot); buttons.find(b=>b.textContent === 'Load snapshot').click(); buttons.find(b=>b.textContent === 'Calculate').click();
 if (!root.textContent.includes('Membership Rewards: 100 points')) throw new Error('Expected base estimate');
 text.value = JSON.stringify({...snapshot,shopperId:'different'}); buttons.find(b=>b.textContent === 'Load snapshot').click();
 if (!root.textContent.includes('different shopper') || root.textContent.includes('100 points')) throw new Error('Mismatch must clear previous report');
 text.value = JSON.stringify(snapshot); buttons.find(b=>b.textContent === 'Load snapshot').click(); buttons.find(b=>b.textContent === 'Calculate').click();
 if (!root.textContent.includes('Membership Rewards: 100 points')) throw new Error('Expected recovery after invalid snapshot');
 const find = name => [...root.querySelectorAll('button')].find(b => b.textContent === name);
 const disclosure = [...root.querySelectorAll('details')].find(d => d.querySelector('summary').textContent.startsWith('Record user-reported')); disclosure.open = true;
 const selects = disclosure.querySelectorAll('select'); selects[0].value = 'cashback-cents';
 const fields = disclosure.querySelectorAll('input'); fields[0].value = '120'; fields[1].value = '2027-01-20'; fields[2].value = 'Issuer statement';
 find('Show reported credit').click();
 if (!disclosure.textContent.includes('User-reported credit for 2027-01: Cash back · 120 cents') || !disclosure.textContent.includes('Not verified by TapWise')) throw new Error('The issuer credit must be shown separately and unverified');
 if (!root.textContent.includes('Membership Rewards: 100 points')) throw new Error('Credit must not alter the estimated total');
 find('Try synthetic demo').click();
 if (!root.textContent.includes('Synthetic demo loaded: this is not your transaction data.') || !root.textContent.includes('Synthetic demo: estimated base earnings') || !root.textContent.includes('Membership Rewards: 100 points')) throw new Error('Demo must be clearly identified and calculate immediately');
 if (disclosure.textContent.includes('User-reported credit for')) throw new Error('Demo must clear personal reported credit');
 // Retain synthetic screen for screenshot until the fixture host is closed.
 return dispose;
}
