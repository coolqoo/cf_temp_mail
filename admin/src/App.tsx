import { lazy } from "react";
import { useAppContext } from "./context";
import AuthGate from "./components/AuthGate";
import LazyBoundary from "./components/LazyBoundary";

const AppShell = lazy(() => import("./components/AppShell"));

export default function MainApp() {
  const { isAuthenticated } = useAppContext();
  return isAuthenticated ? (
    <LazyBoundary fullHeight>
      <AppShell />
    </LazyBoundary>
  ) : (
    <AuthGate />
  );
}
