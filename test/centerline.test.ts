import { describe, expect, it } from 'vitest';
import { Centerline } from '../src/sim/centerline';

// 100 × 100 square, clockwise on screen (y down): right, down, left, up
const square = new Centerline([
  { x: 0, y: 0 },
  { x: 100, y: 0 },
  { x: 100, y: 100 },
  { x: 0, y: 100 },
]);

describe('Centerline', () => {
  it('measures the closed loop length', () => {
    expect(square.length).toBeCloseTo(400);
  });

  it('wraps distances into [0, length)', () => {
    expect(square.wrap(450)).toBeCloseTo(50);
    expect(square.wrap(-50)).toBeCloseTo(350);
  });

  it('gives the shortest signed distance across the wrap point', () => {
    expect(square.delta(390, 10)).toBeCloseTo(20);
    expect(square.delta(10, 390)).toBeCloseTo(-20);
  });

  it('finds points and travel direction along the line', () => {
    const p = square.pointAt(150);
    expect(p.x).toBeCloseTo(100);
    expect(p.y).toBeCloseTo(50);
    expect(p.angle).toBeCloseTo(Math.PI / 2); // heading down
  });

  it('projects a point onto the nearest segment with a signed offset', () => {
    // Inside the square is to the right of travel direction (clockwise loop, y down)
    const inside = square.project(50, 10);
    expect(inside.s).toBeCloseTo(50);
    expect(inside.offset).toBeCloseTo(10);

    const outside = square.project(50, -10);
    expect(outside.s).toBeCloseTo(50);
    expect(outside.offset).toBeCloseTo(-10);
  });

  it('only searches near the hint when given a window', () => {
    // (50, 50) is equally near every side; with a hint near s = 250 it must pick the bottom side
    const p = square.project(50, 55, 250, 30);
    expect(p.s).toBeCloseTo(250);
  });
});
