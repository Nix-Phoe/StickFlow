import { box, disc, inside, METAL_DARK, METAL_LIGHT, OUTLINE, polygon, segment, solid, stroke, tube, WOOD, WOOD_DARK, type ObjectPainter } from './pen';

export const soccerBall: ObjectPainter = (c) => {
  const ball = disc(0, 0, 18.7);
  const around = (radius: number, i: number, x = 0, y = 0, start = -Math.PI / 2): [number, number] => {
    const angle = start + (i * 2 * Math.PI) / 5;
    return [x + radius * Math.cos(angle), y + radius * Math.sin(angle)];
  };
  const pentagon = (radius: number, x: number, y: number, start: number): void =>
    solid(c, OUTLINE, polygon(...[0, 1, 2, 3, 4].map((i) => around(radius, i, x, y, start))), 0);
  solid(c, '#f7f8fa', ball);
  inside(c, ball, () => {
    pentagon(6.8, 0, 0, -Math.PI / 2);
    for (let i = 0; i < 5; i += 1) {
      stroke(c, OUTLINE, 1.6, polygon(around(6, i), around(14, i)));
      const [x, y] = around(18.5, i);
      pentagon(6.6, x, y, Math.PI / 2 + (i * 2 * Math.PI) / 5);
    }
  });
  stroke(c, OUTLINE, 2.5, ball);
};

export const basketball: ObjectPainter = (c) => {
  const ball = disc(0, 0, 20.7);
  solid(c, '#ec8a3c', ball);
  inside(c, ball, () => {
    stroke(c, OUTLINE, 1.8, segment(0, -22, 0, 22));
    stroke(c, OUTLINE, 1.8, segment(-22, 0, 22, 0));
    stroke(c, OUTLINE, 1.8, disc(-25, 0, 15.5));
    stroke(c, OUTLINE, 1.8, disc(25, 0, 15.5));
  });
  stroke(c, OUTLINE, 2.5, ball);
};

export const tennisRacket: ObjectPainter = (c) => {
  const head = disc(0, -30, 18.5, 22.5);
  inside(c, head, () => {
    for (let x = -15; x <= 15; x += 5) stroke(c, METAL_DARK, 1, segment(x, -54, x, -6));
    for (let y = -50; y <= -10; y += 5) stroke(c, METAL_DARK, 1, segment(-20, y, 20, y));
  });
  tube(c, '#e0505f', 3, segment(-10, -11, 0, 5));
  tube(c, '#e0505f', 3, segment(10, -11, 0, 5));
  tube(c, '#e0505f', 3.6, head);
  solid(c, '#6b7488', box(-3.7, 4, 7.4, 50, 3));
  for (let y = 24; y <= 48; y += 6) stroke(c, METAL_LIGHT, 1, segment(-2, y + 1.5, 2, y - 1.5));
};

export const hockeyStick: ObjectPainter = (c) => {
  tube(c, WOOD, 6, (p) => {
    p.moveTo(-20, -65);
    p.lineTo(4, 56);
    p.quadraticCurveTo(6, 63, 13, 63);
    p.lineTo(20, 62);
  });
  // Ruban du manche et de la lame.
  stroke(c, '#6b7488', 6, segment(-20, -65, -15.6, -43));
  stroke(c, METAL_LIGHT, 6, segment(12, 63, 20, 62));
};

export const baseballBat: ObjectPainter = (c) => {
  const bat = (p: CanvasRenderingContext2D): void => {
    p.moveTo(-3, 46);
    p.bezierCurveTo(-3, 10, -8, -6, -8, -38);
    p.quadraticCurveTo(-8, -50.5, 0, -50.5);
    p.quadraticCurveTo(8, -50.5, 8, -38);
    p.bezierCurveTo(8, -6, 3, 10, 3, 46);
    p.closePath();
  };
  solid(c, WOOD, bat);
  inside(c, bat, () => {
    c.fillStyle = WOOD_DARK;
    c.fillRect(-10, 20, 20, 30);
    stroke(c, '#e2b27a', 2, segment(-3.5, -40, -3.5, -14));
  });
  stroke(c, OUTLINE, 2.5, bat);
  solid(c, WOOD, box(-6, 44.5, 12, 6, 3));
};
