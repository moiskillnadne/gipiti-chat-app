# Analytics components

Read `core/analytics/CLAUDE.md` before changing anything here.

- `AnalyticsPageViews` also sends `page_engaged` once per page view, when the page is left (another path, or `pagehide`), through `trackOnPath` because the address has already changed by then.
- `SectionViews` reports the `[data-section]` elements of its page as `section_viewed`; mount it after the sections and give each a snake_case id.
