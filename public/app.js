// Halyard Freight quote desk: page logic.
// The queue lives in this browser's localStorage. If the browser blocks storage,
// the desk keeps working for this tab and says so on the page.
(function () {
  'use strict';

  var STORAGE_KEY = 'halyardFreight.quoteQueue.v1';
  var FIELDS = ['pickup', 'delivery', 'weight', 'pickupDate'];
  var LABELS = { pickup: 'Pickup', delivery: 'Delivery', weight: 'Weight', pickupDate: 'Pickup date' };
  var MAX_EMAIL_CHARS = 20000;

  var SAMPLES = [
    'From: Dana Whitfield <dana@lonestarpackaging.example>\n' +
    'Sent: Monday, November 30, 2026 3:41 PM\n' +
    'To: quotes@halyardfreight.example\n' +
    'Subject: RE: rate needed Dallas to Atlanta\n\n' +
    'Hi guys,\n\nNeed a dry van for this one:\n\n' +
    'Pickup: Lone Star Packaging, 1200 Industrial Blvd, Dallas, TX 75207\n' +
    'Delivery: Peach State Grocers DC, Atlanta, GA 30336\n' +
    '22 pallets, 41,500 lbs\nPU date 12/7, FCFS 7am-3pm. Deliver 12/9.\n\nThanks!\nDana',

    'hey can u quote me a reefer from Fresno, CA to Phoenix, AZ? its about 38k lbs of produce. ' +
    'ready to load thursday morning. need temp at 34F. thx -Marco',

    'Subject: FW: Load\n\nPicking up in Gary, IN going to Louisville, KY. 18 pallets.\n' +
    'Let me know rate by EOD.'
  ];

  var $ = function (id) { return document.getElementById(id); };
  var emailEl = $('email');
  var form = $('details');
  var addBtn = $('add-btn');
  var queueEl = $('queue');

  // ---------- Storage ----------
  var storage = null;
  var storageState = 'ok'; // ok | blocked | savefail | corrupt
  var queue = [];
  var hasRead = false;

  function initStorage() {
    try {
      var s = window.localStorage;
      var probe = '__halyard_probe__';
      s.setItem(probe, '1');
      s.removeItem(probe);
      storage = s;
    } catch (e) {
      storage = null;
      storageState = 'blocked';
    }
  }

  // Shared with the tests: see cleanQueueItem in parser.js.
  function cleanItem(x) { return window.HalyardParser.cleanQueueItem(x); }

  function loadQueue() {
    if (!storage) return [];
    var raw;
    try { raw = storage.getItem(STORAGE_KEY); } catch (e) { storageState = 'blocked'; storage = null; return []; }
    if (!raw) return [];
    try {
      var data = JSON.parse(raw);
      if (!Array.isArray(data)) throw new Error('not a list');
      return data.map(cleanItem).filter(Boolean);
    } catch (e) {
      // Keep the unreadable copy aside instead of overwriting it, and start a fresh queue.
      try { storage.setItem(STORAGE_KEY + '.unreadable.' + Date.now(), raw); } catch (_) { /* ignore */ }
      storageState = 'corrupt';
      return [];
    }
  }

  function saveQueue() {
    if (!storage) { renderStorage(); return false; }
    try {
      storage.setItem(STORAGE_KEY, JSON.stringify(queue));
      if (storageState === 'savefail') storageState = 'ok';
      renderStorage();
      return true;
    } catch (e) {
      storageState = 'savefail';
      renderStorage();
      return false;
    }
  }

  function renderStorage() {
    var banner = $('storage-banner');
    var status = $('storage-status');
    var msg = '';
    if (storageState === 'blocked') {
      msg = 'This browser is blocking storage, so the queue can’t be saved. It will work in this tab, but the queue is lost when you reload or close it. Allow site data for localhost (or leave private browsing) to keep it.';
      status.textContent = 'Not saving';
      status.className = 'storage-status warn';
    } else if (storageState === 'savefail') {
      msg = 'The browser refused to save the latest change (storage may be full or blocked). It’s still on this page, but may be gone after a reload.';
      status.textContent = 'Last save failed';
      status.className = 'storage-status warn';
    } else if (storageState === 'corrupt') {
      msg = 'The saved queue in this browser couldn’t be read, so the desk started a fresh queue. The old data was set aside, not deleted.';
      status.textContent = 'Saved in this browser';
      status.className = 'storage-status ok';
    } else {
      status.textContent = 'Saved in this browser';
      status.className = 'storage-status ok';
    }
    banner.textContent = msg;
    banner.hidden = !msg;
  }

  // ---------- Details form ----------
  function fieldInput(f) { return form.elements[f]; }

  function refreshMissing() {
    var missing = 0;
    FIELDS.forEach(function (f) {
      var wrap = form.querySelector('[data-field="' + f + '"]');
      var empty = !fieldInput(f).value.trim();
      wrap.querySelector('.pill').hidden = !(hasRead && empty);
      wrap.classList.toggle('is-missing', hasRead && empty);
      if (empty) missing++;
    });
    $('missing-count').textContent = hasRead ? (missing ? missing + ' missing' : 'All found') : '';
    $('missing-count').className = 'count' + (hasRead && missing ? ' warn' : '');
    addBtn.disabled = !hasRead;
  }

  function readEmail() {
    var text = emailEl.value;
    if (!text.trim()) {
      emailEl.focus();
      return;
    }
    var result = window.HalyardParser.parseQuoteEmail(text, new Date());
    FIELDS.forEach(function (f) { fieldInput(f).value = result[f] || ''; });
    hasRead = true;
    refreshMissing();
  }

  function resetDetails() {
    FIELDS.forEach(function (f) { fieldInput(f).value = ''; });
    hasRead = false;
    refreshMissing();
  }

  function newId() {
    try { if (window.crypto && crypto.randomUUID) return crypto.randomUUID(); } catch (e) { /* fall through */ }
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
  }

  function addToQueue(e) {
    e.preventDefault();
    if (!hasRead) return;
    var item = { id: newId(), addedAt: new Date().toISOString(), email: emailEl.value.slice(0, MAX_EMAIL_CHARS) };
    FIELDS.forEach(function (f) { var v = fieldInput(f).value.trim(); item[f] = v || null; });
    queue.unshift(item);
    saveQueue();
    renderQueue();
    emailEl.value = '';
    resetDetails();
    emailEl.focus();
  }

  // ---------- Queue ----------
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function formatAdded(iso) {
    var d = new Date(iso);
    if (isNaN(d)) return '';
    return d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  }

  function renderQueue() {
    queueEl.textContent = '';
    queue.forEach(function (item) {
      var li = el('li', 'card');
      var head = el('div', 'card-head');
      var route = el('div', 'route');
      route.appendChild(item.pickup ? el('span', null, item.pickup) : el('span', 'pill missing', 'Pickup missing'));
      route.appendChild(el('span', 'arrow', '→'));
      route.appendChild(item.delivery ? el('span', null, item.delivery) : el('span', 'pill missing', 'Delivery missing'));
      head.appendChild(route);
      var missing = FIELDS.filter(function (f) { return !item[f]; }).length;
      if (missing) li.classList.add('has-missing');
      head.appendChild(el('span', 'pill ' + (missing ? 'missing' : 'ok'), missing ? missing + ' missing' : 'Complete'));
      li.appendChild(head);

      var dl = el('dl', 'grid');
      FIELDS.forEach(function (f) {
        var box = el('div');
        box.appendChild(el('dt', null, LABELS[f]));
        var dd = el('dd');
        if (item[f]) dd.textContent = item[f];
        else dd.appendChild(el('span', 'pill missing', 'Missing'));
        box.appendChild(dd);
        dl.appendChild(box);
      });
      if (item.trailer) {
        var tbox = el('div');
        tbox.appendChild(el('dt', null, 'Trailer'));
        tbox.appendChild(el('dd', null, item.trailer));
        dl.appendChild(tbox);
      }
      li.appendChild(dl);

      var foot = el('div', 'card-foot');
      foot.appendChild(el('span', 'added', (item.source === 'phone' ? 'Phoned in, added ' : 'Added ') + formatAdded(item.addedAt)));
      if (item.email) {
        var det = el('details');
        det.appendChild(el('summary', null, 'Original email'));
        det.appendChild(el('pre', null, item.email));
        foot.appendChild(det);
      }
      var note = window.HalyardParser.followUpNote(item);
      if (note) foot.appendChild(followUpButton(note));
      var rm = el('button', 'ghost small', 'Remove');
      rm.type = 'button';
      rm.setAttribute('aria-label', 'Remove request ' + (item.pickup || '') + ' to ' + (item.delivery || ''));
      rm.addEventListener('click', function () {
        queue = queue.filter(function (q) { return q.id !== item.id; });
        saveQueue();
        renderQueue();
      });
      foot.appendChild(rm);
      li.appendChild(foot);
      queueEl.appendChild(li);
    });
    $('queue-empty').hidden = queue.length > 0;
    $('queue-count').textContent = queue.length + ' waiting';
    var clearBtn = $('clear-queue-btn');
    clearBtn.hidden = queue.length === 0;
    disarmClear();
  }

  // "Copy follow-up": copies a note asking the shipper for the missing facts. Nothing is sent.
  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).catch(function () { return legacyCopy(text); });
    }
    return legacyCopy(text);
  }
  function legacyCopy(text) {
    return new Promise(function (resolve, reject) {
      var ta = el('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      var ok = false;
      try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
      document.body.removeChild(ta);
      if (ok) resolve(); else reject(new Error('copy blocked'));
    });
  }
  function followUpButton(note) {
    var b = el('button', 'ghost small', 'Copy follow-up');
    b.type = 'button';
    b.title = 'Copy a note asking the shipper for the missing details';
    b.addEventListener('click', function () {
      copyText(note).then(function () {
        b.textContent = 'Copied. Paste it into your reply';
        setTimeout(function () { b.textContent = 'Copy follow-up'; }, 3000);
      }, function () {
        // The browser blocked copying: show the note so it can be selected and copied by hand.
        var pre = b.parentNode.querySelector('pre.follow-up');
        if (!pre) {
          pre = el('pre', 'follow-up', note);
          b.parentNode.appendChild(pre);
        }
        b.textContent = 'Copy blocked. Select the note below';
      });
    });
    return b;
  }

  // ---------- "Shipper phoned instead?" form ----------
  var phoneForm = $('phone-form');
  var PHONE_INPUTS = ['pickupZip', 'deliveryZip', 'pickupDate', 'trailer'];
  var phoneStatus = $('pf-status');
  function setPhoneStatus(text, warn) {
    phoneStatus.textContent = text;
    phoneStatus.className = 'pf-status' + (warn ? ' warn' : '');
  }
  function showPhoneErrors(errors) {
    PHONE_INPUTS.forEach(function (name) {
      var input = phoneForm.elements[name];
      var msg = $('pf-' + name + '-error');
      msg.textContent = errors[name] || '';
      msg.hidden = !errors[name];
      if (errors[name]) input.setAttribute('aria-invalid', 'true'); else input.removeAttribute('aria-invalid');
    });
  }
  function addPhoneRequest(e) {
    e.preventDefault();
    var now = new Date();
    var r = window.HalyardParser.checkPhoneRequest({
      pickupZip: phoneForm.elements.pickupZip.value,
      deliveryZip: phoneForm.elements.deliveryZip.value,
      pickupDate: phoneForm.elements.pickupDate.value,
      trailer: phoneForm.elements.trailer.value
    }, now);
    showPhoneErrors(r.errors);
    if (!r.ok) {
      var n = Object.keys(r.errors).length;
      setPhoneStatus('Not added yet. Fix the ' + (n > 1 ? n + ' highlighted fields.' : 'highlighted field.'), true);
      var first = PHONE_INPUTS.filter(function (name) { return r.errors[name]; })[0];
      phoneForm.elements[first].focus();
      return;
    }
    // A second tap on "Add phone request" shouldn't put the same call in the queue twice.
    var dup = window.HalyardParser.findRecentDuplicate(queue, r.fields, now, 10);
    if (dup) {
      setPhoneStatus('Already in the queue: ' + dup.pickup + ' to ' + dup.delivery + ', added ' +
        formatAdded(dup.addedAt) + '. Nothing new was added.', true);
      return;
    }
    var item = { id: newId(), addedAt: now.toISOString(), email: '', source: 'phone' };
    FIELDS.forEach(function (f) { item[f] = r.fields[f]; });
    if (r.fields.trailer) item.trailer = r.fields.trailer;
    queue.unshift(item);
    var saved = saveQueue();
    renderQueue();
    phoneForm.reset();
    showPhoneErrors({});
    var msg = 'Added to the queue: ' + item.pickup + ' to ' + item.delivery + '.';
    if (!saved) msg += ' This browser did not save it, so it will be gone after a reload (see the notice at the top).';
    setPhoneStatus(msg, !saved);
    phoneForm.elements.pickupZip.focus();
  }
  // Today is the earliest date the calendar offers.
  (function () {
    var t = new Date();
    var pad = function (n) { return (n < 10 ? '0' : '') + n; };
    phoneForm.elements.pickupDate.min = t.getFullYear() + '-' + pad(t.getMonth() + 1) + '-' + pad(t.getDate());
  })();
  phoneForm.addEventListener('submit', addPhoneRequest);
  // Clear a field's error (and the old status line) as soon as the broker starts fixing it.
  function clearPhoneFieldError(e) {
    var name = e.target.name;
    if (PHONE_INPUTS.indexOf(name) === -1) return;
    var msg = $('pf-' + name + '-error');
    msg.hidden = true;
    msg.textContent = '';
    e.target.removeAttribute('aria-invalid');
    if (phoneStatus.textContent) setPhoneStatus('', false);
  }
  phoneForm.addEventListener('input', clearPhoneFieldError);
  phoneForm.addEventListener('change', clearPhoneFieldError);

  // Two-step clear, so one stray click can't wipe the queue.
  var clearTimer = null;
  function disarmClear() {
    var b = $('clear-queue-btn');
    b.textContent = 'Clear queue';
    b.dataset.armed = '';
    clearTimeout(clearTimer);
  }
  function onClearQueue() {
    var b = $('clear-queue-btn');
    if (b.dataset.armed) {
      queue = [];
      saveQueue();
      renderQueue();
      return;
    }
    b.dataset.armed = '1';
    b.textContent = 'Click again to clear all';
    clearTimer = setTimeout(disarmClear, 4000);
  }

  // ---------- Wire up ----------
  initStorage();
  queue = loadQueue();
  renderStorage();
  renderQueue();
  refreshMissing();

  $('read-btn').addEventListener('click', readEmail);
  $('clear-email-btn').addEventListener('click', function () { emailEl.value = ''; resetDetails(); emailEl.focus(); });
  emailEl.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) readEmail();
  });
  // Read the email as soon as it is pasted (the pasted text lands in the box right after this event).
  emailEl.addEventListener('paste', function () { setTimeout(readEmail, 0); });
  // Ctrl+Enter in the details adds the request to the queue.
  form.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !addBtn.disabled) {
      e.preventDefault();
      addToQueue(e);
    }
  });
  form.addEventListener('submit', addToQueue);
  form.addEventListener('input', refreshMissing);
  $('clear-queue-btn').addEventListener('click', onClearQueue);
  Array.prototype.forEach.call(document.querySelectorAll('[data-sample]'), function (b) {
    b.addEventListener('click', function () {
      emailEl.value = SAMPLES[+b.getAttribute('data-sample')];
      readEmail();
    });
  });
  // Keep two open tabs in step.
  window.addEventListener('storage', function (e) {
    if (e.key === STORAGE_KEY && storage) { queue = loadQueue(); renderQueue(); renderStorage(); }
  });
})();
