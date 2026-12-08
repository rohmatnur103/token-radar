// Token Radar, model radar-2.
//
// One sealed snapshot in, one ranked board out. The board covers every slug in
// the snapshot's watchlist (the floor, never the ceiling) plus every other
// protocol below the floor that passes the watchlist's own exclusion rule:
// it records no token, it is not a versioned pool, not an exchange product,
// and not a wrapped, staked or bridged product of a token that already
// trades. Protocols above the floor that the watchlist leaves out are left
// out: the house's list is the reading of DefiLlama's parent-protocol record,
// which the snapshot does not carry, so the board trusts the list there.
//
// Implied value follows only from the snapshot's own figures, through five
// multipliers that the dashboard states and the detail view breaks down:
//
//   base      = tvl_usd x 0.25
//   growth    = 1 + clamp(change_7d, -60, 120) / 100 x 0.6
//               A protocol whose TVL is growing fast is worth more than one
//               the same size that is shrinking; the clamp keeps one wild
//               week from deciding the board.
//   maturity  = 0.55 + min(age_days, 1460) / 1460 x 0.55
//               Age is the time since DefiLlama first listed the protocol:
//               the best record of how long it has run with no token. A
//               protocol that has run four years with no token has proved
//               it can hold value without one; an unknown age uses 365 days.
//   breadth   = 0.92 + 0.04 x min(chains, 4)
//               A protocol live on more chains reaches more users and more
//               liquidity; the gain caps at four chains so a chain count
//               alone cannot carry a row.
//   category  = 1.12 for the most tokenisable businesses (exchanges,
//               lending, derivatives, yield), 1.05 for capital allocators,
//               curators, RWA and prediction markets, 0.94 for bridges and
//               wrappers, 1.00 for everything else. The category is read
//               from the snapshot's own category field; no protocol name is
//               ever special-cased and the same function scores every row.
//
//   implied   = max(1, round(base x growth x maturity x breadth x category))
//
// Live-token protocols are kept apart and shown at their market cap, never
// mixed into the ranked board: a token that already trades has a price, and
// a model estimate next to it would be a lie.

export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

export interface ModelConstants {
  base_multiple: number;
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
  unknown_age_days: number;
  breadth_base: number;
  breadth_per_chain: number;
  breadth_max_chains: number;
}

export const MODEL: ModelConstants = {
  base_multiple: 0.25,
  growth_weight: 0.6,
  growth_floor: -60,
  growth_cap: 120,
  maturity_floor: 0.55,
  maturity_range: 0.55,
  maturity_days: 1460,
  unknown_age_days: 365,
  breadth_base: 0.92,
  breadth_per_chain: 0.04,
  breadth_max_chains: 4,
};

export const MODEL_VERSION = 'radar-2';

/** Live-token protocols the dashboard sets aside, by market cap. */
export const LIVE_ROWS = 24;

export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: 'pre-token';
  age_days: number | null;
  implied_value_usd: number;
  model: {
    base_multiple: number;
    growth_pct: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    breadth_multiplier: number;
    category_multiplier: number;
    age_days: number | null;
  };
  farm_steps: string[];
}

export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  age_days: number | null;
  implied_value_usd: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  breadth_multiplier: number;
  category_multiplier: number;
}

export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  rows: RadarRow[];
  live: LiveRow[];
}

export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;

function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/**
 * The category multiplier, from the snapshot's category field alone.
 * Table-driven: each row names the substrings that put a category in a
 * band and the band's multiplier. The first row whose substring matches
 * wins; a category no row names scores 1.00. No protocol name is ever
 * special-cased and the same table scores every row.
 */
const CATEGORY_BANDS: { match: string[]; multiplier: number }[] = [
  {
    match: ['dex', 'lend', 'derivative', 'perpetual', 'cdp', 'yield', 'leveraged farm'],
    multiplier: 1.12,
  },
  {
    match: ['rwa', 'curator', 'allocator', 'prediction', 'basis trading', 'restak'],
    multiplier: 1.05,
  },
  {
    match: ['bridge', 'wrapper', 'anchor btc', 'farm'],
    multiplier: 0.94,
  },
];

export function categoryMultiplier(category: string | null): number {
  const c = (category ?? '').toLowerCase();
  for (const band of CATEGORY_BANDS) {
    if (band.match.some((m) => c.includes(m))) return band.multiplier;
  }
  return 1.0;
}

export function impliedValue(protocol: SnapshotProtocol, asOf: string, model: ModelConstants): {
  implied: number; growthPct: number; growthMult: number; maturityMult: number;
  breadthMult: number; categoryMult: number; age: number | null;
} {
  const age = ageDays(asOf, protocol.listed_at);
  const rawGrowth = finite(protocol.change_7d, 0);
  const growthPct = Math.min(model.growth_cap, Math.max(model.growth_floor, rawGrowth));
  const growthMult = 1 + (growthPct / 100) * model.growth_weight;
  const ageForModel = age ?? model.unknown_age_days;
  const maturityMult = model.maturity_floor +
    (Math.min(Math.max(ageForModel, 0), model.maturity_days) / model.maturity_days) * model.maturity_range;
  const breadthMult = model.breadth_base +
    model.breadth_per_chain * Math.min(protocol.chains.length, model.breadth_max_chains);
  const categoryMult = categoryMultiplier(protocol.category);
  const base = protocol.tvl_usd * model.base_multiple;
  const implied = Math.max(1, Math.round(base * growthMult * maturityMult * breadthMult * categoryMult));
  return { implied, growthPct, growthMult, maturityMult, breadthMult, categoryMult, age };
}

