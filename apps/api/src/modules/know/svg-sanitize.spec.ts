import { InvalidSvgError, sanitizeSvg } from "./svg-sanitize";

const svg = (inner: string, attrs = "") =>
  `<svg xmlns="http://www.w3.org/2000/svg"${attrs}>${inner}</svg>`;

describe("sanitizeSvg", () => {
  it("keeps drawing elements, text and embedded fonts", () => {
    const input = svg(
      '<defs><style class="style-fonts">@font-face { font-family: X; src: url(data:font/woff2;base64,AAAA); }</style></defs><g transform="translate(1 2)"><rect x="1" width="5" fill="#fff"/><text>a &lt; b</text><image href="data:image/png;base64,iVBO"/></g>',
      ' viewBox="0 0 10 10"',
    );
    const out = sanitizeSvg(input);
    expect(out).toContain('viewBox="0 0 10 10"');
    expect(out).toContain("@font-face");
    expect(out).toContain('<rect x="1" width="5" fill="#fff">');
    expect(out).toContain("a &lt; b");
    expect(out).toContain('href="data:image/png;base64,iVBO"');
  });

  it("drops scripts, foreign content, handlers and dangerous references", () => {
    const out = sanitizeSvg(
      svg(
        '<script>alert(1)</script><foreignObject><div>x</div></foreignObject><animate attributeName="href" to="javascript:alert(1)"/><rect onload="alert(1)" style="fill:url(https://evil.example/x)"/><a href="javascript:alert(1)"><text>t</text></a><image href="https://evil.example/x.png"/><use xlink:href="#ok"/><style>@import url(https://evil.example/a.css);</style>',
      ),
    );
    expect(out).not.toMatch(
      /script|foreignObject|animate|onload|evil|javascript|@import/,
    );
    expect(out).toContain("<a><text>t</text></a>");
    expect(out).toContain('<use xlink:href="#ok">');
  });

  it("refuses what is not a well-formed SVG document", () => {
    for (const bad of [
      "<html></html>",
      "<svg",
      "not xml",
      '<!DOCTYPE svg [<!ENTITY x "y">]><svg/>',
      "<svg><g></svg>",
    ])
      expect(() => sanitizeSvg(bad)).toThrow(InvalidSvgError);
  });

  it("refuses an SVG over the size limit", () => {
    expect(() => sanitizeSvg(svg("x".repeat(2 * 1024 * 1024)))).toThrow(
      /too large/,
    );
  });
});
