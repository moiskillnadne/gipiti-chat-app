---
date: 2026-12-11
status: done
branch: feat/seo-dzhipiti-noindex-auth
---

# «Джипити» in the home snippet, noindex for login and register, alert on Yandex robot refusals

## Goal

Agreed in chat on 2026-12-11 after the Search Console and Yandex Webmaster review (points 1, 3 and 4 of
it).

- Yandex demand for «джипити» is 12 to 14 thousand queries a day; the home page ranks about 8th with a
  CTR near 0.3%. The site never says «Джипити»: its Cyrillic alias is «Гипити», searched about 8 times a
  day. Put «Джипити» into the home page's title, description, visible text and structured data, so the
  snippet matches the query. The page must not present itself as ChatGPT or as an official OpenAI site.
- `/login` and `/register` are in Yandex's index (`robots: index`), take a large share of the robot's
  visits and stand in search where landings should. Make them `noindex, follow`.
- From 2026-11-26 to 2026-12-08 the Yandex robot got 403 on `/`, `/register`, `/models` and landings
  through the RU proxy (Vercel's challenge) and nobody knew. Add an alert.

## Files

1. `app/(marketing)/page.tsx`: title, description, `alternateName` in the three JSON-LD blocks.
2. `components/landing/hero-section.tsx`: the subtitle names the brand as «GIPITI (Джипити)». The H1 stays
   (it is the LCP element and a design decision).
3. `app/layout.tsx`: keywords get «джипити», «Джипити»; the default title unchanged.
4. `lib/agent-discovery/markdown/home.ts` (and `skills.ts` if it repeats the brand line): keep the
   Markdown view in step with the page.
5. `app/(auth)/login/layout.tsx`, `app/(auth)/register/layout.tsx`: `robots: { index: false, follow: true }`;
   the canonical stays.
6. Tests that pin any of the above.
7. `docs/ops/ru-proxy/promtail-config.yml`: a counter `nginx_yandexbot_requests_total` for requests whose
   user agent is Yandex's crawler (YandexBot, YandexMobileBot), labelled by the stream's `status`.
8. `docs/ops/ru-proxy/alerts.yml`: `YandexBotRefused` in group `site`: 3 or more answers 403, 429 or 5xx to
   the crawler in 30 minutes (difference with 30 minutes ago, as `SiteVisitorsChallenged`, because the
   counter series appears at the first such answer). 404 is left out: the robot asks for removed pages.
9. `docs/ops/ru-proxy-monitoring.md`: the alert in the list.

## Order

Code (1 to 6) by the `coder` agent, `pnpm check`, review by the `review` agent. Then the monitoring configs
(7 to 9), applied on the proxy: back up the two files, write them in place, `promtail --dry-run`,
`promtool check rules`, `docker restart promtail`, `docker kill -s HUP prometheus`, check the rule is loaded.

## Risks

- A title change can move the page down for a while; Latin "GIPITI" stays first in the title, so brand
  queries keep matching.
- noindex on `/register` gives up the rare «джипити регистрация» query; the home page carries the brand.
- A spoofed YandexBot user agent can fire the alert; only refusals count, so a scanner hitting 404 does not.
- Review changes: no «ДжиПиТи» alias (it spells G-P-T); the FAQ question names «Джипити»; the alert subtracts per series, so it has no blind window after a promtail restart.

## Verification

- `pnpm check`.
- The home page's `<title>`, description and JSON-LD on a local build; `/login` and `/register` carry
  `noindex`.
- On the proxy: the rule is listed by Prometheus, the counter appears at `:9080/metrics` after the next
  Yandex visit.
