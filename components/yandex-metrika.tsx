/** biome-ignore-all lint/performance/noImgElement: Yandex Metrika tracking pixel requires img element */
/** biome-ignore-all lint/nursery/useImageSize: Yandex Metrika tracking pixel dimensions not needed */
"use client";

import Script from "next/script";
import { useLayoutEffect } from "react";
import { INVITE_CODE_IN_URL } from "@/client/shared/analytics/mask-invite-code";
import {
  HIDE_CONTENT_CLASS,
  installWebvisorGuard,
} from "@/client/shared/analytics/webvisor-mask";
import { YANDEX_METRIKA_COUNTER_ID } from "@/client/shared/analytics/yandex-metrika-config";

const INIT_OPTIONS = `{ssr:true, webvisor:true, clickmap:true, ecommerce:"dataLayer", referrer: document.referrer.replace(${INVITE_CODE_IN_URL}, "/i"), url: location.href.replace(${INVITE_CODE_IN_URL}, "/i"), accurateTrackBounce:true, trackLinks:true}`;

// Next's inline data scripts hold the props of a page (chats, memory facts) and
// Webvisor records their text. By `load` all of them are in the page, and the
// tag (`lazyOnload`) has not read it yet.
const HIDE_INLINE_SCRIPTS = `
  (function(){
    function hide(){
      document.querySelectorAll('script:not([src])').forEach(function(script){
        script.classList.add('${HIDE_CONTENT_CLASS}');
      });
    }
    if (document.readyState === 'complete') { hide(); } else { window.addEventListener('load', hide); }
  })();`;

// The queue stub and `init` run before hydration (`beforeInteractive`, which
// Next honours from a component rendered by the root layout), so `ym` exists
// before any React effect: goals and hits sent by the analytics layer from the
// first effects wait in Metrika's own queue until the tag loads.
const QUEUE_AND_INIT_SCRIPT = `${HIDE_INLINE_SCRIPTS}
  window.ym = window.ym || function(){(window.ym.a = window.ym.a || []).push(arguments)};
  window.ym.l = 1*new Date();
  ym(${YANDEX_METRIKA_COUNTER_ID}, 'init', ${INIT_OPTIONS});`;

export function YandexMetrika() {
  // Before the tag: `next/script` asks for it from an effect, after `load`.
  useLayoutEffect(() => installWebvisorGuard(document), []);

  return (
    <>
      <Script
        // biome-ignore lint/security/noDangerouslySetInnerHtml: Required for Yandex Metrika initialization script
        dangerouslySetInnerHTML={{ __html: QUEUE_AND_INIT_SCRIPT }}
        id="yandex-metrika-init"
        strategy="beforeInteractive"
      />
      <Script
        id="yandex-metrika-tag"
        // The 250 KB tag (webvisor included) used to run right as the page
        // hydrated; after `load` it no longer competes with first paint.
        src={`https://mc.yandex.ru/metrika/tag.js?id=${YANDEX_METRIKA_COUNTER_ID}`}
        strategy="lazyOnload"
      />
      <noscript>
        <div>
          <img
            alt=""
            src={`https://mc.yandex.ru/watch/${YANDEX_METRIKA_COUNTER_ID}`}
            style={{ position: "absolute", left: "-9999px" }}
          />
        </div>
      </noscript>
    </>
  );
}
