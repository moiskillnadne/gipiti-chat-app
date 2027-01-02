# The Android app's release

### Release of the Android app (`lib/app-release/`)

`published-release.ts` is the one source of what the site says and gives out: `/app` and its downloads
(`app/(app-page)/`, `components/app-page/`), the row in the account, the sitemap, the Markdown view, and
`clients.android` of `GET /api/v1/config`. Sizes, dates, «Android 7.0 и новее», file names and checksums are
computed from it; never type them into a text. With `null` there is nothing: `/app` is 404.

Who sees it: the flag `isAppPageEnabled` (a listed user, then everyone). The sitemap, the Markdown view and
`/config` ask for no user, so they follow only once it is on for everyone.

The footers of both versions of the public site link to `/app` («Приложение»). The link has no flag, because
those pages are cached: it may be live only while `/app` is open to everyone.

**Publish**
1. Build the app; the folder holds `release.json` (`{version, code, channel, files: [{name, abi, bytes,
   sha256, minSdk}]}`) and the `.apk` files. A file's name holds the version.
2. `BLOB_READ_WRITE_TOKEN=<production store> pnpm exec tsx scripts/upload-app-release.ts <folder>`. It checks
   sizes and checksums, refuses a file that is already there, and prints the release.
3. Paste the printed object into `published-release.ts`, add `notes` («Что нового», may stay empty), check
   `date`, and open a PR. `pnpm test:unit` checks the object against the schema.
4. After the deploy check the download in a browser, then install on a phone. `curl` from outside Russia
   gets 429 from the firewall (Bot Protection); through our proxy it works:
   `curl -sI --resolve gipiti.ru:443:<proxy address> https://gipiti.ru/app/android` answers 302 (the proxy's
   address is in `docs/ops/ru-front-read.md`). The `Location` must answer with `content-disposition:
   attachment` and `content-type: application/vnd.android.package-archive`.

The build's `channel` must be `site`: the script refuses any other.

An upload that stopped half way: delete what it left in the store's folder `app-releases/android/<version>-<code>/`
and run it again.

**Take back**
- For a while: `isDownloadPaused: true` in the release. The page says the file cannot be had, the downloads are
  404, `/config` goes back to the `APP_ANDROID_*` variables.
- For good: `PUBLISHED_RELEASE = null` or the previous release. A phone that installed the file keeps it.
- The switch without a deploy: turn the flag off.
- The footers keep the link. While the download is paused it leads to the page that says so. With `null` or
  the flag off it leads to the 404 page: if that is for longer than a moment, remove the link from both footers
  in one PR and note the date in `docs/experiments/landing-v2.md`.

**Stopping old versions.** `/config` takes `updateUrl` from the release, the 426 answer does not: it reads the
variable. So set `APP_ANDROID_UPDATE_URL=https://gipiti.ru/app?from=app` **before** anybody raises
`APP_ANDROID_MIN_SUPPORTED_VERSION`.

The files are referred to by nothing in the database; `scripts/find-orphan-blobs.ts` leaves `app-releases/`
alone.

For a local check and the browser tests `APP_RELEASE_SAMPLE=1` (or `paused`) puts `sample-release.ts` in place
of the published one, outside production and Vercel only.
