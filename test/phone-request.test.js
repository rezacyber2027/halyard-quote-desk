// The "Shipper phoned instead?" form: what it accepts, every error it shows,
// how phone requests are kept in the saved queue, and the double-tap guard.
// Run with:  node --test
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { checkPhoneRequest, cleanQueueItem, findRecentDuplicate, TRAILER_TYPES } = require('../public/parser.js');

const REF = new Date(2026, 11, 1); // Tue, Dec 1, 2026
const ok = (values) => checkPhoneRequest(Object.assign({ pickupZip: '43215', deliveryZip: '75201', pickupDate: '', trailer: '' }, values), REF);

// ---------- Accepted requests ----------

test('a full phone request becomes queue fields, weight left Missing', () => {
  assert.deepStrictEqual(
    checkPhoneRequest({ pickupZip: '43215', deliveryZip: ' 75201 ', pickupDate: '2026-12-18', trailer: 'Reefer' }, REF),
    {
      ok: true,
      errors: {},
      fields: { pickup: '43215', delivery: '75201', weight: null, pickupDate: 'Fri, Dec 18, 2026', trailer: 'Reefer' }
    }
  );
});

test('pickup date and trailer are optional and come back null (shown as Missing / not shown)', () => {
  assert.deepStrictEqual(ok({}).fields, { pickup: '43215', delivery: '75201', weight: null, pickupDate: null, trailer: null });
});

test('ZIP+4 is accepted with a dash, a space or no separator, and stored as 12345-6789', () => {
  assert.strictEqual(ok({ pickupZip: '43215-1234' }).fields.pickup, '43215-1234');
  assert.strictEqual(ok({ pickupZip: '43215 1234' }).fields.pickup, '43215-1234');
  assert.strictEqual(ok({ pickupZip: '432151234' }).fields.pickup, '43215-1234');
  assert.strictEqual(ok({ deliveryZip: '  75201  ' }).fields.delivery, '75201');
});

test('a date typed as month/day/year (phones without a calendar) is accepted', () => {
  assert.strictEqual(ok({ pickupDate: '12/18/2026' }).fields.pickupDate, 'Fri, Dec 18, 2026');
  assert.strictEqual(ok({ pickupDate: '1/4/2027' }).fields.pickupDate, 'Mon, Jan 4, 2027');
});

test('today is an allowed pickup date, and so is exactly one year ahead', () => {
  assert.strictEqual(ok({ pickupDate: '2026-12-01' }).fields.pickupDate, 'Tue, Dec 1, 2026');
  assert.strictEqual(ok({ pickupDate: '2027-12-01' }).fields.pickupDate, 'Wed, Dec 1, 2027');
});

test('a late-evening "now" still counts the whole day as today', () => {
  const lateEvening = new Date(2026, 11, 1, 23, 59);
  assert.strictEqual(checkPhoneRequest({ pickupZip: '43215', deliveryZip: '75201', pickupDate: '2026-12-01' }, lateEvening).ok, true);
});

test('trailer type matches the list without caring about capitals', () => {
  assert.strictEqual(ok({ trailer: 'reefer' }).fields.trailer, 'Reefer');
  assert.strictEqual(ok({ trailer: ' STEP DECK ' }).fields.trailer, 'Step deck');
});

// ---------- Errors ----------

test('an empty pickup ZIP code shows an error and adds nothing', () => {
  const r = ok({ pickupZip: '' });
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.fields, null);
  assert.deepStrictEqual(r.errors, { pickupZip: 'Enter the pickup ZIP code.' });
});

test('an empty delivery ZIP code (even just spaces) shows an error and adds nothing', () => {
  const r = ok({ deliveryZip: '   ' });
  assert.strictEqual(r.ok, false);
  assert.deepStrictEqual(r.errors, { deliveryZip: 'Enter the delivery ZIP code.' });
});

test('both ZIP codes empty: two errors at once', () => {
  assert.deepStrictEqual(checkPhoneRequest({}, REF).errors, {
    pickupZip: 'Enter the pickup ZIP code.',
    deliveryZip: 'Enter the delivery ZIP code.'
  });
});

