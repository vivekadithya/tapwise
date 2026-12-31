/**
 * Shared dependency seams, intentionally behavior-free. All screen mounts receive
 * a root element and injected services, and return a dispose function.
 * @typedef {{now:()=>string}} Clock
 * @typedef {{read:Function, change:Function, backup:Function, restore:Function, erase:Function, revision:Function}} Repository
 * @typedef {{navigate:Function, repository:Repository, clock:Clock, calculators:object, adapters:object}} ScreenServices
 * @callback Mount
 * @param {HTMLElement} root
 * @param {ScreenServices} services
 * @returns {()=>void}
 * @typedef {{catalog:Function, openStore:Function, evaluateOffers:Function, rank:Function, resolveStore:Function, makeSnapshot:Function, discover:Function, importPersonal:Function, recordPurchase:Function, partners:Function, matchProperty:Function, quoteTransfer:Function, readBonuses:Function, evaluateAlerts:Function}} FeatureEntrypoints
 */
export {};
