// The "Copy follow-up" note on a queue item asks the shipper for exactly what is missing.
// Run with:  node --test
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { followUpNote, parseQuoteEmail } = require('../public/parser.js');

test('asks for the one missing fact and names the route', () => {
  assert.strictEqual(
    followUpNote({ pickup: 'Dallas, TX', delivery: 'Atlanta, GA', weight: null, pickupDate: 'Mon, Dec 7, 2026' }),
    'Hi,\n\nThanks for your quote request from Dallas, TX to Atlanta, GA. ' +
    'To quote this load we still need the weight. Could you send that over?\n\nThanks,\nHalyard Freight'
  );
});

test('lists several missing facts in plain English', () => {
  assert.strictEqual(
    followUpNote({ pickup: 'Gary, IN', delivery: '', weight: null, pickupDate: '  ' }),
    'Hi,\n\nThanks for your quote request from Gary, IN. ' +
    'To quote this load we still need the delivery location, the weight and the pickup date. ' +
    'Could you send those over?\n\nThanks,\nHalyard Freight'
  );
});

test('everything missing: no route, all four facts', () => {
  assert.match(followUpNote({}), /still need the pickup location, the delivery location, the weight and the pickup date\./);
  assert.doesNotMatch(followUpNote({}), / from | to [A-Z]/);
});

test('nothing missing means no note', () => {
  assert.strictEqual(
    followUpNote({ pickup: 'Reno, NV', delivery: 'Boise, ID', weight: '20,000 lb', pickupDate: 'Mon, Dec 7, 2026' }),
    null
  );
});

test('works on what the desk reads from a real messy email', () => {
  const read = parseQuoteEmail(
    'Need a reefer to 75201 from 43215. Earliest pickup Nov 14, weight TBD, about 10 pallets.',
    new Date(2026, 11, 1)
  );
  assert.match(followUpNote(read), /from 43215 to 75201\. To quote this load we still need the weight and the pickup date\./);
});
