import type { Difficulty } from '../ai/skill';
import type { MenuEvent } from '../input';
import type { Standing } from '../race/race';
import { formatTime } from './hud';

interface MenuItem { label: string; detail?: string; action: () => void }

const DIFFICULTIES: { id: Difficulty; label: string; detail: string }[] = [
  { id: 'easy', label: 'Easy', detail: 'Slower rivals who make mistakes' },
  { id: 'medium', label: 'Medium', detail: 'A fair fight for the podium' },
  { id: 'hard', label: 'Hard', detail: 'Fast, clean rivals; the leaders will shove' },
];

const CONTROLS: [string, string][] = [
  ['↑ ↓', 'Accelerate, brake and reverse'],
  ['← →', 'Steer'],
  ['Z', 'Drift (fills the nitro bar)'],
  ['X', 'Nitro. Press again in the marked zone for a stronger boost, or outside it to save what is left'],
  ['C', 'Shockwave (needs a full bar)'],
  ['Esc', 'Pause'],
];

/** Title, pause and results screens. Menus are driven by arrows and Z. */
export class Screens {
  private readonly root: HTMLElement;
  private items: MenuItem[] = [];
  private selected = 0;
  private listEl: HTMLElement | null = null;
  private onEscape: (() => void) | null = null;

  constructor(parent: HTMLElement) {
    this.root = document.createElement('div');
    this.root.className = 'screen';
    parent.appendChild(this.root);
    this.hide();
  }

  get visible(): boolean {
    return this.root.style.display !== 'none';
  }

  hide(): void {
    this.root.style.display = 'none';
    this.root.replaceChildren();
    this.items = [];
    this.onEscape = null;
  }

  /** Feed menu key events while a screen is showing. */
  handle(events: MenuEvent[]): void {
    if (!this.visible) return;
    for (const e of events) {
      if (e === 'up') this.select(this.selected - 1);
      else if (e === 'down') this.select(this.selected + 1);
      else if (e === 'confirm') { this.items[this.selected]?.action(); return; }
      else if (e === 'pause' && this.onEscape) { this.onEscape(); return; }
    }
  }

  private select(index: number): void {
    if (!this.items.length) return;
    this.selected = (index + this.items.length) % this.items.length;
    this.listEl?.querySelectorAll('.menu-item').forEach((node, i) => {
      node.classList.toggle('menu-item-selected', i === this.selected);
    });
  }

  private open(kind: string): HTMLElement {
    this.root.replaceChildren();
    this.root.style.display = '';
    this.root.dataset.kind = kind;
    const panel = document.createElement('div');
    panel.className = 'panel';
    this.root.appendChild(panel);
    return panel;
  }

  private add(parent: HTMLElement, tag: string, className: string, text = ''): HTMLElement {
    const node = document.createElement(tag);
    node.className = className;
    node.textContent = text;
    parent.appendChild(node);
    return node;
  }

  private menu(parent: HTMLElement, items: MenuItem[], selected: number): void {
    this.items = items;
    this.listEl = this.add(parent, 'div', 'menu');
    for (const item of items) {
      const row = this.add(this.listEl, 'div', 'menu-item');
      this.add(row, 'span', 'menu-label', item.label);
      if (item.detail) this.add(row, 'span', 'menu-detail', item.detail);
    }
    this.select(selected);
  }

  showTitle(current: Difficulty, bestLap: number | null, onStart: (d: Difficulty) => void): void {
    const panel = this.open('title');
    this.add(panel, 'div', 'eyebrow', 'One circuit · three laps · five rivals');
    this.add(panel, 'h1', 'title', 'Coastal Racer');
    this.menu(panel, DIFFICULTIES.map((d) => ({ label: d.label, detail: d.detail, action: () => onStart(d.id) })),
      Math.max(0, DIFFICULTIES.findIndex((d) => d.id === current)));
    this.add(panel, 'div', 'hint', '↑ ↓ choose · Z start');
    const controls = this.add(panel, 'dl', 'controls');
    for (const [key, text] of CONTROLS) {
      this.add(controls, 'dt', '', key);
      this.add(controls, 'dd', '', text);
    }
    if (bestLap !== null) this.add(panel, 'div', 'best', `Your best lap: ${formatTime(bestLap)}`);
  }

  showPause(onResume: () => void, onRestart: () => void, onQuit: () => void): void {
    const panel = this.open('pause');
    this.add(panel, 'h2', 'heading', 'Paused');
    this.menu(panel, [
      { label: 'Resume', action: onResume },
      { label: 'Restart race', action: onRestart },
      { label: 'Quit to title', action: onQuit },
    ], 0);
    this.add(panel, 'div', 'hint', '↑ ↓ choose · Z select · Esc resume');
    this.onEscape = onResume;
  }

  showResults(
    standings: Standing[], playerId: number, names: string[], trackLength: number, laps: number,
    bestEver: number | null, newBest: boolean, onRestart: () => void, onQuit: () => void,
  ): void {
    const panel = this.open('results');
    const player = standings.find((s) => s.carId === playerId)!;
    const places = ['', '1st', '2nd', '3rd', '4th', '5th', '6th'];
    this.add(panel, 'div', 'eyebrow', 'Race finished');
    this.add(panel, 'h2', 'heading', `You finished ${places[player.position]}`);
    const table = this.add(panel, 'div', 'results');
    for (const st of standings) {
      const row = this.add(table, 'div', `result-row${st.carId === playerId ? ' result-player' : ''}`);
      this.add(row, 'span', 'result-place', String(st.position));
      this.add(row, 'span', 'result-name', names[st.carId]);
      const behind = Math.max(0, Math.round(laps * trackLength - st.progress));
      this.add(row, 'span', 'result-time', st.finished ? formatTime(st.finishTime) : `+${behind} m`);
      this.add(row, 'span', 'result-best', st.bestLap === null ? '' : `best ${formatTime(st.bestLap)}`);
    }
    if (bestEver !== null) {
      this.add(panel, 'div', 'best', `${newBest ? 'New best lap' : 'Your best lap'}: ${formatTime(bestEver)}`);
    }
    this.menu(panel, [
      { label: 'Race again', action: onRestart },
      { label: 'Change difficulty', action: onQuit },
    ], 0);
    this.add(panel, 'div', 'hint', '↑ ↓ choose · Z select');
    this.onEscape = onQuit;
  }
}
