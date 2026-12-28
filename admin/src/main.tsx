import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import MainApp from "./App";
import { initI18n } from "./i18n";
import { AppProvider } from "./store";

const rootEl = document.getElementById("root")!;
const root = createRoot(rootEl);

function bootstrap() {
  void initI18n()
    .then(() => {
      root.render(
        <StrictMode>
          <AppProvider>
            <MainApp />
          </AppProvider>
        </StrictMode>,
      );
    })
    .catch(() => {
      const isZh = document.documentElement.lang.toLowerCase().startsWith("zh");
      root.render(
        <div className="lazy-fallback lazy-fallback-full" role="alert">
          <p className="lazy-error-text">
            {isZh
              ? "加载语言资源失败，请重试或刷新页面。"
              : "Failed to load language resources. Retry or reload the page."}
          </p>
          <div className="lazy-error-actions">
            <button type="button" className="button" onClick={bootstrap}>
              {isZh ? "重试" : "Retry"}
            </button>
            <button
              type="button"
              className="button primary"
              onClick={() => window.location.reload()}
            >
              {isZh ? "刷新页面" : "Reload page"}
            </button>
          </div>
        </div>,
      );
    });
}

bootstrap();
