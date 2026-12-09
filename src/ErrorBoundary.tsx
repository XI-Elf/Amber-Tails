import { Component, type ReactNode } from "react";
import { reportError } from "./monitoring";

// Last line of defence: a render error shows a way back instead of a blank page, and is reported.
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error: unknown, info: { componentStack?: string | null }) {
    reportError(error, { componentStack: info.componentStack });
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="card crash" role="alert">
        <h2>Что-то сломалось</h2>
        <p>Герой в порядке, сломалось окошко, через которое вы на него смотрите.</p>
        <button onClick={() => location.reload()}>Перезагрузить</button>
      </div>
    );
  }
}
