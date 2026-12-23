// Post-build: rename dist/index.html -> dist/home-theatre4u.html so the root
// path "/" is routed per-domain by vercel.json host rewrites instead of being
// served from the filesystem (which would always show the Theatre4u head on
// artstracker.org for crawlers/link previews).
import { renameSync, existsSync, readFileSync, writeFileSync } from 'fs';
if (existsSync('dist/index.html')) {
  renameSync('dist/index.html', 'dist/home-theatre4u.html');
  console.log('postbuild: dist/index.html -> dist/home-theatre4u.html');
} else {
  console.error('postbuild: dist/index.html not found!');
  process.exit(1);
}

// bintrove.com/holiday serves the same app as the BinTrove home page, but shared links need
// their own title, description and picture. Built from the finished home page so scripts match.
{
  const T = 'Take one photo before the lid goes on | BinTrove';
  const D = "Packing up the decorations? One photo becomes a searchable list of what's in the bin, so next December you open one bin, not six. 3 bins free. Nothing to print.";
  const U = 'https://bintrove.com/holiday';
  const I = 'https://bintrove.com/og-bintrove-holiday.jpg';
  let html = readFileSync('dist/home-bintrove.html', 'utf8');
  const set = (re, to) => {
    if (!re.test(html)) { console.error('postbuild: holiday page could not find ' + re); process.exit(1); }
    html = html.replace(re, () => to);
  };
  set(/<title>[^<]*<\/title>/, `<title>${T}</title>`);
  set(/<link rel="canonical"[^>]*>/, `<link rel="canonical" href="${U}"/>`);
  set(/<meta name="description"[^>]*>/, `<meta name="description" content="${D}"/>`);
  for (const [attr, key, val] of [
    ['property', 'og:url', U], ['property', 'og:title', T], ['property', 'og:description', D], ['property', 'og:image', I],
    ['property', 'og:image:alt', 'Take one photo before the lid goes on. BinTrove lists what is in the bin.'],
    ['name', 'twitter:title', T], ['name', 'twitter:description', D], ['name', 'twitter:image', I],
  ]) set(new RegExp(`<meta ${attr}="${key}"[^>]*>`), `<meta ${attr}="${key}" content="${val}"/>`);
  writeFileSync('dist/home-bintrove-holiday.html', html);
  console.log('postbuild: dist/home-bintrove-holiday.html written');
}