const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const EXCLUDED_CATEGORIES = new Set([
  'Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX',
]);
const EXCHANGE_NAMES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];

export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** Whether a protocol may be ranked: it records no token and passes the watchlist's exclusion rule. */
export function isRankable(p: SnapshotProtocol): boolean {
  if (!isPreToken(p)) return false;
  if (p.category !== null && EXCLUDED_CATEGORIES.has(p.category)) return false;
  if (VERSIONED.test(p.name)) return false;
  if (/\b(wrapped|staked|staking)\b/i.test(p.name)) return false;
  if (EXCHANGE_NAMES.some((e) => p.name.startsWith(e))) return false;
  return true;
}

function bySlug(protocols: SnapshotProtocol[]): Map<string, SnapshotProtocol> {
  return new Map(protocols.map((p) => [p.slug, p]));
}

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): BoardRow[] {
  const index = bySlug(snapshot.protocols);
  const chosen = new Map<string, SnapshotProtocol>();
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  // Early radar: rankable protocols below the floor, by TVL. The floor is
  // relaxed, the exclusion rule is not.
  const early = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isRankable(p) && p.tvl_usd < snapshot.floor_usd)
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
  for (const p of early) chosen.set(p.slug, p);

  const scored = [...chosen.values()].map((p) => {
    const v = impliedValue(p, snapshot.as_of, model);
    return { p, ...v };
  });
  scored.sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  return scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    mcap_usd: s.p.mcap_usd,
    listed_at: s.p.listed_at,
    gecko_id: s.p.gecko_id,
    symbol: s.p.symbol,
    token_status: 'pre-token' as const,
    age_days: s.age,
    implied_value_usd: s.implied,
    model: {
      base_multiple: model.base_multiple,
      growth_pct: s.growthPct,
      growth_multiplier: round4(s.growthMult),
      maturity_multiplier: round4(s.maturityMult),
      breadth_multiplier: round4(s.breadthMult),
      category_multiplier: round4(s.categoryMult),
      age_days: s.age,
    },
    farm_steps: farmSteps(s.p, s.age).map(stepText),
  }));
}

export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/**
 * The farm capital for a protocol, by TVL band: the bigger the protocol,
 * the bigger the position the plan sizes. Table-driven so the bands read
 * as data, not as a chain of comparisons.
 */
const CAPITAL_BANDS: { atLeast: number; capital: number }[] = [
  { atLeast: 5_000_000_000, capital: 250 },
  { atLeast: 1_000_000_000, capital: 150 },
  { atLeast: 100_000_000, capital: 100 },
];

function capitalFor(p: SnapshotProtocol): number {
  for (const band of CAPITAL_BANDS) if (p.tvl_usd >= band.atLeast) return band.capital;
  return 50;
}

/**
 * How long a farm position should be held, by the protocol's age: a young
 * protocol needs a longer hold before its activity is counted in more than
 * one snapshot; an unknown age is treated as a young one.
 */
const HOLD_BANDS: { under: number; days: number }[] = [
  { under: 180, days: 60 },
  { under: 365, days: 45 },
];

function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  for (const band of HOLD_BANDS) if (age < band.under) return band.days;
  return 30;
}

/**
 * The farm action for a protocol, by its category: each row names the
 * substrings that select it and the sentence it writes, with the capital,
 * the protocol name and the chain filled in. The first row whose substring
 * matches wins; a category no row names deposits USDC. The wording is the
 * plan's: an action with a cost and a time, never a promise of a token.
 */
const ACTION_ROWS: { match: string[]; write: (capital: number, name: string, chain: string) => string }[] = [
  {
    match: ['lend', 'cdp', 'collateral'],
    write: (capital, name, chain) => `Supply $${capital} of USDC to ${name} on ${chain} and keep the position open.`,
  },
  {
    match: ['dex', 'yield', 'leveraged farm'],
    write: (capital, name, chain) => `Provide $${capital} of liquidity to ${name}'s main pool on ${chain} and keep the position open.`,
  },
  {
    match: ['bridge'],
    write: (capital, name, chain) => `Bridge $${capital} of USDC to ${chain} through ${name} and use the bridged funds in its app.`,
  },
  {
    match: ['staking', 'restak'],
    write: (capital, name, chain) => `Stake $${capital} of the chain's staking asset through ${name} and keep the receipt.`,
  },
  {
    match: ['perpetual', 'derivative'],
    write: (capital, name, chain) => `Deposit $${capital} of USDC as margin on ${name} and open one small hedge.`,
  },
  {
    match: ['prediction'],
    write: (capital, name, chain) => `Fund $${capital} and place one market position on ${name}.`,
  },
  {
    match: ['curator', 'allocator'],
    write: (capital, name, chain) => `Deposit $${capital} into a ${name} vault on ${chain} and keep the shares.`,
  },
  {
    match: ['stable'],
    write: (capital, name, chain) => `Mint or deposit $${capital} of the stable asset through ${name} on ${chain}.`,
  },
  {
    match: ['rwa'],
    write: (capital, name, chain) => `Mint $${capital} of the protocol's yield asset on ${chain} and hold it.`,
  },
  {
    match: ['insurance'],
    write: (capital, name, chain) => `Buy $${capital} of cover from ${name} on ${chain} and keep the policy.`,
  },
];