test('ZIP codes that are not 5 digits are refused with an example', () => {
  for (const bad of ['4321', '432155', 'Dallas', '43a15', '43215-12', '43215-', 'OH 43215', '75201-12345']) {
    assert.strictEqual(ok({ pickupZip: bad }).errors.pickupZip, 'Pickup ZIP code must be 5 digits, like 43215.', bad);
  }
  assert.strictEqual(ok({ deliveryZip: 'TX' }).errors.deliveryZip, 'Delivery ZIP code must be 5 digits, like 75201.');
});

test('00000 is refused as not a real ZIP code', () => {
  assert.strictEqual(ok({ pickupZip: '00000' }).errors.pickupZip,
    '00000 is not a real ZIP code. Check the pickup ZIP code with the shipper.');
});

test('the same ZIP code for pickup and delivery is refused (also when one has +4)', () => {
  const msg = 'The delivery ZIP code is the same as the pickup ZIP code. Check it with the shipper.';
  assert.deepStrictEqual(ok({ deliveryZip: '43215' }).errors, { deliveryZip: msg });
  assert.deepStrictEqual(ok({ pickupZip: '43215-1234', deliveryZip: '43215' }).errors, { deliveryZip: msg });
});

test('a pickup date that has already passed is refused', () => {
  assert.strictEqual(ok({ pickupDate: '2026-11-30' }).errors.pickupDate,
    'That pickup date has already passed. Choose today or later, or leave it blank.');
  assert.match(ok({ pickupDate: '11/13/2026' }).errors.pickupDate, /already passed/);
});

test('a pickup date more than a year away is refused (usually a wrong year)', () => {
  assert.strictEqual(ok({ pickupDate: '2027-12-02' }).errors.pickupDate,
    'That pickup date is more than a year away. Check the year with the shipper.');
  assert.match(ok({ pickupDate: '2062-12-18' }).errors.pickupDate, /more than a year away/);
});

test('dates that do not exist or cannot be read are refused', () => {
  const msg = 'Enter the pickup date as month/day/year, or leave it blank.';
  for (const bad of ['2026-02-30', '2026-13-01', '13/01/2026', '12/32/2026', 'next Friday', '12-18-2026', '2026/12/18']) {
    assert.strictEqual(ok({ pickupDate: bad }).errors.pickupDate, msg, bad);
  }
});

test('a trailer type that is not on the list is refused', () => {
  assert.strictEqual(ok({ trailer: 'Tanker' }).errors.trailer, 'Choose a trailer type from the list, or Not sure yet.');
});

test('several problems at once are all reported together', () => {
  const r = checkPhoneRequest({ pickupZip: '', deliveryZip: '7520', pickupDate: '2026-01-01', trailer: 'Boat' }, REF);
  assert.deepStrictEqual(Object.keys(r.errors).sort(), ['deliveryZip', 'pickupDate', 'pickupZip', 'trailer']);
  assert.strictEqual(r.fields, null);
});

test('values that are not text (or no values at all) count as blank, never crash', () => {
  assert.deepStrictEqual(Object.keys(checkPhoneRequest(null, REF).errors).sort(), ['deliveryZip', 'pickupZip']);
  assert.deepStrictEqual(Object.keys(checkPhoneRequest({ pickupZip: 43215, deliveryZip: ['75201'] }, REF).errors).sort(),
    ['deliveryZip', 'pickupZip']);
  assert.strictEqual(checkPhoneRequest({ pickupZip: '43215', deliveryZip: '75201', pickupDate: 20261218, trailer: {} }, REF).ok, true);
});

// ---------- Saved queue ----------

test('a saved phone request keeps its source and trailer when the queue is loaded', () => {
  assert.deepStrictEqual(cleanQueueItem({
    id: 'a1', addedAt: '2026-12-01T16:00:00.000Z', email: '', source: 'phone',
    pickup: '43215', delivery: '75201', weight: null, pickupDate: 'Fri, Dec 18, 2026', trailer: 'Reefer'
  }), {
    id: 'a1', addedAt: '2026-12-01T16:00:00.000Z', email: '', source: 'phone',
    pickup: '43215', delivery: '75201', weight: null, pickupDate: 'Fri, Dec 18, 2026', trailer: 'Reefer'
  });
});

