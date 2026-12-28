/**
 * Taking back one step on the calendar. Only what that step changed is put back, so a photo, a
 * backup or another entry added since then stays. No DOM here, so node can test it.
 */
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const keysOf = (a, b) => new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})]);

/** A copy of the calendar's part of the data: taken before and after a step. */
export const picture = ({ days, plan }) => structuredClone({ days, plan });

/** Set or remove obj[key]. */
function put(obj, key, value) {
  if (value === undefined) delete obj[key];
  else obj[key] = structuredClone(value);
}

/** Lists of things with an id: what the step added goes, removed comes back, changed is put back. */
function undoList(now, before, after) {
  const find = (list, id) => list.find((x) => x.id === id);
  const out = now.filter((x) => find(before, x.id) || !find(after, x.id)).map((x) => {
    const [b, a] = [find(before, x.id), find(after, x.id)];
    return b && a && !same(b, a) ? structuredClone(b) : x;
  });
  before.forEach((x, i) => {
    if (!find(after, x.id) && !find(out, x.id)) out.splice(Math.min(i, out.length), 0, structuredClone(x));
  });
  // only the order changed
  const ids = (list) => list.map((x) => x.id);
  if (!same(ids(before), ids(after)) && same([...ids(before)].sort(), [...ids(after)].sort())) {
    const at = (x) => (ids(before).includes(x.id) ? ids(before).indexOf(x.id) : Infinity);
    out.sort((x, y) => at(x) - at(y));
  }
  return out;
}

const isList = (v) => Array.isArray(v) && v.every((x) => x && typeof x === "object" && "id" in x);

/** Put back in `data` what changed between the two pictures. */
export function undoStep(data, { before, after }) {
  for (const day of keysOf(before.days, after.days)) {
    const [b, a] = [before.days[day], after.days[day]];
    if (same(b, a)) continue;
    const now = { ...(data.days[day] ?? {}) };
    for (const k of keysOf(b, a)) if (!same(b?.[k], a?.[k])) put(now, k, b?.[k]);
    if (Object.keys(now).length) data.days[day] = now;
    else delete data.days[day];
  }
  for (const k of keysOf(before.plan, after.plan)) {
    const [b, a] = [before.plan[k], after.plan[k]];
    if (same(b, a)) continue;
    if (b === undefined && same(data.plan[k], a)) delete data.plan[k]; // was never set: back to the defaults
    else if (isList(b ?? []) && isList(a ?? []) && Array.isArray(data.plan[k])) data.plan[k] = undoList(data.plan[k], b ?? [], a ?? []);
    else put(data.plan, k, b);
  }
}
