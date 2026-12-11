// ── Default landing-page content, shared by the public site (public.jsx) and the admin
// Content editor (content-editor.jsx). Keeping these in one place avoids the two files drifting.
// The admin can override any of this via site_content; these are the fallbacks.

export const DEFAULT_FEATURES = {
  theatre4u: [
    { icon: "📦", title: "Inventory That Actually Works", desc: "Catalog every costume, prop, light, and sound item your program owns. Add photos, tag by production, print QR labels for storage bins. Always know exactly what you have and where it lives." },
    { icon: "🎭", title: "Productions Tracker", desc: "Create a folder for each show. Assign items from your inventory, track what's checked out, and see at a glance what every production needs from wishlist to opening night." },
    { icon: "📱", title: "Mobile-Ready Backstage", desc: "Add items by taking a photo. Scan QR labels with your phone's camera — the iPhone Camera app reads Theatre4u labels instantly. Available on iPhone and Android — no app store required." },
    { icon: "💰", title: "Funding Tracker", desc: "Track grants, district allocations, booster funds, earned income, and donations. Log expenditures against each source, generate reports, and export to CSV — for your records." },
    { icon: "🏪", title: "Backstage Exchange", desc: "When you're ready, opt in to share selected items with other programs. You choose exactly which items to post — your full inventory stays completely private. Browse what others near you have available, rent, purchase, or arrange a loan." },
    { icon: "🎪", title: "Community Board", desc: "Post audition notices, share upcoming show dates, upload production photos, and find items you need. A regional bulletin board for the performing arts community." },
  ],
  artstracker: [
    { icon: "📦", title: "Inventory That Actually Works", desc: "Catalog every costume, instrument, prop, light, art supply, uniform, or piece of equipment your program owns. Add photos, tag by show or unit, print QR labels for storage. Always know exactly what you have and where it lives." },
    { icon: "🎭", title: "Productions & Events", desc: "Create a folder for each show, concert, exhibition, or event. Pull items straight from your inventory, track what's checked out, and see what each one still needs." },
    { icon: "📱", title: "Mobile-Ready", desc: "Add items by taking a photo. Scan QR labels with your phone's camera — instantly. Works on iPhone and Android — no app store required." },
    { icon: "💰", title: "Funding Tracker", desc: "Track grants, district allocations, booster funds, and donations. Log expenditures against each source, generate reports, and export to CSV. California programs can track Prop 28 spending here too." },
    { icon: "🔄", title: "The Exchange", desc: "Opt in to share selected items with other programs — across theatre, music, dance, and art. You choose exactly what to post; your full inventory stays private. Browse what others near you have, then rent, buy, or borrow." },
    { icon: "🎪", title: "Community Board", desc: "Post calls and auditions, share upcoming dates, upload event photos, and find what you need. A regional bulletin board for the whole arts community." },
  ],
};

export const DEFAULT_STEPS = {
  theatre4u: [
    { title: "Create your free account", desc: "Sign up in 60 seconds. No credit card needed. Your first 25 items are always free." },
    { title: "Build your inventory", desc: "Take photos on your phone or upload from your computer. Add name, category, condition, and location. Print QR labels for bins and racks." },
    { title: "Track your productions", desc: "Create a show folder and pull items straight from your inventory. See what's assigned, what's checked out, and what you still need." },
    { title: "Optionally join Backstage Exchange", desc: "When you're ready, opt in to Backstage Exchange. Post selected items for rent, loan, or sale. Browse what other programs near you have available." },
  ],
  artstracker: [
    { title: "Create your free account", desc: "Sign up in 60 seconds. No credit card needed. Your first 25 items are always free." },
    { title: "Build your inventory", desc: "Photograph costumes, instruments, props, or supplies on your phone, or upload from your computer. Add name, category, condition, and location. Print QR labels." },
    { title: "Track your shows, concerts & events", desc: "Create a folder and pull items straight from your inventory. See what's assigned, checked out, and still needed." },
    { title: "Optionally join the Exchange", desc: "Share items for rent, loan, or sale, and browse what other programs near you have available." },
  ],
};

