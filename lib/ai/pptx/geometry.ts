/** Where the blocks of a slide sit, in inches. */

export type Rect = { x: number; y: number; w: number; h: number };

export type Geometry = {
  slide: { w: number; h: number };
  /** Title of a content slide. */
  title: Rect;
  /** Title of a title or section slide. */
  coverTitle: Rect;
  subtitle: Rect;
  /** Everything under the title of a content slide. */
  body: Rect;
  /** Places of two columns, when a template has its own. */
  columns?: [Rect, Rect];
  /** Places of the column titles, when a template has its own. */
  columnTitles?: [Rect, Rect];
};

const LEFT = 0.7;
const WIDTH = 11.93;

/** The 13.33 x 7.5 wide layout. */
export const DEFAULT_GEOMETRY: Geometry = {
  slide: { w: 13.33, h: 7.5 },
  title: { x: LEFT, y: 0.4, w: WIDTH, h: 1.05 },
  coverTitle: { x: LEFT, y: 1.7, w: WIDTH, h: 2.3 },
  subtitle: { x: LEFT, y: 4.5, w: WIDTH, h: 1.9 },
  body: { x: LEFT, y: 1.85, w: WIDTH, h: 4.95 },
};

export const COLUMN_SPLITS = ["equal", "wide_left", "wide_right"] as const;
export type ColumnSplit = (typeof COLUMN_SPLITS)[number];

const COLUMN_GAP = 0.43;
const LEFT_SHARES: Record<ColumnSplit, number> = {
  equal: 0.5,
  wide_left: 0.65,
  wide_right: 0.35,
};

/** Two areas side by side in one. */
export const splitColumns = (
  rect: Rect,
  split: ColumnSplit = "equal"
): [Rect, Rect] => {
  const available = rect.w - COLUMN_GAP;
  const leftWidth = available * LEFT_SHARES[split];
  const rightWidth = available - leftWidth;
  return [
    { ...rect, w: leftWidth },
    { ...rect, x: rect.x + rect.w - rightWidth, w: rightWidth },
  ];
};
