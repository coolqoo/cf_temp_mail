import {
  Component,
  Fragment,
  Suspense,
  type ReactNode,
} from "react";
import { getMessages, useI18n } from "../i18n";
import Icon from "./Icon";

interface ErrorBoundaryProps {
  children: ReactNode;
  resetKey?: string | number;
  fullHeight?: boolean;
}

interface ErrorBoundaryState {
  hasError: boolean;
  retryCount: number;
}

class LazyErrorBoundary extends Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { hasError: false, retryCount: 0 };

  static getDerivedStateFromError(): Partial<ErrorBoundaryState> {
    return { hasError: true };
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps) {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false });
    }
  }

  private handleRetry = () => {
    this.setState((prev) => ({
      hasError: false,
      retryCount: prev.retryCount + 1,
    }));
  };

  render() {
    if (this.state.hasError) {
      const t = getMessages();
      return (
        <div
          className={`lazy-fallback${this.props.fullHeight ? " lazy-fallback-full" : ""}`}
          role="alert"
        >
          <div className="lazy-error-card">
            <Icon name="alert" size={20} className="lazy-error-icon" />
            <p className="lazy-error-text">{t.errors.viewLoadFailed}</p>
            <div className="lazy-error-actions">
              <button
                type="button"
                className="button compact"
                onClick={this.handleRetry}
              >
                <Icon name="refresh" size={14} />
                <span>{t.common.retry}</span>
              </button>
              <button
                type="button"
                className="button primary compact"
                onClick={() => window.location.reload()}
              >
                <span>{t.common.reload}</span>
              </button>
            </div>
          </div>
        </div>
      );
    }

    return <Fragment key={this.state.retryCount}>{this.props.children}</Fragment>;
  }
}

function LazyLoadingFallback({ fullHeight }: { fullHeight?: boolean }) {
  const { t } = useI18n();
  return (
    <div
      className={`lazy-fallback${fullHeight ? " lazy-fallback-full" : ""}`}
      role="status"
      aria-live="polite"
    >
      <Icon name="refresh" size={16} className="spin" />
      <span>{t.common.loading}</span>
    </div>
  );
}

export default function LazyBoundary({
  children,
  resetKey,
  fullHeight,
}: {
  children: ReactNode;
  resetKey?: string | number;
  fullHeight?: boolean;
}) {
  return (
    <LazyErrorBoundary resetKey={resetKey} fullHeight={fullHeight}>
      <Suspense fallback={<LazyLoadingFallback fullHeight={fullHeight} />}>
        {children}
      </Suspense>
    </LazyErrorBoundary>
  );
}
