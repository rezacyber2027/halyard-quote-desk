# Halyard Freight Quote Desk

A small practice app for a fictional freight broker. Paste a quote request email and the desk
pulls out pickup, delivery, weight and pickup date, marks anything the email doesn't say as
**Missing**, and adds the request to a queue saved in your browser (localStorage).

- Runs only on this computer at http://localhost:3000
- Built with what ships with Node.js: no packages, no database, no data files, no internet, no AI model
- The email reader is plain rules in `public/parser.js`

## Start it

Double-click **Start Quote Desk.cmd**, or in a terminal in this folder run:

```
node server.js
```

Then open http://localhost:3000. Keep the window open while you use the desk; press Ctrl+C to stop it.

## Run the reader tests

```
node test/parser.test.js
```

## Files

| File | What it does |
| --- | --- |
| `server.js` | Serves the page on localhost:3000 (only the files listed in it) |
| `public/index.html` | The page |
| `public/app.js` | Form, queue and localStorage handling, including the blocked-storage notice |
| `public/parser.js` | Reads the email |
| `public/styles.css` | Look and feel |
| `test/parser.test.js` | Sample messy emails and the expected results |

## Notes on the reader

- Dates without a year get the year closest to today. "Friday" or "tomorrow" turn into the
  calendar date, with the email's own words shown next to it.
- Delivery dates and "send me a rate by Friday" aren't taken as pickup dates.
- "TBD", "N/A" and similar count as Missing.
- Quoted reply lines (starting with `>`) and email header names and dates are ignored.
- The queue lives in one browser on one computer. Clearing site data clears the queue.
