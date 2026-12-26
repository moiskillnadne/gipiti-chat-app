import { Gift } from "lucide-react";
import { getTranslations } from "@/lib/i18n/translate";
import type { BonusRows } from "../_lib/build-bonus-rows";
import { EmailBonusRow } from "./email-bonus-row";
import { QuizBonusRow } from "./quiz-bonus-row";
import { SettingsGroup } from "./settings-group";
import { SettingsRow } from "./settings-row";

export async function BonusSection({
  rows,
  email,
}: {
  rows: BonusRows;
  email: string;
}) {
  const t = await getTranslations("account.bonus");

  return (
    <section className="flex flex-col gap-2">
      {rows.heading && (
        <h2 className="px-4 text-ink-3 text-sm">{rows.heading}</h2>
      )}
      <SettingsGroup>
        {rows.email && (
          <EmailBonusRow amountText={rows.email.amountText} email={email} />
        )}
        {rows.quiz?.isLocked && (
          <SettingsRow
            description={t("quizLocked")}
            icon={<Gift />}
            label={t("quiz")}
            value={rows.quiz.amountText}
            valueTone="success"
          />
        )}
        {rows.quiz && !rows.quiz.isLocked && (
          <QuizBonusRow
            amountText={rows.quiz.amountText}
            bonusText={rows.quiz.bonusText}
          />
        )}
      </SettingsGroup>
    </section>
  );
}
