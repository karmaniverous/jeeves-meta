/* global process, console, fetch */
/**
 * TEMPORARY: detect metas caught by jeeves-meta#253 (picker and runner
 * disagree on the owed phase). Remove this script once #253 is fixed.
 *
 * Usage: node trap-scan.cjs [serviceUrl]   (default http://127.0.0.1:1938)
 *
 * Lists enabled metas whose meta.json has `_phaseState` all `fresh` but no
 * `_builder`. Reads each meta.json from disk (the service must run on the
 * same host); makes no changes.
 */
const fs = require('fs');

const url = process.argv[2] || 'http://127.0.0.1:1938';

fetch(url + '/metas')
  .then((r) => {
    if (!r.ok) throw new Error(`GET /metas failed: HTTP ${String(r.status)}`);
    return r.json();
  })
  .then((j) => {
    const hits = [];
    for (const x of j.metas) {
      const owner = x.path.replace(/[\\/]\.meta$/, '');
      let m;
      try {
        m = JSON.parse(fs.readFileSync(owner + '/.meta/meta.json', 'utf8'));
      } catch {
        continue;
      }
      const ps = m._phaseState;
      if (m._disabled || !ps || m._builder) continue;
      if (
        ps.architect === 'fresh' &&
        ps.builder === 'fresh' &&
        ps.critic === 'fresh'
      )
        hits.push(
          `${owner} gen=${String(m._generatedAt)} crossRefs=${String((m._crossRefs || []).length)} hash=${(m._structureHash || '').slice(0, 8)}`,
        );
    }
    console.log(
      `trapped (enabled, all fresh, no _builder): ${String(hits.length)}`,
    );
    console.log(hits.join('\n'));
  })
  .catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
