import { useI18n } from "../i18n";
import { useTheme } from "../theme";
import Icon from "./Icon";

export default function CornerControls() {
  const { locale, toggleLocale, t } = useI18n();
  const { theme, toggleTheme } = useTheme();

  const langLabel =
    locale === "zh" ? t.common.switchToEnglish : t.common.switchToChinese;
  const themeLabel =
    theme === "dark" ? t.common.switchToLight : t.common.switchToDark;

  const groupLabel =
    locale === "zh" ? "语言与主题" : "Language and theme";

  return (
    <div className="corner-controls" role="group" aria-label={groupLabel}>
      <button
        type="button"
        className="corner-control-btn"
        onClick={toggleLocale}
        aria-label={langLabel}
        title={langLabel}
      >
        <Icon name="languages" size={16} />
      </button>
      <button
        type="button"
        className="corner-control-btn"
        onClick={toggleTheme}
        aria-label={themeLabel}
        title={themeLabel}
      >
        <Icon name={theme === "dark" ? "sun" : "moon"} size={16} />
      </button>
    </div>
  );
}
