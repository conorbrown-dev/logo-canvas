// Curved text: bend a line of text along an invisible circular arc.
// `curve` runs from -100 (full smile) to 100 (full arch); 0 is straight.
import { FabricText, Path } from "fabric";

export const MAX_SWEEP = (330 * Math.PI) / 180;

export function applyCurve(t: FabricText) {
  const curve = Math.max(-100, Math.min(100, Number((t as any).curve) || 0));
  // Measure the straight width first.
  if (t.path) t.set({ path: undefined });
  t.initDimensions();
  if (!curve) {
    t.setCoords();
    return;
  }
  // Fabric adds letter spacing after the last letter too when text follows a
  // path; leave room for it or the first letter wraps to the far end.
  const length = Math.max(t.width + Math.abs(t.charSpacing / 1000) * t.fontSize + 1, 1);
  const sweep = (Math.abs(curve) / 100) * MAX_SWEEP;
  const radius = length / sweep;
  const large = sweep > Math.PI ? 1 : 0;
  const pt = (a: number) => `${(radius * Math.cos(a)).toFixed(3)} ${(radius * Math.sin(a)).toFixed(3)}`;
  let d: string;
  if (curve > 0) {
    // Arch: left to right over the top, clockwise.
    const a0 = -Math.PI / 2 - sweep / 2;
    const a1 = -Math.PI / 2 + sweep / 2;
    d = `M ${pt(a0)} A ${radius} ${radius} 0 ${large} 1 ${pt(a1)}`;
  } else {
    // Smile: left to right under the bottom, anticlockwise.
    const a0 = Math.PI / 2 + sweep / 2;
    const a1 = Math.PI / 2 - sweep / 2;
    d = `M ${pt(a0)} A ${radius} ${radius} 0 ${large} 0 ${pt(a1)}`;
  }
  const guide = new Path(d, { fill: "", stroke: "", strokeWidth: 0, visible: false, objectCaching: false });
  t.set({ path: guide, pathAlign: "baseline", pathSide: "left", pathStartOffset: 0, textAlign: "center" });
  t.initDimensions();
  t.setCoords();
}