export const DEFAULT_SOCIAL = {
  theatre4u: [
    { icon: "📦", label: "Inventory management" }, { icon: "🎭", label: "Productions tracker" }, { icon: "📱", label: "Mobile-ready" },
    { icon: "💰", label: "Funding Tracker" }, { icon: "🏪", label: "Backstage Exchange" }, { icon: "🎪", label: "Community board" },
  ],
  artstracker: [
    { icon: "📦", label: "Inventory management" }, { icon: "🎭", label: "Productions & events" }, { icon: "📱", label: "Mobile-ready" },
    { icon: "💰", label: "Funding Tracker" }, { icon: "🔄", label: "The Exchange" }, { icon: "🎪", label: "Community board" },
  ],
};

// Real customer testimonials (from beta_feedback, used with permission). Admin can override
// via site_content key "landing.testimonials.items". Shown on the public landing as social proof.
// Only quotes whose owner has given explicit permission go live here.
// Names shown as first name + last initial only.
// APPROVED (2026-10-28, email replies to hello@theatre4u.org): Rita McLary, Paul Musick.
// PENDING permission (do NOT publish until they reply yes) — restore to the arrays when approved:
//   { quote: "Very easy to use — the ability to create information in the moment is wonderful.", name: "Kathryn W.", org: "Baldwinsville Theatre Guild", location: "Baldwinsville, NY", stars: 5 },
//   { quote: "Much easier than building from scratch in a spreadsheet — the import feature saved me a ton of work.", name: "Ashley R.", org: "Artbarn Community Theatre", location: "Brookline, MA", stars: 5 },
export const DEFAULT_TESTIMONIALS = {
  theatre4u: [
    { quote: "I love how easy it is to add items to my inventory!", name: "Rita M.", org: "Grand Haven High School Drama", location: "Grand Haven, MI", stars: 5 },
    { quote: "The system is easy to use.", name: "Paul M.", org: "Triad Pride Acting Company", location: "Greensboro, NC", stars: 5 },
  ],
  artstracker: [
    { quote: "I love how easy it is to add items to my inventory!", name: "Rita M.", org: "Grand Haven High School Drama", location: "Grand Haven, MI", stars: 5 },
    { quote: "The system is easy to use.", name: "Paul M.", org: "Triad Pride Acting Company", location: "Greensboro, NC", stars: 5 },
  ],
};

export const DEFAULT_STORY_STATS = [
  { icon: "🎭", value: "30+", label: "Years in theatre" },
  { icon: "🎓", value: "", label: "Studied & performed theatre" },
  { icon: "🏫", value: "", label: "Built for the classroom" },
  { icon: "🤝", value: "", label: "Teacher to teacher" },
];

// Safely parse an admin-saved JSON array (features/steps/social/stats); returns null if empty/invalid so callers fall back.
export function parseFeatures(raw) {
  try {
    if (!raw) return null;
    const arr = JSON.parse(raw);
    if (Array.isArray(arr) && arr.length) return arr;
  } catch (e) { /* fall back */ }
  return null;
}

// ── Hero copy per audience ────────────────────────────────────────────────────
// The home page speaks to one audience at a time. "default" is what theatre4u.org/ and
// artstracker.org/ show; the others are served at their own addresses so a link in an email,
// a conference handout or an ad can send each audience to a page written for them:
//   /schools · /community-theatres · /districts   (any unknown path already serves the home page).
// headline = plain part, gold = the highlighted tail. secondary = the one quiet link under the button
// ("tour" plays the 1-minute video, "contact" asks about a district plan). fine = optional small print under
// the button (defaults to the free-plan line). Prices here must match src/core/plans.js.
// An admin-saved hero (site_content) overrides "default" only; audience pages always use this copy.
export const AUDIENCE_BY_PATH = {
  "/schools": "schools",
  "/community-theatres": "community",
  "/community-theatre": "community",
  "/districts": "districts",
  "/district": "districts",
};

