import { contactEmail, undeliverable } from "./contact-email";

describe("contactEmail", () => {
  it("is the external address of an external member row, else the email", () => {
    expect(
      contactEmail({
        email: "ext-1@external.invalid",
        externalEmail: "ana@mail.com",
      }),
    ).toBe("ana@mail.com");
    expect(contactEmail({ email: "ana@corp.com", externalEmail: null })).toBe(
      "ana@corp.com",
    );
    expect(contactEmail({ email: "ana@corp.com" })).toBe("ana@corp.com");
  });
});

describe("undeliverable", () => {
  it("is true only for the reserved .invalid TLD", () => {
    expect(undeliverable("ext-1@external.invalid")).toBe(true);
    expect(undeliverable(" EXT-1@External.INVALID ")).toBe(true);
    expect(undeliverable("ana@invalid.com")).toBe(false);
    expect(undeliverable("ana@mail.com")).toBe(false);
  });
});
