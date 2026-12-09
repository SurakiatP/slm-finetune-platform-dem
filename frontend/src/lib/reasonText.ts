import { translations } from "@/i18n/translations";

type T = (key: string) => string;
const known = (key: string) => key in translations.en;

// DEF-001: the Engine sends a stable code next to its English text. Show the
// translated text when we know the code, the English text otherwise. The
// t(`prefix.${code}`) form is what scripts/check-i18n.mjs recognises.

/** `extra.reason` on an Engine error. */
export function errorReasonText(t: T, code: string | null | undefined, fallback: string): string {
  return code && known(`errors.reason.${code}`) ? t(`errors.reason.${code}`) : fallback;
}

/** `reason_code` on a skipped auto-pipeline stage. */
export function skipReasonText(t: T, code: string | null | undefined, fallback: string): string {
  return code && known(`pipelineHub.skipReason.${code}`) ? t(`pipelineHub.skipReason.${code}`) : fallback;
}
