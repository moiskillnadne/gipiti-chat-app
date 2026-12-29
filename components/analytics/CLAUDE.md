# Analytics components

Read `core/analytics/CLAUDE.md` before changing anything here.

- `AnalyticsPageViews` also sends `page_engaged` when the page is hidden or left (another path, or `pagehide`), cumulative per `viewId`, through `trackOnPath` because the address may have changed by then. `pageshow` with `persisted` starts a new view and a new `page_viewed`.
- `SectionViews` reports the `[data-section]` elements of its page as `section_viewed`; mount it after the sections and give each a snake_case id.
