# Analytics client

Read `core/analytics/CLAUDE.md` before changing anything here.

- `first-party-sink.ts` registers its `pagehide` listener at module import, before any component's: an event tracked while the page is being left is sent at once. It does nothing for `navigator.webdriver` unless the `__gipitiAnalytics` test hook exists.
- Anything that counts a page as seen goes through `whenPageActivated` (`prerender.ts`); the tracker already does for its own calls.
- `page_viewed` is produced by that sink from `page()`, not by `track()`, so it is not a Metrika goal.
