import type { CarInput } from './car/carInput';

export type MenuEvent = 'up' | 'down' | 'confirm' | 'pause';

type KeyLikeEvent = Event & { code?: string; repeat?: boolean };

const GAME_KEYS = new Set([
  'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyZ', 'KeyX', 'KeyC', 'Escape',
]);

const MENU_KEYS: Record<string, MenuEvent> = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  KeyZ: 'confirm',
  Escape: 'pause',
};

export class Keyboard {
  private readonly held = new Set<string>();
  private nitroEdge = false;
  private shockwaveEdge = false;
  private menuEvents: MenuEvent[] = [];

  constructor(target: EventTarget) {
    target.addEventListener('keydown', (e) => this.onKeyDown(e as KeyLikeEvent));
    target.addEventListener('keyup', (e) => this.onKeyUp(e as KeyLikeEvent));
    target.addEventListener('blur', () => this.releaseAll());
  }

  private onKeyDown(e: KeyLikeEvent): void {
    const code = e.code ?? '';
    if (!GAME_KEYS.has(code)) return;
    e.preventDefault();
    if (e.repeat || this.held.has(code)) return;
    this.held.add(code);
    if (code === 'KeyX') this.nitroEdge = true;
    if (code === 'KeyC') this.shockwaveEdge = true;
    const menu = MENU_KEYS[code];
    if (menu) this.menuEvents.push(menu);
  }

  private onKeyUp(e: KeyLikeEvent): void {
    this.held.delete(e.code ?? '');
  }

  releaseAll(): void {
    this.held.clear();
    this.nitroEdge = false;
    this.shockwaveEdge = false;
  }

  /** Call once per physics step; edge flags are true for one call. */
  sample(): CarInput {
    const input: CarInput = {
      throttle: this.held.has('ArrowUp') ? 1 : 0,
      brake: this.held.has('ArrowDown') ? 1 : 0,
      steer: (this.held.has('ArrowRight') ? 1 : 0) - (this.held.has('ArrowLeft') ? 1 : 0),
      drift: this.held.has('KeyZ'),
      nitroPressed: this.nitroEdge,
      shockwavePressed: this.shockwaveEdge,
    };
    this.nitroEdge = false;
    this.shockwaveEdge = false;
    return input;
  }

  /** Menu events since the last call. */
  drainMenuEvents(): MenuEvent[] {
    const events = this.menuEvents;
    this.menuEvents = [];
    return events;
  }
}
