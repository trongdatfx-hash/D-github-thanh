import {SpectrumPrimitive} from './spectrum-primitive.mjs?v=20261104-oi-smooth1';

export const WLR_ANGLE_MODE = 'angle3';
const WINDOW_CANDLES = 24;
const MIN_SEGMENT_BARS = 3;
const CONFIRMATION_BARS = 2;
const ATR_TOLERANCE = .20;
const finite = Number.isFinite;

function isBand(row) {
  return finite(row?.t) && finite(row.upper) && finite(row.lower) && row.upper >= row.lower;
}

function midpoint(row) {
  return (row.upper + row.lower) / 2;
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export function angleBandSegments(bands, {step, now, atrByTime = new Map()}) {
  if (!finite(step) || step <= 0 || !finite(now) || !isBand(bands.at(-1))) return null;

  let first = bands.length - 1;
  while (first > 0 && isBand(bands[first - 1]) && bands[first].t - bands[first - 1].t === step) first--;

  const points = bands.slice(first);
  const closedCount = points.findIndex(row => row.t + step > now);
  const closed = closedCount < 0 ? points.length : closedCount;
  if (closed < MIN_SEGMENT_BARS + 1) return null;

  const confirmed = [];
  let start = 0, direction = null, pending = null;
  for (let i = MIN_SEGMENT_BARS; i < closed; i++) {
    const row = points[i];
    const delta = midpoint(row) - midpoint(points[i - MIN_SEGMENT_BARS]);
    const atr = atrByTime.get(row.t);
    const scale = finite(atr) && atr > 0 ? atr : Math.max((row.upper - row.lower) / 2, 1e-9);
    const next = Math.abs(delta) >= scale * ATR_TOLERANCE ? Math.sign(delta) : 0;
    if (next === direction) {
      pending = null;
      continue;
    }
    if (pending?.direction !== next) pending = {direction: next, first: i};
    if (i - pending.first + 1 < CONFIRMATION_BARS) continue;
    if (direction === null) {
      direction = next;
      pending = null;
      continue;
    }

    const pivot = Math.max(start + MIN_SEGMENT_BARS, pending.first - 1);
    if (pivot >= i) continue;
    confirmed.push({start, end: pivot, direction, confirmedAt: row.t + step});
    start = pivot;
    direction = next;
    pending = null;
  }

  const last = Math.min(closed, points.length - 1);
  const windowStart = Math.max(0, closed - WINDOW_CANDLES);
  const visibleSegments = [
    ...confirmed,
    {start, end: last, direction: direction ?? pending?.direction ?? 0, confirmedAt: null}
  ].filter(segment => segment.end > windowStart).slice(-3);
  if (!visibleSegments.length) return null;

  const firstIndex = Math.max(windowStart, visibleSegments[0].start);
  return {
    points: points.slice(firstIndex, last + 1),
    closed: closed - firstIndex,
    segments: visibleSegments.map(segment => ({
      ...segment,
      start: Math.max(firstIndex, segment.start) - firstIndex,
      end: segment.end - firstIndex
    }))
  };
}

export function projectAngleBands(model, timeToX, priceToY) {
  if (!model) return null;
  const xs = model.points.map(row => timeToX(row.t / 1000));
  if (xs.some((x, i) => !finite(x) || (i > 0 && x <= xs[i - 1]))) return null;

  let relativeY = 0;
  const offsets = [], halfWidths = [];
  const segments = model.segments.map(segment => {
    const x1 = xs[segment.start], x2 = xs[segment.end];
    const y1 = relativeY;
    const y2 = (relativeY -= segment.direction * (x2 - x1));
    for (let i = segment.start; i <= segment.end && i < model.closed; i++) {
      if (i !== 0 && i === segment.start) continue;
      const row = model.points[i];
      const mid = priceToY(midpoint(row)), upper = priceToY(row.upper), lower = priceToY(row.lower);
      if (!finite(mid) || !finite(upper) || !finite(lower)) continue;
      offsets.push(mid - (y1 - segment.direction * (xs[i] - x1)));
      halfWidths.push(Math.abs(lower - upper) / 2);
    }
    return {...segment, x1, y1, x2, y2};
  });
  if (!offsets.length) return null;
  const offset = median(offsets);
  return {
    halfWidth: median(halfWidths),
    segments: segments.map(segment => ({...segment, y1: segment.y1 + offset, y2: segment.y2 + offset}))
  };
}

export function mountWlrAngleBands({chart, price}) {
  let model = null, bandColor = null;
  const primitive = new SpectrumPrimitive(({context, mediaSize}) => {
    const plot = projectAngleBands(model,
      time => chart.timeScale().timeToCoordinate(time),
      value => price.priceToCoordinate(value));
    if (!plot) return;

    context.beginPath();
    context.rect(0, 0, mediaSize.width, mediaSize.height);
    context.clip();
    context.lineWidth = 2;
    context.lineCap = 'round';
    for (const segment of plot.segments) {
      context.setLineDash(segment.confirmedAt === null ? [5, 4] : []);
      const row = model.points[Math.min(segment.end, model.closed - 1)];
      for (const [field, sign] of [['upper', -1], ['lower', 1]]) {
        const shift = plot.halfWidth * sign;
        context.strokeStyle = bandColor(field, row);
        context.beginPath();
        context.moveTo(segment.x1, segment.y1 + shift);
        context.lineTo(segment.x2, segment.y2 + shift);
        context.stroke();
      }
    }
  });
  price.attachPrimitive(primitive);
  return {
    update(next, color) {
      if (!next && !model) return;
      model = next;
      bandColor = color;
      primitive.redraw();
    }
  };
}
