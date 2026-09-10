import { useTheme } from "../theme";
import Icon from "./Icon";
export default function ThemeToggle() {
  const { theme, toggleTheme } = useTheme();
  return (
    <button
      type="button"
      className="theme-toggle"
      role="switch"
      aria-label="Night theme"
      aria-checked={theme === "dark"}
      onClick={toggleTheme}
      title={
        theme === "dark" ? "Switch to light theme" : "Switch to night theme"
      }
    >
      <Icon name={theme === "dark" ? "moon" : "sun"} size={17} />
      <span>Night</span>
      <span className="switch-track" aria-hidden="true">
        <span />
      </span>
    </button>
  );
}
