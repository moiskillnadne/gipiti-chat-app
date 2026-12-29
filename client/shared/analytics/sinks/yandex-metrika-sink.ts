import type { AnalyticsFlags } from "@/core/analytics/flags";
import type { AnalyticsExperiments, AnalyticsSink } from "../types";
import type { YandexMetrikaFunction } from "../yandex-metrika-types";

type YandexMetrikaSinkOptions = {
  counterId: number;
  getYm: () => YandexMetrikaFunction | undefined;
  getOrigin: () => string;
};

const toFlagParams = (flags: AnalyticsFlags): Record<string, boolean> =>
  Object.fromEntries(
    Object.entries(flags).map(([flagName, isOn]) => [`flag_${flagName}`, isOn])
  );

const toExperimentParams = (
  experiments: AnalyticsExperiments
): Record<string, string> =>
  Object.fromEntries(
    Object.entries(experiments).map(([name, variant]) => [
      `experiment_${name}`,
      variant,
    ])
  );

export const createYandexMetrikaSink = ({
  counterId,
  getYm,
  getOrigin,
}: YandexMetrikaSinkOptions): AnalyticsSink => ({
  name: "yandex-metrika",
  track: (event) => {
    // Repeats within one view with growing values: as goals they would be
    // counted each time, and Metrika measures time on page by itself.
    if (event.name === "page_engaged") {
      return;
    }
    getYm()?.(counterId, "reachGoal", event.name, {
      ...event.props,
      ...toFlagParams(event.context.flags),
      ...toExperimentParams(event.context.experiments),
    });
  },
  // Visit params split the reports by variant, user params the audiences.
  experiment: (name, variant) => {
    const ym = getYm();
    if (!ym) {
      return;
    }
    const params = toExperimentParams({ [name]: variant });
    ym(counterId, "params", params);
    ym(counterId, "userParams", params);
  },
  page: (view) => {
    const ym = getYm();
    // The counter's own `init` already reported the first page.
    if (!ym || view.isInitial) {
      return;
    }
    const origin = getOrigin();
    const url = `${origin}${view.path}`;
    if (view.referrerPath === null) {
      ym(counterId, "hit", url);
      return;
    }
    ym(counterId, "hit", url, { referer: `${origin}${view.referrerPath}` });
  },
  identify: ({ userId, flags }) => {
    const ym = getYm();
    if (!ym) {
      return;
    }
    const flagParams = toFlagParams(flags);
    if (userId !== null) {
      ym(counterId, "setUserID", userId);
      ym(counterId, "userParams", { UserID: userId, ...flagParams });
      return;
    }
    if (Object.keys(flagParams).length > 0) {
      ym(counterId, "userParams", flagParams);
    }
  },
});
