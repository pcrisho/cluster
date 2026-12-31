import { snippet } from "./snippet";

describe("snippet", () => {
  it("shows the text around the match, whatever its case, on one line", () => {
    const text = `${"a ".repeat(200)}Remote\nWork policy${" b".repeat(200)}`;
    const result = snippet(text, "remote work");
    expect(result).toContain("Remote Work policy");
    expect(result.startsWith("…") && result.endsWith("…")).toBe(true);
    expect(result.length).toBeLessThan(260);
  });

  it("starts at the beginning when the text does not match", () => {
    expect(snippet("Short text", "title")).toBe("Short text");
    expect(snippet("", "title")).toBe("");
  });
});
