// bintrove.com/holiday serves the same app as the BinTrove home page, but shared links need
// their own title, description and picture. Made inside the Vite build (Vercel runs only
// `vite build`) from the finished home page, so its scripts and tracking always match.
const T = 'Take one photo before the lid goes on | BinTrove'
const D = "Packing up the decorations? One photo becomes a searchable list of what's in the bin, so next December you open one bin, not six. 3 bins free. Nothing to print."
const U = 'https://bintrove.com/holiday'
const I = 'https://bintrove.com/og-bintrove-holiday.jpg'

const TAGS = [
  [/<title>[^<]*<\/title>/, `<title>${T}</title>`],
  [/<link rel="canonical"[^>]*>/, `<link rel="canonical" href="${U}"/>`],
  [/<meta name="description"[^>]*>/, `<meta name="description" content="${D}"/>`],
  ...[
    ['property', 'og:url', U], ['property', 'og:title', T], ['property', 'og:description', D], ['property', 'og:image', I],
    ['property', 'og:image:alt', 'Take one photo before the lid goes on. BinTrove lists what is in the bin.'],
    ['name', 'twitter:title', T], ['name', 'twitter:description', D], ['name', 'twitter:image', I],
  ].map(([attr, key, val]) => [new RegExp(`<meta ${attr}="${key}"[^>]*>`), `<meta ${attr}="${key}" content="${val}"/>`]),
]

export function holidayPage() {
  return {
    name: 'bintrove-holiday-page',
    apply: 'build',
    enforce: 'post',
    generateBundle: {
      order: 'post',
      handler(_, bundle) {
        const home = bundle['home-bintrove.html']
        if (!home) this.error('home-bintrove.html is missing, so the holiday page cannot be made')
        let html = String(home.source)
        for (const [find, tag] of TAGS) {
          if (!find.test(html)) this.error('home-bintrove.html has no match for ' + find)
          html = html.replace(find, () => tag)
        }
        this.emitFile({ type: 'asset', fileName: 'home-bintrove-holiday.html', source: html })
      },
    },
  }
}
