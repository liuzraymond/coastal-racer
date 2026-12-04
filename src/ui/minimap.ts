import type { Track } from '../track/track';

/** Returns a function mapping world (x, z) to pixel (x, y) in a square box; north up, east right. */
export function fitTrackToBox(track: Track, sizePx: number, paddingPx: number): (x: number, z: number) => [number, number] {
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (let s = 0; s < track.length; s += 2) {
    const p = track.pointAt(s);
    minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
    minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z);
  }
  const span = Math.max(maxX - minX, maxZ - minZ) || 1;
  const scale = (sizePx - 2 * paddingPx) / span;
  const offX = (sizePx - (maxX - minX) * scale) / 2;
  const offY = (sizePx - (maxZ - minZ) * scale) / 2;
  return (x, z) => [offX + (x - minX) * scale, offY + (z - minZ) * scale];
}

export interface MapDot { x: number; z: number; isPlayer: boolean; faded?: boolean }

const SIZE = 180;
const PADDING = 14;

/** Corner map: the track outline drawn once, plus a dot per car each frame. */
export class Minimap {
  private readonly g: CanvasRenderingContext2D;
  private readonly outline: HTMLCanvasElement;
  private readonly map: (x: number, z: number) => [number, number];
  private readonly ratio: number;

  constructor(private readonly canvas: HTMLCanvasElement, track: Track) {
    this.ratio = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = canvas.height = SIZE * this.ratio;
    canvas.style.width = canvas.style.height = `${SIZE}px`;
    this.g = canvas.getContext('2d')!;
    this.map = fitTrackToBox(track, SIZE, PADDING);

    this.outline = document.createElement('canvas');
    this.outline.width = this.outline.height = SIZE * this.ratio;
    const o = this.outline.getContext('2d')!;
    o.scale(this.ratio, this.ratio);
    o.lineJoin = o.lineCap = 'round';
    const path = () => {
      o.beginPath();
      for (let s = 0; s <= track.length; s += 4) {
        const p = track.pointAt(s);
        const [x, y] = this.map(p.x, p.z);
        if (s === 0) o.moveTo(x, y); else o.lineTo(x, y);
      }
      o.closePath();
    };
    path(); o.strokeStyle = 'rgba(20, 28, 34, 0.75)'; o.lineWidth = 7; o.stroke();
    path(); o.strokeStyle = 'rgba(236, 234, 224, 0.95)'; o.lineWidth = 3; o.stroke();
    // Start line tick.
    const a = track.pointAt(0).addScaledVector(track.rightAt(0), -30);
    const b = track.pointAt(0).addScaledVector(track.rightAt(0), 30);
    const [ax, ay] = this.map(a.x, a.z), [bx, by] = this.map(b.x, b.z);
    o.beginPath(); o.moveTo(ax, ay); o.lineTo(bx, by);
    o.strokeStyle = '#e8873a'; o.lineWidth = 2; o.stroke();
  }

  draw(cars: MapDot[]): void {
    const g = this.g;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, this.canvas.width, this.canvas.height);
    g.drawImage(this.outline, 0, 0);
    g.setTransform(this.ratio, 0, 0, this.ratio, 0, 0);
    // Bots first so the player's dot is always on top.
    for (const pass of [false, true]) {
      for (const car of cars) {
        if (car.isPlayer !== pass) continue;
        const [x, y] = this.map(car.x, car.z);
        g.beginPath();
        g.arc(x, y, car.isPlayer ? 5 : 3.5, 0, Math.PI * 2);
        g.fillStyle = car.isPlayer ? '#e8873a' : car.faded ? 'rgba(60,70,78,0.45)' : '#3c464e';
        g.fill();
        g.lineWidth = 1.5;
        g.strokeStyle = car.isPlayer ? '#fff' : 'rgba(255,255,255,0.85)';
        g.stroke();
      }
    }
  }
}
