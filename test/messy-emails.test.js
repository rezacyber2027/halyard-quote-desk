// Messy quote-request emails: details in an unusual order, shorthand, lowercase,
// and weights or dates the shipper doesn't know yet.
// Run with:  node --test
// A field the email doesn't state must come back as null, which the desk shows as "Missing".
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { parseQuoteEmail } = require('../public/parser.js');

const REF = new Date(2026, 11, 1); // Tue, Dec 1, 2026: "today" for every test

function read(email) {
  return parseQuoteEmail(email, REF);
}

test('weight per pallet first, pickup keyword right before the city', () => {
  assert.deepStrictEqual(read(
    `1,200 lbs per pallet, 16 pallets. Pickup Omaha, NE 12/3, deliver Lincoln, NE`
  ), {
    pickup: 'Omaha, NE',
    delivery: 'Lincoln, NE',
    weight: '19,200 lb (16 pallets × 1,200 lb)',
    pickupDate: 'Thu, Dec 3, 2026'
  });
});

test('PU / del shorthand with a phone number that is not a date', () => {
  assert.deepStrictEqual(read(
    `Call me 214-555-0199. PU Fort Smith, AR 12/4, del Little Rock, AR. 15000#`
  ), {
    pickup: 'Fort Smith, AR',
    delivery: 'Little Rock, AR',
    weight: '15,000 lb',
    pickupDate: 'Fri, Dec 4, 2026'
  });
});

test('Origin / Destination without colons, weight the shipper does not know yet', () => {
  assert.deepStrictEqual(read(
    `Origin Denver, CO / Destination Salt Lake City, UT. Ready 12/8. Weight: still waiting on the shipper`
  ), {
    pickup: 'Denver, CO',
    delivery: 'Salt Lake City, UT',
    weight: null,
    pickupDate: 'Tue, Dec 8, 2026'
  });
});

test('all lowercase cities and state codes', () => {
  assert.deepStrictEqual(read(
    `need a quote from austin tx to houston tx, 22k lbs, pickup friday`
  ), {
    pickup: 'austin tx',
    delivery: 'houston tx',
    weight: '22,000 lb',
    pickupDate: 'Fri, Dec 4, 2026 (email said “friday”)'
  });
});

test('pickup window given as a date range, city after the date', () => {
  assert.deepStrictEqual(read(
    `Load ready 12/8-12/9 in Wichita, KS, deliver to Topeka, KS. 9,500 lbs`
  ), {
    pickup: 'Wichita, KS',
    delivery: 'Topeka, KS',
    weight: '9,500 lb',
    pickupDate: 'Tue, Dec 8, 2026 to Wed, Dec 9, 2026'
  });
});

test('weight written as a range in words', () => {
  assert.deepStrictEqual(read(
    `From Albany, NY to Buffalo, NY. Weight somewhere between 20 and 24 thousand lbs. Pickup 12/8`
  ), {
    pickup: 'Albany, NY',
    delivery: 'Buffalo, NY',
    weight: '20,000–24,000 lb',
    pickupDate: 'Tue, Dec 8, 2026'
  });
});

test('delivery stated before pickup, weight not known yet', () => {
  assert.deepStrictEqual(read(
    `Delivering to Atlanta, GA on 12/12. It picks up in Birmingham, AL on 12/10. Weight not known yet, shipper will confirm.`
  ), {
    pickup: 'Birmingham, AL',
    delivery: 'Atlanta, GA',
    weight: null,
    pickupDate: 'Thu, Dec 10, 2026'
  });
});

test('labels in reverse order, weight label with no number', () => {
  assert.deepStrictEqual(read(
    `Deliver to: Columbus, OH\nPick up from: Pittsburgh, PA\nPU date: 12/15\nWeight: don't know yet`
  ), {
    pickup: 'Pittsburgh, PA',
    delivery: 'Columbus, OH',
    weight: null,
    pickupDate: 'Tue, Dec 15, 2026'
  });
});

test('a date with no pickup word is not guessed to be the pickup date', () => {
  assert.deepStrictEqual(read(
    `40,000 lbs / 12/11 / Fresno, CA -> Reno, NV`
  ), {
    pickup: 'Fresno, CA',
    delivery: 'Reno, NV',
    weight: '40,000 lb',
    pickupDate: null
  });
});

test('days named before the route, places in the next sentence', () => {
  assert.deepStrictEqual(read(
    `Pickup Monday, deliver Wednesday. Dallas, TX to Waco, TX. Weight TBD`
  ), {
    pickup: 'Dallas, TX',
    delivery: 'Waco, TX',
    weight: null,
    pickupDate: 'Mon, Dec 7, 2026 (email said “Monday”)'
  });
});

test('abbreviated city names with periods', () => {
  assert.deepStrictEqual(read(
    `Pickup St. Louis, MO 12/9, deliver Ft. Worth, TX. 20k lbs`
  ), {
    pickup: 'St. Louis, MO',
    delivery: 'Ft. Worth, TX',
    weight: '20,000 lb',
    pickupDate: 'Wed, Dec 9, 2026'
  });
});

test('ZIP codes only, delivery named before pickup, weight TBD', () => {
  const got = read(
    `Need a reefer to 75201 from 43215. Earliest pickup Nov 14, weight TBD, about 10 pallets.`
  );
  assert.strictEqual(got.pickup, '43215');
  assert.strictEqual(got.delivery, '75201');
  assert.strictEqual(got.weight, null); // "TBD" and a pallet count are not a weight
  // "Nov 14" with no year is already past on Dec 1, 2026, so it shows as Missing instead of a guessed year.
  assert.strictEqual(got.pickupDate, null);
});

test('a pickup date that has already passed shows Missing, an open window does not', () => {
  assert.strictEqual(read(`PU Dallas, TX 11/28, del Waco, TX. 12k lbs`).pickupDate, null);
  assert.strictEqual(read(`Pickup date: 2026-10-05\nPickup: Dallas, TX`).pickupDate, null);
  assert.strictEqual(read(`Load ready 11/30-12/2 in Gary, IN, deliver to Joliet, IL`).pickupDate,
    'Mon, Nov 30, 2026 to Wed, Dec 2, 2026');
  assert.strictEqual(read(`Pickup Omaha, NE today, deliver Lincoln, NE`).pickupDate,
    'Tue, Dec 1, 2026 (email said “today”)');
});

test('lowercase words that are not places stay Missing', () => {
  assert.deepStrictEqual(read(
    `hey can you get a rate from me to you by friday? not sure on the lanes or weight yet`
  ), {
    pickup: null,
    delivery: null,
    weight: null,
    pickupDate: null
  });
});
