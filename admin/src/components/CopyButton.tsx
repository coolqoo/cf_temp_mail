import { useEffect, useRef, useState } from "react";
import { useI18n } from "../i18n";
import Icon from "./Icon";

export default function CopyButton({
  value,
  label,
  className = "",
  showLabel = false,
  compact = false,
}: {
  value: string;
  label?: string;
  className?: string;
  showLabel?: boolean;
  compact?: boolean;
}) {
  const { t } = useI18n();
  const effectiveLabel = label ?? t.common.copy;
  const [status, setStatus] = useState<"idle" | "copied" | "error">("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => () => clearTimeout(timer.current), []);

  const copy = async (event: React.MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    try {
      await navigator.clipboard.writeText(value);
      setStatus("copied");
    } catch {
      setStatus("error");
    }
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setStatus("idle"), 2200);
  };

  return (
    <span className="copy-control">
      <button
        type="button"
        className={`${showLabel ? `button${compact ? " compact" : ""}` : "icon-button"} ${className}`}
        onClick={copy}
        aria-label={status === "copied" ? t.common.copied : effectiveLabel}
        title={status === "copied" ? t.common.copied : effectiveLabel}
      >
        <Icon name={status === "copied" ? "check" : "copy"} size={14} />
        {showLabel && (
          <span>{status === "copied" ? t.common.copied : effectiveLabel}</span>
        )}
      </button>
      <span
        className={status === "error" ? "copy-error" : "sr-only"}
        role="status"
      >
        {status === "copied"
          ? t.common.copiedToClipboard
          : status === "error"
            ? t.common.copyError
            : ""}
      </span>
    </span>
  );
}
