import {
  acceptAttribute,
  bodyUploadKind,
  catalogType,
  documentType,
  fileTypeLabel,
  uploadProblemCode,
} from "./file-types"

const MB = 1024 * 1024
const file = (name: string, type: string, size = 1000) => ({
  name,
  type,
  size,
})

describe("catalogType", () => {
  it("goes by the extension, whatever the browser declares", () => {
    expect(catalogType(file("photo.png", "image/jpeg"))?.mime).toBe("image/png")
    expect(catalogType(file("evil.html", "text/plain"))).toBeNull()
  })

  it("goes by the declared type when the name has no extension", () => {
    expect(catalogType(file("image", "image/png"))?.mime).toBe("image/png")
  })

  it("needs no declared type", () => {
    expect(catalogType(file("report.pbix", ""))?.mime).toBe(
      "application/vnd.ms-powerbi"
    )
    expect(
      catalogType(file("Report.PBIT", "application/octet-stream"))?.label
    ).toBe("Power BI template")
  })

  it("is null for a type outside the catalog", () => {
    expect(catalogType(file("setup.exe", "application/x-msdownload"))).toBe(
      null
    )
  })
})

describe("bodyUploadKind", () => {
  it.each([
    ["a.jpg", "image/jpeg"],
    ["a.png", "image/png"],
    ["a.webp", "image/webp"],
    ["a.gif", "image/gif"],
    ["a.bmp", "image/bmp"],
    ["a.avif", "image/avif"],
  ])("sends %s to the image upload", (name, type) => {
    expect(bodyUploadKind(file(name, type))).toBe("image")
  })

  it.each([
    ["IMG_0001.HEIC", "image/heic"],
    ["IMG_0001.heic", ""],
    ["logo.svg", "image/svg+xml"],
    ["a.pdf", "application/pdf"],
    ["a.tiff", "image/tiff"],
    ["a.exe", "application/x-msdownload"],
  ])("sends %s to the file-card upload", (name, type) => {
    expect(bodyUploadKind(file(name, type))).toBe("document")
  })
})

describe("uploadProblemCode", () => {
  it("accepts an inline image as an image and as a document", () => {
    expect(uploadProblemCode("image", file("a.gif", "image/gif"))).toBeNull()
    expect(uploadProblemCode("document", file("a.gif", "image/gif"))).toBeNull()
  })

  it("rejects a download-only image in the body", () => {
    expect(uploadProblemCode("image", file("a.heic", "image/heic"))).toBe(
      "IMAGE_TYPE_UNSUPPORTED"
    )
    expect(
      uploadProblemCode("document", file("a.heic", "image/heic"))
    ).toBeNull()
  })

  it("rejects an unknown type", () => {
    expect(uploadProblemCode("document", file("a.exe", ""))).toBe(
      "FILE_TYPE_UNSUPPORTED"
    )
  })

  it("rejects a file over its kind's limit", () => {
    expect(
      uploadProblemCode("image", file("a.jpg", "image/jpeg", 21 * MB))
    ).toBe("IMAGE_TOO_LARGE")
    expect(
      uploadProblemCode("document", file("a.jpg", "image/jpeg", 21 * MB))
    ).toBeNull()
    expect(
      uploadProblemCode("document", file("a.pdf", "application/pdf", 51 * MB))
    ).toBe("FILE_TOO_LARGE")
  })

  it("accepts a file exactly at the limit", () => {
    expect(
      uploadProblemCode("image", file("a.png", "image/png", 20 * MB))
    ).toBeNull()
  })
})

describe("uploadProblemCode for lesson videos", () => {
  it("accepts MP4 and WebM up to 1 GB", () => {
    expect(uploadProblemCode("video", file("intro.mp4", "video/mp4"))).toBe(
      null
    )
    expect(uploadProblemCode("video", file("intro.webm", ""))).toBe(null)
    expect(
      uploadProblemCode("video", file("intro.mp4", "video/mp4", 1024 * MB))
    ).toBe(null)
  })

  it("rejects other videos, documents and anything over 1 GB", () => {
    expect(
      uploadProblemCode("video", file("clip.mov", "video/quicktime"))
    ).toBe("VIDEO_TYPE_UNSUPPORTED")
    expect(
      uploadProblemCode("video", file("notes.pdf", "application/pdf"))
    ).toBe("VIDEO_TYPE_UNSUPPORTED")
    expect(
      uploadProblemCode("video", file("intro.mp4", "video/mp4", 1024 * MB + 1))
    ).toBe("VIDEO_TOO_LARGE")
    // A video is not a document either.
    expect(uploadProblemCode("document", file("intro.mp4", "video/mp4"))).toBe(
      "FILE_TYPE_UNSUPPORTED"
    )
  })
})

describe("code files", () => {
  const python = file("a.py", "text/x-python")

  it("are refused while their group is off", () => {
    expect(uploadProblemCode("attachment", python, [])).toBe(
      "FILE_TYPE_DISABLED"
    )
    expect(uploadProblemCode("attachment", python, ["scripts"])).toBe(
      "FILE_TYPE_DISABLED"
    )
    expect(uploadProblemCode("attachment", python, ["code"])).toBeNull()
  })

  it("an unknown extension stays refused with every group on", () => {
    expect(
      uploadProblemCode("attachment", file("a.exe", "text/plain"), [
        "code",
        "scripts",
      ])
    ).toBe("FILE_TYPE_UNSUPPORTED")
  })

  it("the file picker offers only the groups that are on", () => {
    const offered = acceptAttribute("attachment", ["code"]).split(",")
    expect(offered).toContain(".py")
    expect(offered).toContain(".pdf")
    expect(offered).not.toContain(".js")
    expect(acceptAttribute("attachment", []).split(",")).not.toContain(".py")
  })

  it("are told apart by name, as long as it agrees with what is stored", () => {
    expect(documentType("a.py", "text/plain")?.group).toBe("code")
    expect(documentType("a.txt", "text/plain")?.group).toBeUndefined()
    expect(documentType("a.py", "application/pdf")?.mime).toBe(
      "application/pdf"
    )
  })

  it("are labelled with their extension", () => {
    expect(fileTypeLabel("text/plain", "consulta.SQL")).toBe("SQL")
  })
})
