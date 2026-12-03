// Homepage ("/"): serve index.html with packages, reviews, review links, client stories
// and structured data already filled in, so search engines see them without running JavaScript.
// If anything goes wrong, the plain static page is served instead.
import { renderPage } from "./_lib/render.js";
import { loadPublicReviews } from "./api/reviews.js";

export const onRequestGet = async ({ request, env, next }) => {
  // Ask for the full static page (not a 304), since the filled-in content can change.
  const headers = new Headers(request.headers);
  headers.delete("If-None-Match");
  headers.delete("If-Modified-Since");
  const res = await next(new Request(request.url, { method: "GET", headers }));
  if (res.status !== 200 || !(res.headers.get("Content-Type") || "").includes("text/html")) return res;

  try {
    const origin = new URL(request.url).origin;
    const getJson = async path => {
      try {
        const r = await env.ASSETS.fetch(new Request(origin + path));
        return r.ok ? await r.json() : null;
      } catch {
        return null;
      }
    };
    const [html, catalog, showcase, reviews] = await Promise.all([
      res.clone().text(),
      getJson("/catalog.json"),
      getJson("/showcase.json"),
      loadPublicReviews(env)
    ]);
    const out = new Headers(res.headers);
    out.delete("Content-Length");
    out.delete("ETag");
    out.delete("Last-Modified");
    out.set("Cache-Control", "public, max-age=0, must-revalidate");
    return new Response(renderPage(html, { catalog, showcase, reviews }), { status: 200, headers: out });
  } catch (err) {
    console.error("Homepage render error", err?.message);
    return res;
  }
};
