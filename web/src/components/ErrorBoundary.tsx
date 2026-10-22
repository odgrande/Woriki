import { Component, type ErrorInfo, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { isChunkError } from '../lib/lazy';

/**
 * Catches anything that would otherwise leave a white page, and offers a
 * reload. Moving to another page clears it.
 */
export default class ErrorBoundary extends Component<{ children: ReactNode; resetKey?: string }, { error: unknown }> {
  state = { error: null as unknown };
  static getDerivedStateFromError(error: unknown) { return { error }; }
  componentDidCatch(error: unknown, info: ErrorInfo) { console.error('Page crashed', error, info.componentStack); }
  componentDidUpdate(prev: { resetKey?: string }) {
    if (this.state.error && prev.resetKey !== this.props.resetKey) this.setState({ error: null });
  }
  render() {
    if (!this.state.error) return this.props.children;
    const update = isChunkError(this.state.error);
    return (
      <div className="min-h-screen grid place-items-center bg-concrete text-rebar p-6">
        <div className="w-full max-w-md border-beam shadow-[6px_6px_0_#000] grid">
          <div className="px-5 py-3 label text-[11px] bg-signal text-white">{update ? 'Woriki was updated' : 'Something went wrong'}</div>
          <div className="p-6 grid gap-4">
            <h1 className="text-3xl font-extrabold uppercase tracking-tight leading-[0.95]">{update ? 'Reload to get the new version' : 'This page hit a problem'}</h1>
            <p className="opacity-80">{update ? 'A newer version of Woriki is out. Reload and carry on where you were.' : 'Nothing you did is lost. Reload the page; if it happens again, tell us what you tapped.'}</p>
            <div className="flex flex-wrap gap-2">
              <button onClick={() => window.location.reload()} className="btn btn-accent">Reload</button>
              <a href="/" className="btn">Go home</a>
            </div>
          </div>
        </div>
      </div>
    );
  }
}

/** The boundary for the whole site: resets when the address changes. */
export function RouteBoundary({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  return <ErrorBoundary resetKey={pathname}>{children}</ErrorBoundary>;
}
