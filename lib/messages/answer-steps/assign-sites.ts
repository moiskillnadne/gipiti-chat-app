import type { AnswerSite, AnswerStep } from "./types";
import { toShortDomain } from "./web-address";

/** Up to this many sites in a message, all of them are visible. */
export const MAX_VISIBLE_SITES = 8;
export const VISIBLE_SITES_PER_STEP = 3;

export type StepSites = {
  /** The sites first found by this step that are shown at once. */
  visibleSites: AnswerSite[];
  /** The rest of them, behind «Ещё N сайтов». */
  hiddenSites: AnswerSite[];
  /** Sites of this step that an earlier step already shows. */
  repeatedCount: number;
};

export type AssignedSites = {
  /** Each domain once, in the order it was found. */
  sites: AnswerSite[];
  /** By step key; only search and page steps with sites. */
  byStep: ReadonlyMap<string, StepSites>;
};

/**
 * Gives each site, by domain, to the first step that found it. The line and the
 * window both count with this function, so their numbers cannot differ.
 */
export const assignSites = (steps: readonly AnswerStep[]): AssignedSites => {
  const seenDomains = new Set<string>();
  const sites: AnswerSite[] = [];
  const found: {
    key: string;
    newSites: AnswerSite[];
    repeatedCount: number;
  }[] = [];

  for (const step of steps) {
    if (!("sites" in step) || step.sites.length === 0) {
      continue;
    }
    const ownDomains = new Set<string>();
    const newSites: AnswerSite[] = [];
    let repeatedCount = 0;
    for (const site of step.sites) {
      const domain = toShortDomain(site.domain);
      if (ownDomains.has(domain)) {
        continue;
      }
      ownDomains.add(domain);
      if (seenDomains.has(domain)) {
        repeatedCount += 1;
        continue;
      }
      seenDomains.add(domain);
      newSites.push(site);
    }
    sites.push(...newSites);
    found.push({ key: step.key, newSites, repeatedCount });
  }

  const limit =
    sites.length > MAX_VISIBLE_SITES ? VISIBLE_SITES_PER_STEP : sites.length;

  return {
    sites,
    byStep: new Map(
      found.map(({ key, newSites, repeatedCount }) => [
        key,
        {
          visibleSites: newSites.slice(0, limit),
          hiddenSites: newSites.slice(limit),
          repeatedCount,
        },
      ])
    ),
  };
};