function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  for (const row of ACTION_ROWS) {
    if (row.match.some((m) => c.includes(m))) return row.write(capital, p.name, chain);
  }
  return `Deposit $${capital} of USDC into ${p.name} on ${chain} and keep the position open.`;
}

/**
 * A protocol's farm plan: seven steps, each an action with a cost and a
 * time, derived from the protocol's own record (category, chains, TVL, age).
 * No step promises a token or a reward: a farm plan is how to use the
 * protocol, not a claim that it will pay.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const action = actionFor(p, capital, chain);
  return [
    { text: `Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.`, cost: 'under $3 of gas for the first transaction', time: '5 minutes' },
    { text: action, cost: `$${capital} of capital and about $${capital >= 150 ? 8 : 4} of gas`, time: '15 minutes to set up' },
    { text: `Make one qualifying action each week, such as a deposit, a borrow, a swap or a vote.`, cost: 'about $2 of gas a week', time: '10 minutes a week' },
    { text: `Hold the position for at least ${hold} days so the activity is counted in more than one snapshot.`, cost: `the $${capital} stays in the position`, time: `${hold} days` },
    { text: `Check the protocol's own points or rewards page once a week, and never pay anyone to claim or to join a list.`, cost: 'no fee to check', time: '10 minutes a week' },
    { text: `Before you withdraw, confirm the claim link on the protocol's own site or docs, and stop if a link asks for your seed phrase.`, cost: 'no fee to check, and never pay to claim', time: '10 minutes' },
    { text: `Write the wallet, the dates and every transaction in a farm log so you can repeat the position or unwind it.`, cost: 'nothing but the log', time: '5 minutes' },
  ];
}

export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
    }));
}

export function radarRow(row: BoardRow): RadarRow {
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    mcap_usd: row.mcap_usd,
    listed_at: row.listed_at,
    age_days: row.age_days,
    implied_value_usd: row.implied_value_usd,
    growth_multiplier: row.model.growth_multiplier,
    maturity_multiplier: row.model.maturity_multiplier,
    breadth_multiplier: row.model.breadth_multiplier,
    category_multiplier: row.model.category_multiplier,
  };
}

export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot, model);
  const live = liveRows(snapshot);
  const early = board.filter((r) => !snapshot.watchlist.includes(r.slug)).length;
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early,
    live_size: live.length,
    rows: board.map(radarRow),
    live,
  };
  return { board, radar };
}

export interface BoardSummary {
  rows: number;
  watchlistRows: number;
  earlyRows: number;
  totalTvlUsd: number;
  totalImpliedUsd: number;
  medianImpliedUsd: number;
  topImpliedUsd: number;
  topCategories: { category: string; rows: number; totalImpliedUsd: number }[];
}

/**
 * A board's summary in one place, for the run log and the dashboard's
 * lede: how many rows, how much TVL and implied value they carry, the
 * median row, and the three categories that carry the most implied value.
 * Nothing here changes the board: it only reads it.
 */
export function summarizeBoard(board: BoardRow[], snapshot: Snapshot): BoardSummary {
  const implied = board.map((r) => r.implied_value_usd).sort((a, b) => a - b);
  const median = implied.length === 0 ? 0 : implied[Math.floor(implied.length / 2)]!;
  const byCategory = new Map<string, { rows: number; totalImpliedUsd: number }>();
  for (const row of board) {
    const key = row.category ?? 'Other';
    const acc = byCategory.get(key) ?? { rows: 0, totalImpliedUsd: 0 };
    acc.rows += 1;
    acc.totalImpliedUsd += row.implied_value_usd;
    byCategory.set(key, acc);
  }
  const topCategories = [...byCategory.entries()]
    .map(([category, acc]) => ({ category, rows: acc.rows, totalImpliedUsd: acc.totalImpliedUsd }))
    .sort((a, b) => b.totalImpliedUsd - a.totalImpliedUsd || (a.category < b.category ? -1 : 1))
    .slice(0, 3);
  return {
    rows: board.length,
    watchlistRows: board.filter((r) => snapshot.watchlist.includes(r.slug)).length,
    earlyRows: board.filter((r) => !snapshot.watchlist.includes(r.slug)).length,
    totalTvlUsd: board.reduce((n, r) => n + r.tvl_usd, 0),
    totalImpliedUsd: board.reduce((n, r) => n + r.implied_value_usd, 0),
    medianImpliedUsd: median,
    topImpliedUsd: implied.length === 0 ? 0 : implied[implied.length - 1]!,
    topCategories,
  };
}

export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
