"use client";

import Link from "next/link";
import { type RefObject, useId } from "react";

import type { MemoryFactDto, ProjectDto } from "@/client/shared/api/types";
import { useTranslations } from "@/lib/i18n/translate";

import type { FactDraft } from "./hooks/use-fact-draft";
import { describeFactSource } from "./model/fact-source";
import { countFactText, MAX_FACT_LENGTH } from "./model/fact-text";

const RADIO_ROW_CLASS =
  "flex min-h-11 cursor-pointer items-center gap-3 text-[15px] text-ink";

type FactEditorFieldsProps = {
  fact: MemoryFactDto;
  draft: FactDraft;
  /** Where a fact may be moved to. */
  projects: ProjectDto[];
  now: Date;
  textRef?: RefObject<HTMLTextAreaElement>;
};

export function FactEditorFields({
  fact,
  draft,
  projects,
  now,
  textRef,
}: FactEditorFieldsProps) {
  const t = useTranslations("memory");
  const scopeName = useId();
  const count = countFactText(draft.text);

  return (
    <>
      <div className="flex flex-col gap-1.5">
        <textarea
          aria-label={t("textLabel")}
          className="block w-full resize-none rounded-[14px] border border-rule bg-card px-3.5 py-3 text-base text-ink leading-[1.45] outline-none focus:border-ink"
          onChange={(event) => draft.setText(event.target.value)}
          ref={textRef}
          rows={3}
          value={draft.text}
        />
        <span
          className={`self-end text-[13px] tabular-nums ${count > MAX_FACT_LENGTH ? "text-danger-ink" : "text-ink-3"}`}
        >
          {t("counter", { count, limit: MAX_FACT_LENGTH })}
        </span>
      </div>
      <fieldset className="flex flex-col">
        <legend className="pb-1.5 font-medium text-ink text-sm">
          {t("whereLabel")}
        </legend>
        <label className={RADIO_ROW_CLASS}>
          <input
            checked={draft.target === null}
            className="m-0 size-5 accent-ink"
            name={scopeName}
            onChange={() => draft.setTarget(null)}
            type="radio"
          />
          {t("whereAccount")}
        </label>
        {projects.length > 0 ? (
          <label className={RADIO_ROW_CLASS}>
            <input
              checked={draft.target !== null}
              className="m-0 size-5 accent-ink"
              name={scopeName}
              onChange={() => draft.setTarget(projects[0]?.id ?? null)}
              type="radio"
            />
            {t("whereProject")}
          </label>
        ) : null}
        {draft.target === null ? null : (
          <select
            aria-label={t("projectLabel")}
            className="mt-0.5 ml-8 h-11 min-w-0 rounded-[12px] border border-rule bg-card px-3 text-base text-ink md:text-[15px]"
            onChange={(event) => draft.setTarget(event.target.value)}
            value={draft.target}
          >
            {projects.map((project) => (
              <option key={project.id} value={project.id}>
                {project.name}
              </option>
            ))}
          </select>
        )}
      </fieldset>
      <div className="flex flex-col gap-1 text-[13px] text-ink-3 leading-normal">
        <p className="[overflow-wrap:anywhere]">
          {describeFactSource(fact, now, t)}.{" "}
          {fact.sourceChat ? (
            <Link
              className="text-ink underline underline-offset-[3px]"
              href={`/chat/${fact.sourceChat.id}`}
            >
              {t("openChat")}
            </Link>
          ) : null}
        </p>
        <p>{t("editedNote")}</p>
      </div>
      {draft.error ? (
        <p className="text-[13px] text-danger-ink" role="alert">
          {draft.error}
        </p>
      ) : null}
    </>
  );
}
