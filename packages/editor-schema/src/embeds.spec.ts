import { parseEmbedUrl } from "./embeds";

describe("parseEmbedUrl", () => {
  it.each([
    [
      "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10",
      "youtube",
      "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ",
    ],
    [
      "https://youtube.com/shorts/dQw4w9WgXcQ",
      "youtube",
      "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ",
    ],
    [
      "https://m.youtube.com/embed/dQw4w9WgXcQ",
      "youtube",
      "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ",
    ],
    [
      "https://youtu.be/dQw4w9WgXcQ?si=abc",
      "youtube",
      "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ",
    ],
    [
      "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ",
      "youtube",
      "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ",
    ],
    [
      "https://vimeo.com/76979871",
      "vimeo",
      "https://player.vimeo.com/video/76979871",
    ],
    [
      "https://www.vimeo.com/76979871/a1b2c3d4e5",
      "vimeo",
      "https://player.vimeo.com/video/76979871?h=a1b2c3d4e5",
    ],
    [
      "https://player.vimeo.com/video/76979871?h=a1b2c3d4e5&autoplay=1",
      "vimeo",
      "https://player.vimeo.com/video/76979871?h=a1b2c3d4e5",
    ],
    [
      "https://www.loom.com/share/0123456789abcdef0123456789abcdef",
      "loom",
      "https://www.loom.com/embed/0123456789abcdef0123456789abcdef",
    ],
    [
      "https://loom.com/embed/0123456789abcdef",
      "loom",
      "https://www.loom.com/embed/0123456789abcdef",
    ],
    [
      "https://www.figma.com/design/AbCdEf1234567890/My-file?node-id=1-2&t=x",
      "figma",
      "https://embed.figma.com/design/AbCdEf1234567890?embed-host=cluster&node-id=1-2",
    ],
    [
      "https://figma.com/file/AbCdEf1234567890",
      "figma",
      "https://embed.figma.com/file/AbCdEf1234567890?embed-host=cluster",
    ],
    [
      "https://www.figma.com/proto/AbCdEf1234567890/x?node-id=12%3A34",
      "figma",
      "https://embed.figma.com/proto/AbCdEf1234567890?embed-host=cluster&node-id=12%3A34",
    ],
    [
      "https://embed.figma.com/board/AbCdEf1234567890?embed-host=other",
      "figma",
      "https://embed.figma.com/board/AbCdEf1234567890?embed-host=cluster",
    ],
    [
      "https://drive.google.com/file/d/1AbC-dEf_123/view?usp=sharing",
      "google-drive",
      "https://drive.google.com/file/d/1AbC-dEf_123/preview",
    ],
  ])("accepts %s", (raw, provider, embedUrl) => {
    expect(parseEmbedUrl(raw)).toEqual({
      provider,
      url: raw,
      embedUrl,
    });
  });

  it("trims the input", () => {
    expect(parseEmbedUrl("  https://youtu.be/dQw4w9WgXcQ \n")?.url).toBe(
      "https://youtu.be/dQw4w9WgXcQ",
    );
  });

  it.each([
    "http://www.youtube.com/watch?v=dQw4w9WgXcQ",
    "https://youtube.com.evil.com/watch?v=dQw4w9WgXcQ",
    "https://evilyoutube.com/watch?v=dQw4w9WgXcQ",
    "https://user:pass@www.youtube.com/watch?v=dQw4w9WgXcQ",
    "https://www.youtube.com/watch?v=short",
    "https://vimeo.com/channels/staffpicks",
    "https://vimeo.com/76979871/bad hash",
    "https://player.vimeo.com/video/abc",
    "https://www.loom.com/share/",
    "https://www.loom.com/other/abc",
    "https://drive.google.com/drive/folders/abc",
    "https://www.figma.com/community/file/AbCdEf1234567890",
    "https://www.figma.com/design/short",
    "https://www.figma.com/design/AbCdEf1234567890?node-id=1%22onload%3D",
    "https://www.figma.com/design/AbCdEf1234567890?node-id=<script>",
    "https://figma.com.evil.com/design/AbCdEf1234567890",
    "https://contoso.sharepoint.com/:v:/s/team/EabcDEF",
    "https://youtu.be/dQw4w\n9WgXcQ",
    "https://youtu.be/dQw4w9WgXcQ?x=1\t)<script>",
    "https://www.youtube.com/watch?v=dQw4w9WgXcQ&x=a b",
    "javascript:alert(1)",
    "data:text/html,hi",
    "/relative/path",
    "not a url",
    "",
  ])("rejects %s", (raw) => {
    expect(parseEmbedUrl(raw)).toBeNull();
  });

  it("rejects non-strings and URLs over 2000 characters", () => {
    expect(parseEmbedUrl(undefined)).toBeNull();
    expect(parseEmbedUrl(42)).toBeNull();
    expect(
      parseEmbedUrl(`https://youtu.be/dQw4w9WgXcQ?x=${"a".repeat(2000)}`),
    ).toBeNull();
  });
});
