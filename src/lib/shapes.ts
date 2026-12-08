import { Circle, Ellipse, FabricObject, Line, Path, Polygon, Rect, Triangle } from "fabric";

function regularPolygon(sides: number, r: number, rotate = -Math.PI / 2) {
  return Array.from({ length: sides }, (_, i) => {
    const a = rotate + (i * 2 * Math.PI) / sides;
    return { x: r * Math.cos(a), y: r * Math.sin(a) };
  });
}

function star(points: number, outer: number, inner: number) {
  return Array.from({ length: points * 2 }, (_, i) => {
    const a = -Math.PI / 2 + (i * Math.PI) / points;
    const r = i % 2 ? inner : outer;
    return { x: r * Math.cos(a), y: r * Math.sin(a) };
  });
}

export interface ShapeDef {
  key: string;
  label: string;
  make: (fill: string) => FabricObject;
}

export const SHAPES: ShapeDef[] = [
  { key: "square", label: "Square", make: (fill) => new Rect({ width: 300, height: 300, fill }) },
  { key: "rounded", label: "Rounded", make: (fill) => new Rect({ width: 300, height: 300, rx: 48, ry: 48, fill }) },
  { key: "circle", label: "Circle", make: (fill) => new Circle({ radius: 150, fill }) },
  { key: "ellipse", label: "Oval", make: (fill) => new Ellipse({ rx: 200, ry: 120, fill }) },
  { key: "triangle", label: "Triangle", make: (fill) => new Triangle({ width: 300, height: 260, fill }) },
  { key: "diamond", label: "Diamond", make: (fill) => new Polygon(regularPolygon(4, 160), { fill }) },
  { key: "pentagon", label: "Pentagon", make: (fill) => new Polygon(regularPolygon(5, 160), { fill }) },
  { key: "hexagon", label: "Hexagon", make: (fill) => new Polygon(regularPolygon(6, 160, 0), { fill }) },
  { key: "octagon", label: "Octagon", make: (fill) => new Polygon(regularPolygon(8, 160, Math.PI / 8), { fill }) },
  { key: "star", label: "Star", make: (fill) => new Polygon(star(5, 160, 66), { fill }) },
  { key: "burst", label: "Burst", make: (fill) => new Polygon(star(12, 160, 120), { fill }) },
  {
    key: "shield",
    label: "Shield",
    make: (fill) => new Path("M150 0 L300 50 V140 C300 230 230 290 150 320 C70 290 0 230 0 140 V50 Z", { fill }),
  },
  {
    key: "ring",
    label: "Ring",
    make: (fill) => new Circle({ radius: 140, fill: "", stroke: fill, strokeWidth: 24 }),
  },
  {
    key: "frame",
    label: "Frame",
    make: (fill) => new Rect({ width: 300, height: 300, rx: 24, ry: 24, fill: "", stroke: fill, strokeWidth: 20 }),
  },
  {
    key: "line",
    label: "Line",
    make: (fill) => new Line([0, 0, 320, 0], { stroke: fill, strokeWidth: 12, strokeLineCap: "round" }),
  },
  {
    key: "banner",
    label: "Ribbon",
    make: (fill) => new Path("M0 20 H360 L330 60 L360 100 H0 L30 60 Z", { fill }),
  },
];

/** Shapes drawn with a stroke instead of a fill: colour edits should change the stroke. */
export function isOutlineShape(o: FabricObject) {
  return (!o.fill || o.fill === "transparent") && !!o.stroke;
}
