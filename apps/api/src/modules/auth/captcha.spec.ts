import { captchaPassed } from "./captcha";

const answer = (body: unknown, ok = true) =>
  jest.fn().mockResolvedValue({ ok, json: async () => body } as Response);

describe("captchaPassed", () => {
  it("skips the check when no secret is configured", async () => {
    const fetchFn = answer({ success: false });
    expect(await captchaPassed(undefined, undefined, null, fetchFn)).toBe(true);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("refuses a missing token without asking Cloudflare", async () => {
    const fetchFn = answer({ success: true });
    expect(await captchaPassed("secret", undefined, null, fetchFn)).toBe(false);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("passes only on a clear success, sending the secret, token and address", async () => {
    const fetchFn = answer({ success: true });
    expect(await captchaPassed("secret", "tok", "203.0.113.7", fetchFn)).toBe(
      true,
    );
    const body = (fetchFn.mock.calls[0][1] as RequestInit)
      .body as URLSearchParams;
    expect(Object.fromEntries(body)).toEqual({
      secret: "secret",
      response: "tok",
      remoteip: "203.0.113.7",
    });
    expect(await captchaPassed("secret", "tok", null, answer({}))).toBe(false);
    expect(
      await captchaPassed("secret", "tok", null, answer({ success: "yes" })),
    ).toBe(false);
  });

  it("fails closed on an HTTP error, a network error or a timeout", async () => {
    expect(
      await captchaPassed("s", "t", null, answer({ success: true }, false)),
    ).toBe(false);
    expect(
      await captchaPassed(
        "s",
        "t",
        null,
        jest.fn().mockRejectedValue(new Error("timeout")),
      ),
    ).toBe(false);
  });
});
