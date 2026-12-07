/* global process, console */
/**
 * Collapse a jeeves-meta service log into runs of repeated enqueues.
 *
 * Usage: node enqueue-runs.cjs <log file> [fromISO] [toISO]
 *
 * Consecutive `Enqueued phase candidate` lines for the same path and phase
 * become one `start .. end xN path phase` line. Other non-routine lines
 * (seeds, restarts, warnings) are interleaved; HTTP request noise is dropped.
 * Reads the log file only; prints to stdout.
 */
const fs = require('fs');
const readline = require('readline');

const [file, fromArg, toArg] = process.argv.slice(2);
if (!file) {
  console.error('Usage: node enqueue-runs.cjs <log file> [fromISO] [toISO]');
  process.exit(1);
}
const from = fromArg ? Date.parse(fromArg) : 0;
const to = toArg ? Date.parse(toArg) : Infinity;

const out = [];
let prev = null;
let start = '';
let last = '';
let n = 0;
const flush = () => {
  if (prev) out.push(`${start} .. ${last} x${String(n)} ${prev}`);
  prev = null;
};

const rl = readline.createInterface({ input: fs.createReadStream(file) });
rl.on('line', (line) => {
  let o;
  try {
    o = JSON.parse(line);
  } catch {
    return;
  }
  if (o.time < from || o.time > to) return;
  const t = new Date(o.time).toISOString().slice(5, 19);
  if (o.msg === 'Enqueued phase candidate') {
    const k = `${o.path} ${o.phase}`;
    if (k !== prev) {
      flush();
      prev = k;
      start = t;
      n = 0;
    }
    n++;
    last = t;
    return;
  }
  if (/request|Route GET/.test(o.msg) && !(o.req && o.req.method !== 'GET'))
    return;
  flush();
  const rest = { ...o };
  for (const k of ['level', 'time', 'pid', 'hostname', 'msg', 'reqId'])
    delete rest[k];
  out.push(
    `   ${t} L${String(o.level)} ${o.msg} ${JSON.stringify(rest).slice(0, 200)}`,
  );
});
rl.on('close', () => {
  flush();
  console.log(out.join('\n'));
});
