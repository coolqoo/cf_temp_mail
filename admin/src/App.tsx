import { useAppContext } from "./context";
import AppShell from "./components/AppShell";
import AuthGate from "./components/AuthGate";

export default function MainApp() {
  const { isAuthenticated } = useAppContext();
  return isAuthenticated ? <AppShell /> : <AuthGate />;
}
