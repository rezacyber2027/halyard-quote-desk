// Halyard Freight quote desk: tiny local web server.
// Uses only modules built into Node.js. No database, no data files, no internet.
// Start it with:  node server.js   then open http://localhost:3000
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = 3000;
const PUBLIC_DIR = path.join(__dirname, 'public');

// Only these files are ever served. Nothing else on the computer can be requested.
const FILES = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/index.html': ['index.html', 'text/html; charset=utf-8'],
  '/styles.css': ['styles.css', 'text/css; charset=utf-8'],
  '/parser.js': ['parser.js', 'text/javascript; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/favicon.svg': ['favicon.svg', 'image/svg+xml']
};

const SECURITY_HEADERS = {
  // The page may load only its own files and may not contact any other server.
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; " +
    "connect-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cache-Control': 'no-store'
};

function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD', 'Content-Type': 'text/plain', ...SECURITY_HEADERS });
    return res.end('Method not allowed');
  }
  const pathname = (req.url || '/').split('?')[0];
  const entry = FILES[pathname];
  if (!entry) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', ...SECURITY_HEADERS });
    return res.end('Not found');
  }
  fs.readFile(path.join(PUBLIC_DIR, entry[0]), (err, data) => {
    if (err) {
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8', ...SECURITY_HEADERS });
      return res.end('Could not read ' + entry[0]);
    }
    res.writeHead(200, { 'Content-Type': entry[1], 'Content-Length': data.length, ...SECURITY_HEADERS });
    res.end(req.method === 'HEAD' ? undefined : data);
  });
}

// Listen on this computer only (both IPv4 and IPv6 loopback), never on the network.
let started = 0;
function listen(host, required) {
  const server = http.createServer(handler);
  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.error('\nPort ' + PORT + ' is already in use. The quote desk may already be running:');
      console.error('open http://localhost:' + PORT + ' in your browser, or close the other program and try again.\n');
      process.exit(1);
    }
    if (!required) return; // e.g. IPv6 turned off on this computer
    console.error('Could not start the quote desk: ' + err.message);
    process.exit(1);
  });
  server.listen(PORT, host, () => {
    if (started++ === 0) {
      console.log('\nHalyard Freight quote desk is running.');
      console.log('Open http://localhost:' + PORT + ' in your browser.');
      console.log('Keep this window open while you use it. Press Ctrl+C to stop.\n');
    }
  });
}
listen('127.0.0.1', true);
listen('::1', false);
