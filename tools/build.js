// Builds the static site into dist/ (GitHub Pages) and dist-artifact/ (single-file backup).
// Usage: node tools/build.js
'use strict';
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const shell = read('src/shell.html'), sim = read('src/sim.js'), game = read('src/game.js');

function page(o) {
  return shell
    .replace('{{APPTITLE}}', o.appTitle).replace('{{TITLE}}', o.title)
    .replace('{{ICON}}', o.icon ? `<link rel="apple-touch-icon" href="${o.icon}">\n<link rel="icon" href="${o.icon}">` : '')
    .replace('{{BOOT}}', JSON.stringify(o.boot))
    .replace('{{SIM}}', () => sim).replace('{{GAME}}', () => game);
}
function write(f, s) { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, s); }

const dist = path.join(root, 'docs'); // GitHub Pages serves main /docs
write(path.join(dist, 'a/index.html'), page({ appTitle: 'Time Attack', title: 'Drifty Car · A · Time Attack', icon: '../icon-a.png', boot: { variant: 'a', base: '../' } }));
write(path.join(dist, 'b/index.html'), page({ appTitle: 'Endless Drift', title: 'Drifty Car · B · Endless Drift', icon: '../icon-b.png', boot: { variant: 'b', base: '../' } }));
write(path.join(dist, 'tune/index.html'), page({ appTitle: 'Drifty Tune', title: 'Drifty Car · tuning', icon: '../icon-t.png', boot: { variant: 'tune', base: '../' } }));
fs.copyFileSync(path.join(root, 'config.json'), path.join(dist, 'config.json'));
write(path.join(dist, '.nojekyll'), '');
write(path.join(dist, 'index.html'), `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>Drifty Car — A/B prototype</title>
<link rel="apple-touch-icon" href="icon.png">
<style>body{margin:0;background:#e4ddcd;font:16px -apple-system,"Helvetica Neue",Arial,sans-serif;color:#1b1b1b}
main{max-width:460px;margin:0 auto;padding:calc(24px + env(safe-area-inset-top)) 20px 32px}
h1{font-size:28px;margin:0 0 4px}p{line-height:1.45}
a.b{display:block;background:#fff;border:2px solid #1b1b1b;box-shadow:4px 4px 0 #1b1b1b;border-radius:14px;padding:16px 18px;margin:14px 0;color:#1b1b1b;text-decoration:none}
a.b strong{font-size:20px}a.b span{display:block;color:#555;font-size:14px;margin-top:3px}
.note{font-size:13px;color:#555}</style></head><body><main>
<h1>Drifty Car</h1><p>Throwaway A/B prototype. Placeholder art. Not the real game.</p>
<a class="b" href="a/"><strong>A · Time Attack</strong><span>60 seconds. Drive as far as you can before the clock runs out. Fixed top speed.</span></a>
<a class="b" href="b/"><strong>B · Endless Drift</strong><span>No clock. The run lasts until you crash, and the top speed keeps rising.</span></a>
<a class="b" href="tune/"><strong>Tuning</strong><span>For Can and Game Design: slider panel, switch A/B. Not for fresh testers.</span></a>
<p class="note">On iPhone: open Time Attack or Endless Drift in Safari, tap Share → Add to Home Screen, then start it from the Home Screen icon (full screen, no Safari bars). Hold to turn; each new touch turns the other way, starting right. Touching the wall ends the run.</p>
<p class="note">${require('../src/sim.js').VERSION}</p>
</main></body></html>`);
for (const f of ['icon.png', 'icon-a.png', 'icon-b.png', 'icon-t.png']) if (!fs.existsSync(path.join(dist, f))) throw new Error('missing ' + f);

// Single-file backup (Claude artifact): A/B switch on the start screen, sliders not included.
write(path.join(root, 'dist-artifact/index.html'), page({ appTitle: 'Drifty', title: 'Drifty Car — A/B prototype', icon: null, boot: { variant: 'pick', base: './' } }));
console.log('built dist/ and dist-artifact/');
