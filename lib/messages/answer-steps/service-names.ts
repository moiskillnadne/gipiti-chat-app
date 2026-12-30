/** Product names, the same in every language. */
const SERVICE_NAMES: Readonly<Record<string, string>> = {
  gmail: "Gmail",
  google_calendar: "Google Calendar",
  linear: "Linear",
  yougile: "YouGile",
  kaiten: "Kaiten",
  planfix: "Планфикс",
  bitrix24: "Битрикс24",
  mpstats: "MPStats",
  yandex_disk: "Яндекс Диск",
};

export const getServiceName = (service: string): string =>
  Object.hasOwn(SERVICE_NAMES, service) ? SERVICE_NAMES[service] : service;
