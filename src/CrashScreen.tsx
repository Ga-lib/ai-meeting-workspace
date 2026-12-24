import { Component, type ReactNode } from "react";

/** Shown instead of a blank page if the interface itself breaks. */
export class CrashScreen extends Component<{ children: ReactNode }, { crashed: boolean }> {
  override state = { crashed: false };
  static getDerivedStateFromError() {
    return { crashed: true };
  }
  override render() {
    if (!this.state.crashed) return this.props.children;
    return (
      <main className="alone">
        <h1>This page broke.</h1>
        <p>Your saved meetings and tasks are not affected.</p>
        <button type="button" className="button main" onClick={() => location.assign("/")}>
          Reload Afterword
        </button>
      </main>
    );
  }
}
