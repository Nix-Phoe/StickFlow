import { box, disc, GOLD, inside, METAL, METAL_DARK, METAL_LIGHT, polygon, segment, solid, stroke, tube, WOOD, WOOD_DARK, type ObjectPainter } from './pen';

export const sword: ObjectPainter = (c) => {
  solid(c, METAL, polygon([0, -56], [6, -45], [6, 24], [-6, 24], [-6, -45]));
  stroke(c, METAL_DARK, 1.5, segment(0, -42, 0, 17));
  solid(c, WOOD_DARK, box(-3.5, 28, 7, 20, 2));
  solid(c, GOLD, box(-14, 22, 28, 8, 4));
  solid(c, GOLD, disc(0, 51.5, 4.5));
};

export const dagger: ObjectPainter = (c) => {
  solid(c, METAL, polygon([0, -27], [5, -17], [5, 5], [-5, 5], [-5, -17]));
  stroke(c, METAL_DARK, 1.2, segment(0, -16, 0, 1));
  solid(c, '#8c3a45', box(-3, 9, 6, 14, 2));
  solid(c, GOLD, box(-10.5, 4, 21, 6, 3));
  solid(c, GOLD, disc(0, 24, 3.2));
};

export const axe: ObjectPainter = (c) => {
  solid(c, WOOD, box(-11, -52, 6, 104, 3));
  const head = (p: CanvasRenderingContext2D): void => {
    p.moveTo(-14, -40);
    p.lineTo(2, -41);
    p.quadraticCurveTo(12, -44, 18, -51.5);
    p.quadraticCurveTo(27, -32, 18, -12.5);
    p.quadraticCurveTo(12, -20, 2, -23);
    p.lineTo(-14, -24);
    p.closePath();
  };
  solid(c, METAL, head);
  // Tranchant plus clair.
  inside(c, head, () =>
    stroke(c, METAL_LIGHT, 7, (p) => {
      p.moveTo(19, -52);
      p.quadraticCurveTo(28, -32, 19, -12);
    }),
  );
  stroke(c, '#2f3440', 2.5, head);
};

export const bow: ObjectPainter = (c) => {
  stroke(c, METAL_DARK, 1.6, segment(-13, -57, -13, 57));
  tube(c, WOOD, 5, (p) => {
    p.moveTo(-13, -57);
    p.quadraticCurveTo(16, -40, 15, 0);
    p.quadraticCurveTo(16, 40, -13, 57);
  });
  tube(c, WOOD_DARK, 5, segment(15, -8, 15, 8));
};

export const shield: ObjectPainter = (c) => {
  const outline = (p: CanvasRenderingContext2D): void => {
    p.moveTo(-30, -30);
    p.quadraticCurveTo(-14, -30, 0, -37);
    p.quadraticCurveTo(14, -30, 30, -30);
    p.lineTo(30, -4);
    p.quadraticCurveTo(28, 22, 0, 37);
    p.quadraticCurveTo(-28, 22, -30, -4);
    p.closePath();
  };
  solid(c, '#4a86e0', outline);
  inside(c, outline, () => {
    c.fillStyle = '#3a6fc0';
    c.fillRect(0, -40, 40, 80);
    stroke(c, METAL_LIGHT, 9, outline);
  });
  stroke(c, '#2f3440', 2.5, outline);
  solid(c, GOLD, disc(0, -5, 8.5));
};
