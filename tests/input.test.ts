import { expect, test } from 'vitest';
import { Keyboard } from '../src/input';

function setup() {
  const target = new EventTarget();
  const kb = new Keyboard(target);
  const fire = (type: string, code = '', repeat = false) => {
    const e = new Event(type) as Event & { code: string; repeat: boolean };
    e.code = code;
    e.repeat = repeat;
    target.dispatchEvent(e);
  };
  return { kb, fire };
}

test('arrows map to throttle, brake and steer', () => {
  const { kb, fire } = setup();
  fire('keydown', 'ArrowUp');
  fire('keydown', 'ArrowRight');
  let i = kb.sample();
  expect(i.throttle).toBe(1);
  expect(i.brake).toBe(0);
  expect(i.steer).toBe(1);
  fire('keyup', 'ArrowUp');
  fire('keyup', 'ArrowRight');
  fire('keydown', 'ArrowDown');
  fire('keydown', 'ArrowLeft');
  i = kb.sample();
  expect(i.throttle).toBe(0);
  expect(i.brake).toBe(1);
  expect(i.steer).toBe(-1);
});

test('left and right together steer straight', () => {
  const { kb, fire } = setup();
  fire('keydown', 'ArrowLeft');
  fire('keydown', 'ArrowRight');
  expect(kb.sample().steer).toBe(0);
});

test('Z is held drift', () => {
  const { kb, fire } = setup();
  fire('keydown', 'KeyZ');
  expect(kb.sample().drift).toBe(true);
  expect(kb.sample().drift).toBe(true);
  fire('keyup', 'KeyZ');
  expect(kb.sample().drift).toBe(false);
});

test('X and C are edges: true for one sample only, ignoring auto-repeat', () => {
  const { kb, fire } = setup();
  fire('keydown', 'KeyX');
  fire('keydown', 'KeyC');
  let i = kb.sample();
  expect(i.nitroPressed).toBe(true);
  expect(i.shockwavePressed).toBe(true);
  fire('keydown', 'KeyX', true);
  i = kb.sample();
  expect(i.nitroPressed).toBe(false);
  expect(i.shockwavePressed).toBe(false);
  fire('keyup', 'KeyX');
  fire('keydown', 'KeyX');
  expect(kb.sample().nitroPressed).toBe(true);
});

test('blur releases every held key', () => {
  const { kb, fire } = setup();
  fire('keydown', 'ArrowUp');
  fire('keydown', 'ArrowLeft');
  fire('keydown', 'KeyZ');
  fire('blur');
  const i = kb.sample();
  expect(i.throttle).toBe(0);
  expect(i.steer).toBe(0);
  expect(i.drift).toBe(false);
});

test('menu events: arrows, Z confirm, Escape pause', () => {
  const { kb, fire } = setup();
  fire('keydown', 'ArrowUp');
  fire('keydown', 'ArrowDown');
  fire('keydown', 'KeyZ');
  fire('keydown', 'Escape');
  fire('keydown', 'KeyZ', true);
  expect(kb.drainMenuEvents()).toEqual(['up', 'down', 'confirm', 'pause']);
  expect(kb.drainMenuEvents()).toEqual([]);
});
