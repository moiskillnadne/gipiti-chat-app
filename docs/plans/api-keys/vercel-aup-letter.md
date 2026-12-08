# Письмо в Vercel: допустимо ли выдавать пользователям ключи поверх AI Gateway

Черновик. Отправляет владелец: через обращение в поддержку из аккаунта команды
(vercel.com/help) или своему контакту в Vercel. В квадратных скобках то, что нужно
подставить. Ответ нужен письменный: он условие открытия фичи для всех.

---

**Subject:** AI Gateway: is a per-user API key feature for our own customers allowed under the AUP?

Hello,

We run [product name], a consumer AI chat application hosted on Vercel
(team: [team slug], project: [project name]). All model calls already go through
Vercel AI Gateway from our server code; users pay us per request from a prepaid balance.

We plan to add one feature and want to confirm it complies with the Acceptable Use
Policy (version of 21 April 2026) before we open it to all users.

**The feature.** A signed-in user of our product can create a personal API key in
their account. With that key they call an OpenAI-compatible endpoint on our own domain
(`/v1/chat/completions`, `/v1/responses`, `/v1/models`) from third-party tools such as
code editors or automation tools. Our server authenticates the key, checks the user's
balance and limits, forwards the request to AI Gateway with our own Gateway credential,
and charges the user's balance. The Gateway credential never leaves our servers.

**What we do to prevent abuse.**

- Keys are issued only to registered accounts with a verified email and a prepaid
  balance; disposable email domains are refused at sign-up.
- Per-key and per-account rate limits, a cap on concurrent requests, an optional
  monthly spend limit per key, and a worst-case cost check before each request.
- Keys can be revoked at once by the user or by us; a single switch turns off all
  key traffic.
- Our terms forbid reselling or sharing a key.
- We can pass a per-user identifier to the Gateway on each request (for example the
  `ai-reporting-user` header) if that helps you attribute traffic.

**Our question.** The AUP forbids to "rent, lease, loan, or sell access to, or
otherwise ... make the Services available to any third party" and mentions proxying.
We read this as aimed at reselling Vercel itself, not at a product whose own customers
reach models through the product's API, but the wording could be read either way.

1. Is the feature described above permitted on AI Gateway under the current AUP?
2. If it is permitted only under conditions (a plan, an agreement, traffic limits,
   required headers, excluded providers or models), what are they?
3. If it is not permitted, is there an arrangement under which it would be?

Until we have your answer the feature stays limited to our internal test accounts.

Thank you,
[name], [product name]
