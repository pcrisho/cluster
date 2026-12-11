import { relocatedDocumentKey } from "./document.constants";

describe("relocatedDocumentKey", () => {
  const row = { organizationId: "org1", documentId: "doc1", version: 3 };

  it("moves a v0.2.0 key out of its page or space folder, keeping the extension", () => {
    expect(
      relocatedDocumentKey({
        ...row,
        key: "organizations/org1/pages/p1/documents/doc1/v3.pdf",
      }),
    ).toBe("organizations/org1/documents/doc1/v3.pdf");
    expect(
      relocatedDocumentKey({
        ...row,
        key: "organizations/org1/spaces/s1/documents/doc1/v3.xlsx",
      }),
    ).toBe("organizations/org1/documents/doc1/v3.xlsx");
  });

  it("leaves a key already in the document's folder", () => {
    expect(
      relocatedDocumentKey({
        ...row,
        key: "organizations/org1/documents/doc1/v3.pdf",
      }),
    ).toBeNull();
  });
});
