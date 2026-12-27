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
  /** The fact left the memory while it was being edited. */
  isGone: boolean;
  textRef?: RefObject<HTMLTextAreaElement>;
};

export function FactEditorFields({
  fact,
  draft,
  projects,
  now,
  isGone,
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
          // ym-disable-keys: Webvisor must not record keystrokes of a fact
          className="ym-disable-keys block w-full resize-none rounded-[14px] border border-rule bg-card px-3.5 py-3 text-base text-ink leading-[1.45] outline-none focus:border-ink"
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
            checked={draft.isForAccount}
            className="m-0 size-5 accent-ink"
            name={scopeName}
            onChange={() => draft.setIsForAccount(true)}
            type="radio"
          />
          {t("whereAccount")}
        </label>
        {projects.length > 0 || !draft.isForAccount ? (
          <label className={RADIO_ROW_CLASS}>
            <input
              checked={!draft.isForAccount}
              className="m-0 size-5 accent-ink"
              name={scopeName}
              onChange={() => draft.setIsForAccount(false)}
              type="radio"
            />
            {t("whereProject")}
          </label>
        ) : null}
        {draft.isForAccount ? null : (
          <select
            aria-label={t("projectLabel")}
            className="mt-0.5 ml-8 h-11 min-w-0 rounded-[12px] border border-rule bg-card px-3 text-base text-ink md:text-[15px]"
            onChange={(event) => draft.setChosenId(event.target.value)}
            value={draft.chosenProjectId ?? ""}
          >
            {draft.chosenProjectId === null ? (
              <option disabled value="">
                {t("chooseProject")}
              </option>
            ) : null}
            {projects.map((project) => (
              <option key={project.id} value={project.id}>
                {project.name}
              </option>
            ))}
          </select>
        )}
      </fieldset>
      {isGone ? (
        <p className="text-[13px] text-ink-2 leading-normal" role="alert">
          {t("factGone")}
        </p>
      ) : (
        <div className="flex flex-col gap-1 text-[13px] text-ink-3 leading-normal">
          <p className="[overflow-wrap:anywhere]">
            {describeFactSource(fact, now, t)}.{" "}
            {fact.sourceChat ? (
              <Link
                className="items-center text-ink underline underline-offset-[3px] [@media(pointer:coarse)]:inline-flex [@media(pointer:coarse)]:min-h-11"
                href={`/chat/${fact.sourceChat.id}`}
              >
                {t("openChat")}
              </Link>
            ) : null}
          </p>
          <p>{t("editedNote")}</p>
        </div>
      )}
      {draft.error ? (
        <p className="text-[13px] text-danger-ink" role="alert">
          {draft.error}
        </p>
      ) : null}
    </>
  );
}
