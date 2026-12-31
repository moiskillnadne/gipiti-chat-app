---
status: in-progress
branch: feat/landing-media-refresh
---

# Медиа примеров на страницах моделей

## Context

Примеры на страницах фото- и видеомоделей слабые: часть картинок невыразительна или несёт знак GIPITI, часть роликов неудачна, у части страниц примеров нет.

## Goal

На каждой странице фото- и видеомодели стоят сильные примеры без знака GIPITI, сделанные самой этой моделью.

## Order of work

1. Этот PR (сделано напрямую через AI Gateway самими моделями):
   - 36 картинок на 9 страницах фотомоделей;
   - 4 ролика Veo 3.1, у которой примеров не было;
   - замена 11 слабых роликов.
2. Ждёт:
   - 12 страниц видеомоделей без единого примера: kling-3-0, kling-3-0-image-to-video, wan-3-0, grok-imagine-video, grok-imagine-video-lite, flux-3-video, kling-2-6, kling-2-5-turbo, seedance-2-5-flash, seedance-2-5, seedance-2-0, seedance-2-0-fast;
   - две оставшиеся карточки: кот у seedance-2-6-flash и путешественник у happywan;
   - ориентировочная стоимость около 40 $.
3. Посадочная «оживление фото» по-прежнему показывает три прежних ролика: новые сделаны не из тех исходных картинок, что стоят в парах. Чтобы обновить пары, ролики нужно сделать из этих картинок.

## Files

- `lib/marketing/model-landings/*.ts`, `public/images/model-landings/`, `public/videos/model-landings/`
- `lib/marketing/task-landings/animate.ts`, `samples.ts`: прежние пары «картинка и ролик»
- `docs/experiments/landing-v2.md`: запись об изменении во время теста

## Risks

- Изменение видно в обеих версиях теста `site_v2`.
- Примеры Veo 3.1 появляются в витрине раздела видео и в списке моделей нового дизайна.

## Verification

`pnpm check`; после выката открыть страницы моделей, раздел видео и `/neiroset-dlya-ozhivleniya-foto` в обеих версиях.