export const HERO_COPY = {
  theatre4u: {
    default: {
      eyebrow: "For school & community theatre programs",
      headline: "Find any costume or prop",
      gold: "in seconds.",
      subhead: "Snap a photo, stick a QR label on the bin, and always know what your program owns and where it lives. Built by a theatre teacher, free for your first 25 items.",
      secondary: "tour",
    },
    schools: {
      eyebrow: "For middle & high school drama programs",
      headline: "Stop digging through the costume loft",
      gold: "before every show.",
      subhead: "Catalog costumes, props and set pieces from your phone, let student crew help with their own logins, and pull each show's list in minutes. Free for your first 25 items.",
      secondary: "tour",
    },
    community: {
      eyebrow: "For community theatres",
      headline: "Your volunteers can find it",
      gold: "without calling you.",
      subhead: "One shared inventory of costumes, props and set pieces that your whole team can search from their phones, with QR labels on every bin. Lend or rent pieces to nearby theatres only if you want to.",
      secondary: "tour",
    },
    districts: {
      eyebrow: "For district fine arts leaders",
      headline: "See what every school's theatre program owns",
      gold: "from one dashboard.",
      subhead: "Each school keeps its own inventory. You get a district dashboard, sharing between your schools, and a funding rollup across every school's program.",
      secondary: "contact",
      fine: "District plans from $49/month for up to 6 schools · Larger districts welcome",
    },
  },
  artstracker: {
    default: {
      eyebrow: "For school arts programs",
      headline: "Theatre, music, dance and art inventory,",
      gold: "finally in one place.",
      subhead: "Every department tracks its costumes, instruments, equipment and supplies with photos and QR labels, and you can see all of it from one account. Free to start with one department.",
      secondary: "tour",
    },
    schools: {
      eyebrow: "For a school's arts departments",
      headline: "One account for every arts department",
      gold: "at your school.",
      subhead: "Theatre, choir, band, dance and visual art each keep their own inventory, storage map and funding, and you can see it all together. Free to start with one department.",
      secondary: "tour",
    },
    community: {
      eyebrow: "For community arts organizations",
      headline: "Know what your organization owns",
      gold: "and where it lives.",
      subhead: "Costumes, instruments, equipment and supplies in one shared inventory your volunteers can search from their phones, with QR labels on every bin. Free to start.",
      secondary: "tour",
    },
    districts: {
      eyebrow: "For district arts leaders",
      headline: "See every school's arts inventory",
      gold: "from one dashboard.",
      subhead: "Theatre, music, dance and visual art at every school, with district dashboards and a funding rollup. Purchase orders accepted.",
      secondary: "contact",
      fine: "District plans from $199/month for up to 6 schools · Larger districts welcome",
    },
  },
};

// "Who is this for?" chooser shown right under the hero. Each card links to that audience's page.
export const AUDIENCE_CARDS = {
  theatre4u: [
    { id: "schools",   href: "/schools",            icon: "🎓", title: "School drama programs", desc: "Student crew logins, show pull lists, QR-labelled bins." },
    { id: "community", href: "/community-theatres", icon: "🎭", title: "Community theatres",     desc: "One inventory every volunteer can search from a phone." },
    { id: "districts", href: "/districts",          icon: "🏫", title: "Districts",              desc: "Every school's inventory, one dashboard, shared between schools." },
  ],
  artstracker: [
    { id: "schools",   href: "/schools",   icon: "🏫", title: "A whole school",       desc: "Theatre, music, dance and art departments under one account." },
    { id: "default",   href: "/",          icon: "🎨", title: "One arts department",  desc: "Start free with the program you run, add departments later." },
    { id: "districts", href: "/districts", icon: "🗺️", title: "Districts",            desc: "District dashboards, funding rollup, purchase orders accepted." },
  ],
};

export function audienceFromPath(pathname) {
  const p = String(pathname || "/").toLowerCase().replace(/\/+$/, "") || "/";
  return AUDIENCE_BY_PATH[p] || "default";
}
