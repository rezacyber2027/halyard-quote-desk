// Run with: node test/parser.test.js
'use strict';
const assert = require('assert');
const { parseQuoteEmail } = require('../public/parser.js');

const REF = new Date(2026, 11, 1); // Tue, Dec 1, 2026
let passed = 0, failed = 0;

function check(name, email, expected) {
  const got = parseQuoteEmail(email, REF);
  try {
    for (const k of Object.keys(expected)) assert.strictEqual(got[k], expected[k], k);
    passed++;
  } catch (e) {
    failed++;
    console.log('FAIL: ' + name + ' [' + e.message + ']\n  expected ' + JSON.stringify(expected) + '\n  got      ' + JSON.stringify(got));
  }
}

check('labeled fields', `Hi team,
Pickup: Dallas, TX 75201
Delivery: Atlanta, GA 30301
Weight: 42,000 lbs
Pickup date: 12/5
Thanks, Mike`, {
  pickup: 'Dallas, TX 75201', delivery: 'Atlanta, GA 30301', weight: '42,000 lb', pickupDate: 'Sat, Dec 5, 2026'
});

check('inline route in sentence', `hey can you quote a dry van from Memphis, TN to Columbus, OH? about 38k lbs, ready Thursday. thx`, {
  pickup: 'Memphis, TN', delivery: 'Columbus, OH', weight: '38,000 lb', pickupDate: 'Thu, Dec 3, 2026 (email said “Thursday”)'
});

check('outlook header + subject route, missing date', `From: Jane Ortiz <jane@acmefoods.com>
Sent: Monday, November 30, 2026 4:12 PM
To: quotes@halyardfreight.com
Subject: RE: Rate request Chicago, IL - Denver, CO

Need a reefer rate. 18 pallets, 1,100 lbs each.
Let me know by Friday.`, {
  pickup: 'Chicago, IL', delivery: 'Denver, CO', weight: '19,800 lb (18 pallets × 1,100 lb)', pickupDate: null
});

check('multi-line addresses', `Shipper:
Acme Steel
400 Mill Rd
Gary, IN 46402

Consignee:
Big Build Supply
88 Commerce Dr
Louisville, KY 40202

PU 12/8 8am-2pm, deliver 12/9
Gross wt: 44000`, {
  pickup: 'Acme Steel, 400 Mill Rd, Gary, IN 46402', delivery: 'Big Build Supply, 88 Commerce Dr, Louisville, KY 40202',
  weight: '44,000 lb', pickupDate: 'Tue, Dec 8, 2026'
});

check('nothing about weight or delivery', `Need a truck picking up in Phoenix, AZ tomorrow. Delivery TBD.`, {
  pickup: 'Phoenix, AZ', delivery: null, weight: null, pickupDate: 'Wed, Dec 2, 2026 (email said “tomorrow”)'
});

check('delivery date not taken as pickup date', `Origin: Reno NV
Destination: Boise ID
Deliver by Dec 10. Picks up Dec 7th.
Weight approx 20k`, {
  pickup: 'Reno NV', delivery: 'Boise ID', weight: '20,000 lb', pickupDate: 'Mon, Dec 7, 2026'
});

check('kg and month-name date', `Shipping from Laredo, TX to Monterrey area, loading Jan 4 2027. 18,000 kg on 20 pallets.`, {
  pickup: 'Laredo, TX', weight: '18,000 kg (39,683 lb)', pickupDate: 'Mon, Jan 4, 2027'
});

check('empty email', ``, { pickup: null, delivery: null, weight: null, pickupDate: null });

check('quoted older thread ignored', `Can you redo this one for next week?

> Pickup: Old City, OH
> Weight: 10,000 lbs`, { pickup: null, weight: null, pickupDate: null });

check('ASAP + bare cities', `URGENT load from Savannah to Charlotte, 40-42k lbs, needs to pick up ASAP`, {
  pickup: 'Savannah', delivery: 'Charlotte', weight: '40,000–42,000 lb', pickupDate: 'ASAP'
});

check('weight in tons, ISO date', `Lane: Houston, TX -> New Orleans, LA
Ship date: 2026-12-14
22 tons steel coils`, {
  pickup: 'Houston, TX', delivery: 'New Orleans, LA', weight: '22 tons (44,000 lb)', pickupDate: 'Mon, Dec 14, 2026'
});

check('quote-by date and pallet count are not pickup dates', `Please send rate by 12/3.
Picking up in Tulsa, OK, dropping in Wichita, KS. 10 pallets.`, {
  pickup: 'Tulsa, OK', delivery: 'Wichita, KS', weight: null, pickupDate: null
});


check('date inside pickup line', `PU: Fort Worth, TX on 12/11 @ 0800
DEL: El Paso, TX
WT: 31,500#`, {
  pickup: 'Fort Worth, TX', delivery: 'El Paso, TX', weight: '31,500 lb', pickupDate: 'Fri, Dec 11, 2026'
});

check('body From/To labels without email header', `From: Sacramento CA
To: Portland OR
45000 lbs, ready Monday`, {
  pickup: 'Sacramento CA', delivery: 'Portland OR', weight: '45,000 lb', pickupDate: 'Mon, Dec 7, 2026 (email said “Monday”)'
});

check('all caps shouting', `NEED TRUCK SPRINGFIELD, MO TO KANSAS CITY, KS. PICKUP 12/4. 12K LBS`, {
  pickup: 'SPRINGFIELD, MO', delivery: 'KANSAS CITY, KS', weight: '12,000 lb', pickupDate: 'Fri, Dec 4, 2026'
});

check('pickup date TBD stays missing', `Pickup: Omaha, NE
Delivery: Des Moines, IA
Pickup date: TBD
Weight: 15,000 lbs`, { pickupDate: null, pickup: 'Omaha, NE' });

console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
