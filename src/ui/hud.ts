import { NITRO_PERFECT_ZONE } from '../config';
import type { Simulation } from '../sim/simulation';
import { PLAYER_ID } from '../sim/simulation';
import { Minimap } from './minimap';

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, parent: HTMLElement, text = ''): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (text) node.textContent = text;
  parent.appendChild(node);
  return node;
}

export function formatTime(seconds: number | null): string {
  if (seconds === null || !isFinite(seconds)) return '–:––.––';
  const m = Math.floor(seconds / 60);
  const s = seconds - m * 60;
  return `${m}:${s.toFixed(2).padStart(5, '0')}`;
}

const ORDINAL = ['', 'st', 'nd', 'rd', 'th', 'th', 'th'];

/** The in-race display: speed, position, lap, times, nitro bar, mini map and messages. */
export class Hud {
  private readonly root: HTMLElement;
  private readonly position: HTMLElement;
  private readonly positionSuffix: HTMLElement;
  private readonly lap: HTMLElement;
  private readonly lapTime: HTMLElement;
  private readonly bestTime: HTMLElement;
  private readonly speed: HTMLElement;
  private readonly nitroFill: HTMLElement;
  private readonly nitroBar: HTMLElement;
  private readonly nitroMarker: HTMLElement;
  private readonly nitroZone: HTMLElement;
  private readonly nitroHint: HTMLElement;
  private readonly countdown: HTMLElement;
  private readonly wrongWay: HTMLElement;
  private readonly message: HTMLElement;
  private readonly mapCanvas: HTMLCanvasElement;
  private minimap: Minimap | null = null;
  private messageTimer = 0;
  private lastCountdown: number | 'GO' | null = null;

  constructor(parent: HTMLElement) {
    this.root = el('div', 'hud', parent);

    const place = el('div', 'hud-place', this.root);
    this.position = el('span', 'hud-position', place, '6');
    this.positionSuffix = el('span', 'hud-position-suffix', place, 'th');
    el('span', 'hud-of', place, '/ 6');
    this.lap = el('div', 'hud-lap', this.root, 'LAP 1 / 3');

    const times = el('div', 'hud-times', this.root);
    el('span', 'hud-label', times, 'LAP');
    this.lapTime = el('span', 'hud-time', times, '0:00.00');
    el('span', 'hud-label', times, 'BEST');
    this.bestTime = el('span', 'hud-time hud-time-best', times, '–:––.––');

    const speedBox = el('div', 'hud-speed', this.root);
    this.speed = el('span', 'hud-speed-value', speedBox, '0');
    el('span', 'hud-speed-unit', speedBox, 'km/h');

    const nitro = el('div', 'hud-nitro', this.root);
    this.nitroBar = el('div', 'hud-nitro-bar', nitro);
    this.nitroFill = el('div', 'hud-nitro-fill', this.nitroBar);
    this.nitroZone = el('div', 'hud-nitro-zone', this.nitroBar);
    this.nitroZone.style.left = `${NITRO_PERFECT_ZONE[0] * 100}%`;
    this.nitroZone.style.width = `${(NITRO_PERFECT_ZONE[1] - NITRO_PERFECT_ZONE[0]) * 100}%`;
    this.nitroMarker = el('div', 'hud-nitro-marker', this.nitroBar);
    this.nitroHint = el('div', 'hud-nitro-hint', nitro, 'NITRO');

    this.mapCanvas = el('canvas', 'hud-map', this.root);
    this.countdown = el('div', 'hud-countdown', this.root);
    this.wrongWay = el('div', 'hud-wrong-way', this.root, 'WRONG WAY');
    this.message = el('div', 'hud-message', this.root);
    this.setVisible(false);
  }

  setVisible(on: boolean): void {
    this.root.style.display = on ? '' : 'none';
  }

  /** Call when a new race starts. */
  attach(sim: Simulation): void {
    this.minimap = new Minimap(this.mapCanvas, sim.track);
    this.message.textContent = '';
    this.messageTimer = 0;
    this.showCountdown(null);
  }

  /** Briefly shows a line of text in the middle of the screen. */
  flash(text: string, tone: 'good' | 'bad' | 'plain' = 'plain'): void {
    this.message.textContent = text;
    this.message.dataset.tone = tone;
    this.message.classList.remove('hud-message-show');
    void this.message.offsetWidth; // restart the animation
    this.message.classList.add('hud-message-show');
    this.messageTimer = 1.4;
  }

  showCountdown(value: number | 'GO' | null): void {
    if (value === this.lastCountdown) return;
    this.lastCountdown = value;
    this.countdown.textContent = value === null ? '' : String(value);
    this.countdown.classList.remove('hud-countdown-pop');
    if (value !== null) {
      void this.countdown.offsetWidth;
      this.countdown.classList.add('hud-countdown-pop');
    }
  }

  update(sim: Simulation, frameSeconds: number): void {
    const st = sim.race.standingOf(PLAYER_ID);
    const car = sim.cars[PLAYER_ID];
    const nitro = sim.nitros[PLAYER_ID];

    this.position.textContent = String(st.position);
    this.positionSuffix.textContent = ORDINAL[st.position] ?? 'th';
    this.lap.textContent = `LAP ${st.lap} / ${sim.race.laps}`;
    this.lapTime.textContent = formatTime(st.currentLapTime);
    this.bestTime.textContent = formatTime(st.bestLap);
    this.speed.textContent = String(Math.round(Math.abs(car.speed) * 3.6));

    this.nitroFill.style.width = `${nitro.level * 100}%`;
    this.nitroBar.dataset.mode = nitro.mode;
    const full = nitro.level >= 0.999 && nitro.mode !== 'shockwave';
    this.nitroBar.classList.toggle('hud-nitro-full', full);
    const marker = nitro.marker;
    this.nitroZone.style.display = marker === null ? 'none' : '';
    this.nitroMarker.style.display = marker === null ? 'none' : '';
    if (marker !== null) this.nitroMarker.style.left = `${marker * 100}%`;
    this.nitroHint.textContent =
      nitro.mode === 'shockwave' ? 'SHOCKWAVE'
        : nitro.mode === 'perfect' ? 'PERFECT NITRO'
          : marker !== null ? 'X AGAIN IN THE ZONE'
            : full ? 'FULL: C FOR SHOCKWAVE'
              : nitro.mode === 'burn' ? 'NITRO' : 'Z DRIFT TO FILL · X NITRO';

    this.wrongWay.style.display = st.wrongWay && sim.race.phase === 'racing' ? '' : 'none';

    if (this.messageTimer > 0) {
      this.messageTimer -= frameSeconds;
      if (this.messageTimer <= 0) this.message.classList.remove('hud-message-show');
    }

    this.minimap?.draw(sim.cars.map((c) => {
      const p = c.position;
      return { x: p.x, z: p.z, isPlayer: c.id === PLAYER_ID, faded: sim.wrecks.stateOf(c.id) !== 'ok' };
    }));
  }
}
