---
status: done
---

# Remove the location and other personal metadata from attached photos

## Goal

A photo attached on the website keeps its EXIF GPS position, camera serial number, IPTC and XMP. It
goes to the public Blob store and to the model's provider. Proved on 2026-12-31 in the local app: a
small JPEG and a PNG with GPS came back from the store byte for byte.

After the change the website sends a picture without them. The pixels are not re-encoded, a rotated
photo stays upright, the colour profile stays.

Project files are not concerned: only PDF, DOCX and text are accepted there. The browser already drops
the metadata of a picture it re-encodes (WebP, AVIF, HEIC, a JPEG over 1.5 MB that gets a fifth smaller).

## Where: the browser, not the server

- **Browser (chosen).** The position never leaves the device. No network cost, a few milliseconds.
  It covers the website only; the mobile app has its own fix in its repository, and another client of
  API v1 sends what it sends.
- **Server, at `complete`.** Covers every client, but the bytes are already in the public store, and the
  original may not be deleted there: while it exists the store refuses a second `PUT` to its pathname
  (`server/modules/uploads/CLAUDE.md`). So the copy with GPS would stay next to the clean one, and each
  photo would cost one more download (up to 15 s) and one more write (up to 20 s).

## Files

- `client/shared/images/metadata/`: `exif-orientation.ts` (read the orientation, build an EXIF block that
  holds only it), `strip-jpeg.ts`, `strip-png.ts`, `strip-webp.ts`, `remove-image-metadata.ts`.
- `client/shared/images/to-sendable-image.ts`: a picture that is sent as it was picked goes through
  `removeImageMetadata`.
- Tests next to them, with a real JPEG that has GPS and a rotation.
- `client/shared/api/CLAUDE.md`, `server/modules/uploads/CLAUDE.md`.

## Rules of the cut

- The format is told by the first bytes, not by the declared type or the name.
- A HEIC, HEIF, AVIF or TIFF file under another name or type (a `.jpg`, say) is told by its first
  bytes and converted like any other. If that fails it is sent under its real type, which the server
  refuses before any byte leaves.
- A JPEG, PNG or WebP that cannot be cleaned is not sent at all.
- Allow lists, not deny lists: an unknown block is dropped. JPEG keeps everything that is not APPn or a
  comment, plus JFIF, the ICC profile and Adobe's colour marker. PNG keeps critical chunks and the ones
  about colour, transparency, density and animation. WebP keeps image, alpha, animation and ICC chunks.
- Everything after the end of the picture is dropped: phones put a second picture or a video there
  (Motion Photo), with a position of its own.
- An orientation other than 1 is written back as an EXIF block with that one tag.
- A cut never fails: a damaged file is cut as far as it can be read.

## Order

One PR: code and tests, `review`, a check in the running app, then the owner's yes before the merge.

## Risks

- A valid picture broken by the parser: pixels before and after are compared for baseline, progressive,
  CMYK, restart markers and files from other encoders.
- A photo on its side: the rotation is compared after decoding, in tests and in the browser.
- Files already stored are not touched.

## Verification

`pnpm check`; the same attach scenario as in the proof, with the stored file read by `exiftool`.

## Known limits

- Rare formats named `.jpg` (PSD, JPEG XL, camera RAW that does not start as TIFF) are not recognised
  and go out as they are. Refusing every unknown file would also refuse ones that work today, such as a
  GIF named `.jpg`. A HEIC named `.txt` is stored as text, as before.
- The read of a file has no time limit of its own: a cloud file that never arrives stays "uploading".
- Metadata inside PDF, DOCX and PPTX files (a photo in a document) is not touched.
- An iPhone HDR photo sent as picked loses its HDR layer, which is a second picture after the first.
- Pictures stored before the change keep what they had.

## Checked

In the local app on 2026-12-31, stored files read with `exiftool`: a JPEG and a PNG with GPS lost it and
kept the rotation and the P3 profile, and Chromium and WebKit draw them as before. A HEIC renamed to
`.jpg` is refused with a message in Chromium (415, no bytes sent) and converted in WebKit.