test('older email requests load exactly as before (no source or trailer added)', () => {
  assert.deepStrictEqual(cleanQueueItem({
    id: 'b2', addedAt: '2026-12-01T15:00:00.000Z', email: 'PU Dallas', pickup: 'Dallas, TX', delivery: '', weight: '  ', pickupDate: null
  }), { id: 'b2', addedAt: '2026-12-01T15:00:00.000Z', email: 'PU Dallas', pickup: 'Dallas, TX', delivery: null, weight: null, pickupDate: null });
});

test('damaged saved items are skipped or tidied, never shown broken', () => {
  for (const bad of [null, undefined, 'text', 42, [], ['a'], {}, { id: 7 }, { id: '' }]) {
    assert.strictEqual(cleanQueueItem(bad), null, JSON.stringify(bad));
  }
  assert.deepStrictEqual(cleanQueueItem({ id: 'c3', source: 'fax', trailer: 5, pickup: 9, extra: 'x' }),
    { id: 'c3', addedAt: '', email: '', pickup: null, delivery: null, weight: null, pickupDate: null });
});

// ---------- Double tap ----------

const NOW = new Date('2026-12-01T16:00:00.000Z');
const fields = { pickup: '43215', delivery: '75201', weight: null, pickupDate: 'Fri, Dec 18, 2026', trailer: 'Reefer' };
const phoneItem = (minutesAgo, extra) => Object.assign({
  id: 'p' + minutesAgo, source: 'phone', email: '',
  addedAt: new Date(NOW.getTime() - minutesAgo * 60000).toISOString(),
  pickup: '43215', delivery: '75201', weight: null, pickupDate: 'Fri, Dec 18, 2026', trailer: 'Reefer'
}, extra);

test('the same phone request added again within 10 minutes is caught', () => {
  assert.strictEqual(findRecentDuplicate([phoneItem(2)], fields, NOW).id, 'p2');
});

test('the same request after 10 minutes, or with any detail different, is not a duplicate', () => {
  assert.strictEqual(findRecentDuplicate([phoneItem(11)], fields, NOW), null);
  assert.strictEqual(findRecentDuplicate([phoneItem(2, { trailer: 'Flatbed' })], fields, NOW), null);
  assert.strictEqual(findRecentDuplicate([phoneItem(2, { pickupDate: null })], fields, NOW), null);
  assert.strictEqual(findRecentDuplicate([phoneItem(2, { delivery: '75202' })], fields, NOW), null);
});

test('an email request with the same details is not treated as a phone duplicate', () => {
  assert.strictEqual(findRecentDuplicate([phoneItem(1, { source: undefined, email: 'Need a reefer…' })], fields, NOW), null);
});

test('blank date and trailer still match each other, and a broken queue never crashes', () => {
  const blank = { pickup: '43215', delivery: '75201', weight: null, pickupDate: null, trailer: null };
  assert.strictEqual(findRecentDuplicate([phoneItem(1, { pickupDate: null, trailer: undefined })], blank, NOW).id, 'p1');
  assert.strictEqual(findRecentDuplicate(null, blank, NOW), null);
  assert.strictEqual(findRecentDuplicate([null, phoneItem(1, { addedAt: 'not a date' })], fields, NOW), null);
});

// ---------- The page matches the rules ----------

test('the trailer list on the page offers exactly the trailer types the check accepts', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
  const select = html.match(/<select id="pf-trailer"[\s\S]*?<\/select>/)[0];
  const options = [...select.matchAll(/<option(?: value="([^"]*)")?>([^<]*)<\/option>/g)].map((m) => m[1] !== undefined ? m[1] : m[2]);
  assert.deepStrictEqual(options, [''].concat(TRAILER_TYPES));
});

test('every field the check can complain about has a place on the page to show the message', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
  for (const name of ['pickupZip', 'deliveryZip', 'pickupDate', 'trailer']) {
    assert.match(html, new RegExp('id="pf-' + name + '-error"'), name);
    assert.match(html, new RegExp('name="' + name + '"'), name);
  }
});
