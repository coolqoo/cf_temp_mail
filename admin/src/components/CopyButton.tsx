import { useEffect, useRef, useState } from "react";
import Icon from "./Icon";
export default function CopyButton({
  value,
  label = "Copy",
  className = "",
  showLabel = false,
}: {
  value: string;
  label?: string;
  className?: string;
  showLabel?: boolean;
}) {
  const [status, setStatus] = useState<"idle" | "copied" | "error">("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setStatus("copied");
    } catch {
      setStatus("error");
    }
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setStatus("idle"), 2400);
  };
  return (
    <span className="copy-control">
      <button
        className={`${showLabel ? "button" : "icon-button"} ${className}`}
        onClick={copy}
        aria-label={status === "copied" ? "Copied" : label}
        title={label}
      >
        <Icon name={status === "copied" ? "check" : "copy"} size={15} />
        {showLabel && <span>{status === "copied" ? "Copied" : label}</span>}
      </button>
      <span
        className={status === "error" ? "copy-error" : "sr-only"}
        role="status"
      >
        {status === "copied"
          ? "Copied to clipboard"
          : status === "error"
            ? "Couldn’t copy. Select and copy the text."
            : ""}
      </span>
    </span>
  );
}
