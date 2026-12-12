import { formatDay } from "@/lib/dates";
import { InfoTip } from "@/components/settings/InfoTip";

type DateFormatHintProps = {
  kind: "date" | "month";
  optional?: boolean;
};

/** Native date controls ignore placeholder text in several browsers. */
export function DateFormatHint({ kind, optional = false }: DateFormatHintProps) {
  const example = kind === "month" ? "November 2026" : formatDay("2026-10-02");
  const label = kind === "month" ? "Maheena format" : "Tareekh ka format";
  return <span className="ml-1 inline-flex shrink-0 align-middle"><InfoTip label={label}>{kind === "month" ? `Calendar se maheena chunein; misal: ${example}.` : `Calendar se tareekh chunein; app isay ${example} ke format mein dikhati hai.${optional ? " Yeh khali bhi reh sakti hai." : ""}`}</InfoTip></span>;
}
