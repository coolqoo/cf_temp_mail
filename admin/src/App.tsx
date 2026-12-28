import { useAuth } from "./context";
import AppShell from "./components/AppShell";
import AuthGate from "./components/AuthGate";

export default function MainApp() {
  const { isAuthenticated } = useAuth();
  return isAuthenticated ? <AppShell /> : <AuthGate />;
}
