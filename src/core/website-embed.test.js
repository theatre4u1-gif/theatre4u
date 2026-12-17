import { describe, it, expect } from "vitest";
import { buildEmbedCode } from "./website-embed.jsx";

describe("buildEmbedCode", () => {
  it("basic embed for a program", () => {
    expect(buildEmbedCode({ appUrl: "https://theatre4u.org", slug: "ovhs" })).toBe(
      '<div id="t4u-widget"></div>\n<script src="https://theatre4u.org/widget.js"\n        data-org="ovhs"\n        data-target="t4u-widget"></script>');
  });
  it("rent-only adds data-mode", () => {
    const c = buildEmbedCode({ appUrl: "https://artstracker.org", slug: "lincoln-high", rentOnly: true });
    expect(c).toContain('src="https://artstracker.org/widget.js"');
    expect(c.trim().endsWith('data-mode="rent"></script>')).toBe(true);
  });
  it("slug cannot break out of the attribute", () => {
    expect(buildEmbedCode({ appUrl: "https://theatre4u.org", slug: 'x"><script>alert(1)</script>' })).toContain('data-org="xscriptalert1script"');
  });
});

import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { WebsiteEmbedCard } from "./website-embed.jsx";
const html = (p) => renderToStaticMarkup(React.createElement(WebsiteEmbedCard, { appUrl: "https://theatre4u.org", exchangeName: "Backstage Exchange", ...p }));

describe("WebsiteEmbedCard", () => {
  it("asks to make the profile public first", () => {
    const h = html({ slug: "ovhs", isPublic: false, isPro: true });
    expect(h).toContain("Turn your profile to Public");
    expect(h).not.toContain("widget.js");
  });
  it("asks to save the profile when there is no slug", () => {
    expect(html({ slug: "", isPublic: true, isPro: false })).toContain("Save your profile first");
  });
  it("free plan: code + Pro explanation, no rent-only option", () => {
    const h = html({ slug: "ovhs", isPublic: true, isPro: false, listedCount: 3 });
    expect(h).toContain("data-org=&quot;ovhs&quot;");
    expect(h).toContain("On Pro, visitors can search");
    expect(h).not.toContain("Only show items for rent");
  });
  it("pro plan: rent-only option; empty-listing hint", () => {
    const h = html({ slug: "ovhs", isPublic: true, isPro: true, listedCount: 0 });
    expect(h).toContain("Only show items for rent");
    expect(h).toContain("List items on the Backstage Exchange");
  });
});
