import { box, disc, GOLD, inside, METAL, METAL_LIGHT, OUTLINE, polygon, segment, solid, stroke, tube, type ObjectPainter } from './pen';

export const bottle: ObjectPainter = (c) => {
  const body = box(-12.5, -17, 25, 47, 7);
  solid(c, METAL_LIGHT, box(-6.5, -23, 13, 8, 1));
  solid(c, '#45a9dc', body);
  inside(c, body, () => {
    c.fillStyle = METAL_LIGHT;
    c.fillRect(-14, 2, 28, 11);
    stroke(c, '#8fd0f0', 2.5, segment(-7, -9, -7, -3));
  });
  stroke(c, OUTLINE, 2.5, body);
  solid(c, '#ec8a3c', box(-8, -30.5, 16, 8, 3));
};

export const whistle: ObjectPainter = (c) => {
  solid(c, GOLD, (p) => {
    p.arc(-7, 2, 11.7, -0.26, 1.5 * Math.PI);
    p.lineTo(20.5, -9.7);
    p.lineTo(20.5, -1);
    p.closePath();
  });
  solid(c, OUTLINE, box(2, -10, 6, 5, 1), 0);
  solid(c, '#f7dd98', disc(-7, 2, 5), 2);
};

export const dumbbell: ObjectPainter = (c) => {
  solid(c, METAL, box(-30, -3, 60, 6, 2));
  for (const side of [-1, 1]) {
    solid(c, '#8791a5', box(side * 31 - 4.5, -10, 9, 20, 3));
    solid(c, '#6b7488', box(side * 22 - 4.5, -15.5, 9, 31, 3));
  }
};

export const cone: ObjectPainter = (c) => {
  const body = polygon([-3.5, -22.5], [3.5, -22.5], [14.5, 18], [-14.5, 18]);
  solid(c, '#ec7a35', body);
  inside(c, body, () => {
    c.fillStyle = '#f7f8fa';
    c.fillRect(-20, -11, 40, 8);
    c.fillRect(-20, 5, 40, 7);
  });
  stroke(c, OUTLINE, 2.5, body);
  solid(c, '#ec7a35', box(-21.5, 16.5, 43, 7, 3));
};

export const stopwatch: ObjectPainter = (c) => {
  tube(c, METAL, 3.5, segment(13, -9, 15.5, -11.5));
  solid(c, METAL, box(-2.5, -20, 5, 8));
  solid(c, METAL, box(-5, -24.5, 10, 6, 2));
  solid(c, METAL, disc(0, 5, 19));
  solid(c, '#f7f8fa', disc(0, 5, 14), 1.5);
  for (const [x, y] of [[0, -1], [1, 0], [0, 1], [-1, 0]] as const) {
    stroke(c, OUTLINE, 1.6, segment(x * 11, 5 + y * 11, x * 9.5, 5 + y * 9.5));
  }
  stroke(c, '#e0505f', 2, segment(0, 5, 5, -2.5));
  solid(c, OUTLINE, disc(0, 5, 1.8), 0);
};
