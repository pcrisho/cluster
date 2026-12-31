import {
  TEXT_MAX_BYTES,
  decodeTextFile,
  editBlock,
  encodeTextFile,
  saveBlock,
} from "./text-file"

const utf8 = (s: string) => new TextEncoder().encode(s)
const utf16 = (s: string, big = false) => {
  const bytes = [0xfeff, ...Array.from(s, (c) => c.charCodeAt(0))].flatMap(
    (u) => (big ? [u >> 8, u & 0xff] : [u & 0xff, u >> 8])
  )
  return Uint8Array.from(bytes)
}

describe("decodeTextFile", () => {
  it("reads UTF-8 with and without BOM", () => {
    expect(decodeTextFile(utf8("año\n"))).toEqual({
      text: "año\n",
      encoding: "utf-8",
      bom: false,
      eol: "\n",
      mixedEol: false,
    })
    expect(
      decodeTextFile(Uint8Array.from([0xef, 0xbb, 0xbf, ...utf8("año")]))
    ).toMatchObject({ text: "año", encoding: "utf-8", bom: true })
  })

  it("falls back to Windows-1252 when the bytes are not UTF-8", () => {
    expect(decodeTextFile(Uint8Array.from([0x61, 0xf1, 0x6f]))).toMatchObject({
      text: "año",
      encoding: "windows-1252",
      bom: false,
    })
  })

  it("reads UTF-16 by its BOM, in both byte orders", () => {
    expect(decodeTextFile(utf16("año"))).toMatchObject({
      text: "año",
      encoding: "utf-16le",
      bom: true,
    })
    expect(decodeTextFile(utf16("año", true))).toMatchObject({
      text: "año",
      encoding: "utf-16be",
      bom: true,
    })
  })

  it("normalizes line endings and remembers the file's own", () => {
    expect(decodeTextFile(utf8("a\r\nb\r\n"))).toMatchObject({
      text: "a\nb\n",
      eol: "\r\n",
      mixedEol: false,
    })
    expect(decodeTextFile(utf8("a\rb"))).toMatchObject({
      text: "a\nb",
      eol: "\r",
      mixedEol: false,
    })
    expect(decodeTextFile(utf8("a\r\nb\r\nc\n"))).toMatchObject({
      text: "a\nb\nc\n",
      eol: "\r\n",
      mixedEol: true,
    })
  })

  it("reads an empty file", () => {
    expect(decodeTextFile(new Uint8Array())).toMatchObject({
      text: "",
      eol: "\n",
      mixedEol: false,
    })
  })
})

describe("encodeTextFile", () => {
  const bom = [0xef, 0xbb, 0xbf]

  it.each([
    ["UTF-8", utf8("año\nb\n")],
    ["UTF-8 with BOM", Uint8Array.from([...bom, ...utf8("año\n")])],
    ["CRLF", utf8("a\r\nb\r\n")],
    ["CR", utf8("a\rb\r")],
    ["an empty file", new Uint8Array()],
  ])("gives back the same bytes for %s", (_, bytes) => {
    const source = decodeTextFile(bytes)
    expect([...encodeTextFile(source.text, source)]).toEqual([...bytes])
  })

  it("changes only the edited line of a CRLF file with BOM", () => {
    const source = decodeTextFile(
      Uint8Array.from([...bom, ...utf8("a\r\nb\r\nc\r\n")])
    )
    expect([
      ...encodeTextFile(source.text.replace("b", "año"), source),
    ]).toEqual([...bom, ...utf8("a\r\naño\r\nc\r\n")])
  })

  it("unifies mixed line endings with the one the file uses most", () => {
    const source = decodeTextFile(utf8("a\r\nb\r\nc\n"))
    expect([...encodeTextFile(source.text, source)]).toEqual([
      ...utf8("a\r\nb\r\nc\r\n"),
    ])
  })
})

describe("editBlock", () => {
  const all = {
    canWrite: true,
    formatEnabled: true,
    isCurrent: true,
    encoding: "utf-8",
  } as const

  it("lets the current UTF-8 version of an enabled format be edited", () => {
    expect(editBlock(all)).toBeNull()
  })

  it("says the first reason that applies", () => {
    const encoding = { ...all, encoding: "windows-1252" } as const
    const format = { ...encoding, formatEnabled: false }
    const old = { ...format, isCurrent: false }
    expect(editBlock(encoding)).toBe("encoding")
    expect(editBlock(format)).toBe("format-disabled")
    expect(editBlock(old)).toBe("old-version")
    expect(editBlock({ ...old, canWrite: false })).toBe("no-access")
  })
})

describe("saveBlock", () => {
  const changed = { saving: false, text: "b", savedText: "a", bytes: 1 }

  it("lets a change up to the limit be saved", () => {
    expect(saveBlock({ ...changed, bytes: TEXT_MAX_BYTES })).toBeNull()
  })

  it("stops a second save, a save without changes and a text over the limit", () => {
    const tooLarge = { ...changed, bytes: TEXT_MAX_BYTES + 1 }
    expect(saveBlock(tooLarge)).toBe("too-large")
    expect(saveBlock({ ...tooLarge, savedText: "b" })).toBe("unchanged")
    expect(saveBlock({ ...tooLarge, saving: true })).toBe("saving")
  })
})
