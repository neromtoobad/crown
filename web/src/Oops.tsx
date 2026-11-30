// The safety net: when part of the game throws, show a card and a way back, never a black screen.
// `soft` wraps the HUD: the realm keeps running behind it and "Carry on" mounts the HUD afresh.
// Without `soft` it wraps the whole game, and the only way back is a reload.
import { Component, type ReactNode } from 'react';

interface Props { soft?: boolean; children: ReactNode }
interface State { error?: Error; at: number; tries: number }

export class Oops extends Component<Props, State> {
  state: State = { at: 0, tries: 0 };
  static getDerivedStateFromError(error: Error): Partial<State> { return { error }; }
  componentDidCatch(error: Error) {
    console.error('[crown] caught', error);
    this.setState((s) => ({ at: Date.now(), tries: Date.now() - s.at < 4000 ? s.tries + 1 : 1 }));
  }
  render() {
    const { error, tries } = this.state;
    if (!error) return this.props.children;
    // Broke again straight after "Carry on": don't offer it a third time.
    const again = this.props.soft && tries < 2;
    return (
      <div className="oops" role="alert">
        <div className="oops-card">
          <small>Crown</small>
          <h2>Something broke</h2>
          <p>{this.props.soft ? 'Part of the screen stopped working. Your seat, your $CROWN and your road are safe.' : 'The realm stopped drawing. Your seat, your $CROWN and your road are safe.'}</p>
          <div className="go">
            {again && <button onClick={() => this.setState({ error: undefined })}>Carry on</button>}
            <button className={again ? 'ghost' : ''} onClick={() => location.reload()}>Reload the realm</button>
          </div>
          <code>{String(error.message).slice(0, 160)}</code>
        </div>
      </div>
    );
  }
}
