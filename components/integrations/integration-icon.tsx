import {
  Building2,
  CalendarDays,
  ChartColumn,
  ClipboardList,
  Columns3,
  HardDrive,
  Mail,
  MessagesSquare,
  Plug,
  SquareKanban,
} from "lucide-react";

const ICONS = {
  gmail: Mail,
  google_calendar: CalendarDays,
  linear: SquareKanban,
  yougile: MessagesSquare,
  kaiten: Columns3,
  planfix: ClipboardList,
  bitrix24: Building2,
  mpstats: ChartColumn,
  yandex_disk: HardDrive,
} as const;

type IntegrationIconProps = {
  /** An open set: a newer server may name a service this page does not know. */
  provider: string;
  size?: number;
};

export const IntegrationIcon = ({
  provider,
  size = 18,
}: IntegrationIconProps) => {
  const Icon = Object.hasOwn(ICONS, provider)
    ? ICONS[provider as keyof typeof ICONS]
    : Plug;

  return <Icon aria-hidden size={size} strokeWidth={1.8} />;
};
