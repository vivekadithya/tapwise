import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveStore, currentPosition } from '../../src/places/index.mjs';

const cvs = { storeId: 'cvs-main', label: 'CVS Main', merchantId: 'cvs', aliases: ['CVS Pharmacy'],
  category: 'drugstore', coordinates: { latitude: 34, longitude: -118 } };
const nested = { ...cvs, storeId: 'cvs-target', label: 'CVS inside Target', nested: true,
  coordinates: { latitude: 34.0003, longitude: -118 } };
const stores = [nested, cvs];

test('search keeps same-chain branches distinct and handles aliases and categories offline', () => {
  assert.equal(resolveStore({ text: 'CVS' }, stores).status, 'choice');
  assert.equal(resolveStore({ text: 'Target' }, stores).status, 'choice');
  assert.deepEqual(resolveStore({ text: 'cvś pharmacy' }, [cvs]), { status: 'match', branches: [cvs] });
  assert.equal(resolveStore({ category: 'drugstore' }, stores).branches.length, 2);
  assert.equal(resolveStore({ text: 'unrelated' }, stores).status, 'none');
});

test('nearby lookup ranks branches by distance and preserves choices inside the uncertainty radius', () => {
  const position = { latitude: 34, longitude: -118, accuracy: 50 };
  assert.deepEqual(resolveStore({ position }, stores), { status: 'choice', branches: [cvs, nested] });
  assert.equal(resolveStore({ position: { latitude: 40, longitude: -118, accuracy: 50 } }, stores).status, 'none');
  assert.equal(resolveStore({ text: 'Main', position: { latitude: 190, longitude: 0 } }, stores).status, 'match');
});

test('denied location is surfaced as a recoverable error', async () => {
  await assert.rejects(currentPosition({ getCurrentPosition(success, deny) { deny(); } }), /Search by store/);
});
