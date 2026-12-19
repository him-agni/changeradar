/**
 * Catches rendering errors in the result so the panel shows a message and a way out instead of
 * going blank. Only the error name is logged, never issue data.
 */
import { Component, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
  onRetry: () => void;
}

export default class ErrorBoundary extends Component<Props, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error) {
    console.error(`ChangeRadar panel error: ${error.name}`);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="notice error" role="alert">
        <p>Something went wrong showing this result.</p>
        <div className="toolbar">
          <button onClick={() => this.props.onRetry()}>Try again</button>
        </div>
      </div>
    );
  }
}
