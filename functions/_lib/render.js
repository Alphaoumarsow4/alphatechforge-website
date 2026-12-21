// Server-side rendering for the homepage.
// Fills the parts of index.html that the browser script would otherwise load later
// (packages, reviews, review-site links, client stories, structured data), so search
// engines and link previews see real content in the first HTML response.
// The markup here mirrors the render functions in index.html's script; keep them in sync.

const SITE = "https://alphatechforge.com/";

export const esc = s =>
  String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const money = cents =>
  "$" + (cents / 100).toLocaleString("en-US", { minimumFractionDigits: cents % 100 ? 2 : 0, maximumFractionDigits: 2 });
const fmtDuration = h => (h <= 48 ? `${h} hours` : `${+(h / 24).toFixed(1)} days`);
const fmtMonth = ms => new Date(ms).toLocaleDateString("en-US", { month: "long", year: "numeric" });
const safeUrl = u => (/^https:\/\/[^\s"'<>]+$/i.test(u || "") ? u : "");

const TICK = '<span class="tick"><svg aria-hidden="true"><use href="#i-check"/></svg></span>';
const STAR = '<svg aria-hidden="true"><use href="#i-star"/></svg>';
const EXT =
  '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const SITES = { google: "Google", trustpilot: "Trustpilot", clutch: "Clutch" };
const SHOW = 6;

const starsHtml = (n, label) =>
  `<span class="stars" role="img" aria-label="${esc(label || n + " out of 5 stars")}">${[1, 2, 3, 4, 5]
    .map(i => `<span class="${i <= Math.round(n) ? "" : "off"}">${STAR}</span>`)
    .join("")}</span>`;

const termsText = pkg =>
  pkg.schedule.length === 1
    ? "<b>Paid in full</b> at booking"
    : pkg.schedule
        .map((s, i) => (i ? "" : "<b>") + s.percent + "% " + esc(s.label.toLowerCase()) + (i ? "" : "</b>"))
        .join(" · ");

export function packagesHtml(catalog) {
  return catalog.packages
    .map(
      p => `
      <article class="pkg${p.featured ? " featured" : ""}" data-card>
        ${p.featured ? '<span class="pkg-badge">Most popular</span>' : ""}
        <div><h3>${esc(p.name)}</h3><p class="for">${esc(p.blurb)}</p></div>
        <div class="amount"><strong>${money(p.price * 100)}</strong><small>one-time</small></div>
        <ul>${p.features.map(f => `<li>${TICK}<span>${esc(f)}</span></li>`).join("")}${
          p.durationHours
            ? `<li>${TICK}<span><b>Delivered within ${esc(p.deliveryLabel || fmtDuration(p.durationHours))}</b></span></li>`
            : ""
        }</ul>
        <p class="terms-line">${termsText(p)}</p>
        <button class="btn${p.featured ? " primary" : ""}" type="button" data-book="${esc(p.id)}" data-primary>Book ${esc(p.name)}</button>
      </article>`
    )
    .join("");
}

export function webFromHtml(catalog) {
  const from = Math.min(...catalog.packages.map(p => p.price));
  return `<span class="from" id="web-from">Packages from ${money(from * 100)}</span>`;
}

export function ratingHtml(data) {
  if (!data?.count) return '<div class="rating-sum" id="rating-sum" hidden></div>';
  const avg = data.average.toFixed(1);
  return `<div class="rating-sum" id="rating-sum"><strong>${avg}</strong><span>${starsHtml(
    data.average,
    "Average rating " + avg + " out of 5"
  )}<br>from ${data.count} review${data.count === 1 ? "" : "s"}</span></div>`;
}

function reviewCard(r) {
  return `
      <figure class="review">
        ${starsHtml(r.rating)}
        <blockquote>${esc(r.body)}</blockquote>
        <figcaption><b>${esc(r.name)}</b>${r.role ? `<span>${esc(r.role)}</span>` : ""}
          <span>${r.verified ? '<span class="badge"><svg aria-hidden="true"><use href="#i-verified"/></svg>Verified client</span> · ' : ""}${
            r.service ? esc(r.service) + " · " : ""
          }${fmtMonth(r.at)}</span></figcaption>
      </figure>`;
}

export function reviewsBodyHtml(data, showcase) {
  const reviews = data?.reviews || [];
  const top = reviews.find(r => r.featured);
  const rest = reviews.filter(r => r !== top);

  const spotlight = top
    ? `<figure class="spotlight" id="spotlight"><span class="qmark" aria-hidden="true">&ldquo;</span><div>${starsHtml(top.rating)}
      <blockquote>${esc(top.body)}</blockquote>
      <figcaption><b>${esc(top.name)}</b>${top.role ? `<span>${esc(top.role)}</span>` : ""}${
        top.verified ? '<span class="badge"><svg aria-hidden="true"><use href="#i-verified"/></svg>Verified client</span>' : ""
      }</figcaption></div></figure>`
    : '<figure class="spotlight" id="spotlight" hidden></figure>';

  const list = `<div class="reviews" id="review-list" aria-live="polite"${rest.length ? "" : " hidden"}>${rest
    .slice(0, SHOW)
    .map(reviewCard)
    .join("")}</div>`;

  const empty = `<div class="reviews-empty" id="reviews-empty"${reviews.length ? " hidden" : ""}>
      <p>No reviews yet. Worked with us? We'd love to hear how it went.</p>
      <button class="btn primary small" type="button" data-review-open>Be the first to leave a review</button>
    </div>`;

  const more = `<div class="reviews-more" id="reviews-more"${rest.length > SHOW ? "" : " hidden"}><button class="btn small" type="button" id="reviews-more-btn">Show more reviews</button></div>`;

  const links = Object.entries(SITES)
    .map(([k, label]) => [label, safeUrl(showcase?.links?.[k])])
    .filter(([, u]) => u);
  const findUs = links.length
    ? `<div class="find-us" id="find-us"><span>Read more reviews or leave one on:</span>${links
        .map(([label, u]) => `<a class="btn small" href="${esc(u)}" target="_blank" rel="noopener">${esc(label)} ${EXT}</a>`)
        .join("")}</div>`
    : '<div class="find-us" id="find-us" hidden></div>';

  const stories = (showcase?.stories || []).filter(x => x && x.client && x.result);
  const row = (cls, t, v) => (v ? `<div class="${cls}"><dt>${t}</dt><dd>${esc(v)}</dd></div>` : "");
  const storiesHtml = `<div id="stories-wrap"${stories.length ? "" : " hidden"}>
      <div class="stories-head">
        <span class="eyebrow">Client stories</span>
        <h3>The problem, what we did, and the result.</h3>
        <p class="sub">A closer look at real projects, shared with our clients' permission.</p>
      </div>
      <div class="stories" id="stories">${stories
        .map(
          x => `
        <article class="story"${safeUrl(x.url) ? " data-card" : ""}>
          <div class="story-top"><div><h4>${esc(x.client)}</h4>${x.industry ? `<span>${esc(x.industry)}</span>` : ""}</div>${
            x.service ? `<span class="tag">${esc(x.service)}</span>` : ""
          }</div>
          <dl>${row("", "The challenge", x.challenge)}${row("", "What we did", x.solution)}${row("result", "The result", x.result)}</dl>
          ${x.quote ? `<blockquote>&ldquo;${esc(x.quote)}&rdquo;${x.person ? `<cite>${esc(x.person)}</cite>` : ""}</blockquote>` : ""}
          ${safeUrl(x.url) ? `<a class="text-link" href="${esc(x.url)}" target="_blank" rel="noopener" data-primary>See the project ${EXT}</a>` : ""}
        </article>`
        )
        .join("")}</div>
    </div>`;

  return [spotlight, list, empty, more, findUs, storiesHtml].join("\n    ");
}

// Structured data for search engines: the business plus its fixed-price packages.
// Ratings are deliberately not included: Google does not show star snippets for
// reviews a business collects about itself on its own site.
export function jsonLdHtml(catalog, showcase) {
  const data = {
    "@context": "https://schema.org",
    "@type": "ProfessionalService",
    telephone: "+1-929-255-6117",
    name: "AlphaTechForge",
    url: SITE,
    description:
      "Web design and development, cybersecurity documentation, IT support, presentations and Excel data solutions.",
    foundingDate: "2026",
    email: "hello@alphatechforge.com"
  };
  const sameAs = Object.keys(SITES).map(k => safeUrl(showcase?.links?.[k])).filter(Boolean);
  if (sameAs.length) data.sameAs = sameAs;
  if (catalog?.packages?.length) {
    data.hasOfferCatalog = {
      "@type": "OfferCatalog",
      name: "Website packages",
      itemListElement: catalog.packages.map(p => ({
        "@type": "Offer",
        name: `${p.name} website package`,
        description: [p.blurb, ...p.features].join(". ").replace(/\.\./g, "."),
        price: String(p.price),
        priceCurrency: (catalog.currency || "usd").toUpperCase(),
        url: SITE + "#packages",
        itemOffered: { "@type": "Service", name: `${p.name} website`, serviceType: "Web design and development" }
      }))
    };
  }
  // Escape "<" so text from data files can never close the script tag.
  return `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, "\\u003c")}</script>`;
}

// Replace the content between <!--ssr:name--> and <!--/ssr:name--> markers.
function fill(html, name, content) {
  const re = new RegExp(`(<!--ssr:${name}-->)[\\s\\S]*?(<!--/ssr:${name}-->)`);
  return re.test(html) ? html.replace(re, (_, a, b) => a + content + b) : html;
}

export function renderPage(html, { catalog, showcase, reviews }) {
  let out = html;
  if (catalog?.packages?.length) {
    out = fill(out, "packages", packagesHtml(catalog));
    out = fill(out, "web-from", webFromHtml(catalog));
  }
  out = fill(out, "jsonld", jsonLdHtml(catalog, showcase));
  out = fill(out, "rating", ratingHtml(reviews));
  out = fill(out, "reviews", reviewsBodyHtml(reviews, showcase));
  return out;
}
