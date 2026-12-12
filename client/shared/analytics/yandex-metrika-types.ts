export type YandexMetrikaFunction = {
  (counterId: number, method: string, ...args: unknown[]): void;
  a?: unknown[];
  l?: number;
};

declare global {
  // biome-ignore lint/nursery/useConsistentTypeDefinitions: <We have to extend the window object>
  interface Window {
    ym?: YandexMetrikaFunction;
    __gipitiAnalytics?: unknown[];
  }
}
