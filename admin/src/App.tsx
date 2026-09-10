import { useAppContext } from "./context";
import AuthGate from "./components/AuthGate";
import InboxShell from "./components/InboxShell";
import "./App.css";
export default function MainApp() {
  const { isAuthenticated } = useAppContext();
  return isAuthenticated ? <InboxShell /> : <AuthGate />;
}
