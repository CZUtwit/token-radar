// Token Launch Radar — the model, radar-5 (token-radar-01).
//
// One sealed DefiLlama snapshot in, one ranked board out. The board ranks every
// pre-token protocol the snapshot can rank: the whole watchlist, plus every
// pre-token protocol below the floor that is not a wrapped, staked or bridged
// product, an exchange, or a versioned pool. Live-token protocols are never
// ranked; they price the board twice over.
//
// The value model is fitted, not picked. On the clean traded comparables
// (traded protocols that pass the same exclusion rules, with a usable
// market-cap-to-TVL ratio), the launch value is a log-log regression:
//
//   log10(market cap) = a + b * log10(TVL) + c * growth
//
// Every candidate term — age, chain count, a category effect, and a shuffled
// control term that must not help — is tested held-out three ways (leave-one-out,
// ten-fold, and walk-forward: earlier listings price later ones). A term enters
// the model only when it lowers the combined leave-one-out and walk-forward
// miss by at least 1% without raising either test by more than 2%; the
// ten-fold miss is reported as a third check. Age, chains and the category
// effect all failed; the fitted model keeps size and growth only, and the
// board shows the whole ablation so the reader can see what was tried and
// what was dropped. A shuffled control term is tested the same way: it must
// fail the rule, which is what shows the rule can tell a real term from noise.
//
// The odds model is a logistic regression on every protocol the rules do not
// exclude, fitted to whether it records a token, from log TVL, log age, the
// category's shrunk token rate and 7-day growth. It is scored by Brier score
// against the base rate, in-sample, ten-fold and walk-forward, and the term
// selection itself is checked nested: the rule picks its terms on the older
// half and is scored on the newer half, against fitting every term and
// against the base rate alone.
//
//   if it launches = 10 ^ fitted log market cap, with a P25-P75 band priced
//                      per category from the leave-one-out residuals of that
//                      category's comparables, shrunk toward the global band
//   implied value   = if it launches x token odds        (the expected value)
//   rank            = by implied value, highest first, with a rank range from
//                     the bands: how far the row could move if every band
//                     landed at its own end
//
// Each farm plan is costed, not just listed. The board states its assumptions:
// farmers share 5% of the launch value; a full position is a $10,000 plan cap,
// the farmer count is the TVL divided by that cap (at least 1000 wallets),
// and the drop is pro-rata to the deposit up to the cap; gas and a 4% annual
// opportunity cost on the deposit. A row is FARM when its net stays positive
// at the low end of its band AND its point estimate pays at least $25 an
// hour; MARGINAL when it pays at the point estimate (or at the low end but
// under $25 an hour); SKIP when it does not pay. The hourly bar is what keeps
// the verdicts a decision instead of a rubber stamp: a plan that pays pennies
// an hour is not worth farming even when it pays. Every row also shows its
// net at three deposit tiers ($500 / $2,500 / the $10,000 cap), the launch
// value at which the capped position breaks even, and a week-by-week timeline
// with exit triggers.
//
// Every row names its three nearest traded comparables — the anchors its
// launch value is priced against, same category first, then nearest by size.
//
// Everything the dashboard claims — the ablation, the Brier scores, the band
// honesty, the 758-protocol ledger, the checksum — is computed here from the
// snapshot at build time, and the dashboard recomputes the checks in the
// browser from board.json. Nothing is hand-written: no names, no numbers.

/** One protocol entry of the sealed snapshot: exactly its ten fields. */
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

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The model's stated assumptions, as the dashboard states them. */
export interface ModelConstants {
  /** Farmers' share of the launch value, as a fraction. */
  drop_share: number;
  /** The plan cap: the deposit a full farm position is priced at, in dollars. */
  plan_cap_usd: number;
  /** Fewest farming wallets a protocol is assumed to have. */
  min_farmers: number;
  /** Most farming wallets a protocol is assumed to have. */
  max_farmers: number;
  /** Annual opportunity cost on the deposit, as a fraction. */
  opportunity_apy: number;
  /** A FARM verdict must pay at least this much an hour, at the low end of the band. */
  hourly_bar_usd: number;
  /** Gas for the setup transactions on a large plan, in dollars. */
  gas_large: number;
  /** Gas for the setup transactions on a small plan, in dollars. */
  gas_small: number;
  /** Gas for each weekly action, in dollars. */
  gas_weekly: number;
  /** Gas to claim, in dollars. */
  gas_claim: number;
  /** Token odds are clamped to this range. */
  odds_floor: number;
  odds_cap: number;
  /** Growth is clamped to this range, in percent. */
  growth_floor: number;
  growth_cap: number;
  /** Category token rates shrink toward the base rate with this prior weight. */
  category_prior: number;
}

export const MODEL: ModelConstants = {
  drop_share: 0.05,
  plan_cap_usd: 10_000,
  min_farmers: 1000,
  max_farmers: 1_000_000,
  opportunity_apy: 0.04,
  hourly_bar_usd: 25,
  gas_large: 3,
  gas_small: 2,
  gas_weekly: 0.5,
  gas_claim: 1,
  odds_floor: 0.02,
  odds_cap: 0.98,
  growth_floor: -50,
  growth_cap: 100,
  category_prior: 3,
};

/** The model's version label, shown on the dashboard. */
export const MODEL_VERSION = 'radar-7';

/** How many live-token protocols the Live view carries, by market cap. */
export const LIVE_ROWS = 24;

/** One farm step: the action, what it costs, how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** One row of the value-model ablation: a candidate term and its held-out miss. */
export interface AblationRow {
  term: string;
  loo_miss: number;
  kfold_miss: number;
  wf_miss: number;
  verdict: 'kept' | 'not kept' | 'baseline' | 'control';
}

/** One row of the odds-model ablation: a candidate term, its Brier score and its AUC. */
export interface OddsAblationRow {
  term: string;
  brier: number;
  kfold_brier: number;
  wf_brier: number;
  /** Ten-fold and walk-forward AUC: how often a traded peer outranks a pre-token one. */
  kfold_auc: number;
  wf_auc: number;
  verdict: 'kept' | 'not kept' | 'baseline';
}

/** One category's P25-P75 band factors, from its own comparables. */
export interface CategoryBand {
  category: string;
  n: number;
  p25: number;
  p75: number;
}

/** The fitted value model, with its evidence. */
export interface ValueEvidence {
  comps: number;
  intercept: number;
  slope_log_tvl: number;
  coef_growth: number;
  /** The kept terms, in order, with their fitted coefficients. */
  terms: string[];
  coefficients: number[];
  /** Bootstrap standard errors of the coefficients, 200 seeded refits. */
  coefficient_se: number[];
  residual_sd_log10: number;
  /** Multiplicative band factors from the leave-one-out residuals. */
  band_p25: number;
  band_p75: number;
  band_p10: number;
  band_p90: number;
  /** Ten-fold median miss of the fitted model. */
  kfold_miss: number;
  /** Per-category P25-P75 band factors, shrunk toward the global band. */
  band_by_category: CategoryBand[];
  /** Share of comparables whose real cap lands inside their own category band. */
  honesty_cat_band: number;
  /** Share of comparables whose real cap lands inside the printed band. */
  honesty_p25_p75: number;
  honesty_p10_p90: number;
  /** The same shares walk-forward: bands priced on the older half, counted on the newer. */
  honesty_wf_p25_p75: number;
  honesty_wf_p10_p90: number;
  /** Share of comparables priced within 2x / 3x of their real cap, leave-one-out. */
  within_2x: number;
  within_3x: number;
  /** The flat median multiple's within-3x share, leave-one-out. */
  flat_within_3x: number;
  /** Blind test: leave-one-out predicted log10 cap against the real log10 cap, one pair per comparable. */
  blind_points: [number, number][];
  ablation: AblationRow[];
}

/** The fitted odds model, with its evidence. */
export interface OddsEvidence {
  peers: number;
  with_token: number;
  base_rate: number;
  base_brier: number;
  brier: number;
  kfold_brier: number;
  wf_brier: number;
  wf_base_brier: number;
  /** AUC ten-fold and walk-forward: ranking quality, beside the Brier calibration. */
  kfold_auc: number;
  wf_auc: number;
  /** Walk-forward calibration: what the newer half actually did, against the mean odds it was given. */
  calibration_test_n: number;
  calibration_test_rate: number;
  calibration_mean_pred: number;
  /** Nested check: the rule picks its terms on the older half, scored on the newer half. */
  nested_rule_brier: number;
  nested_all_brier: number;
  nested_base_brier: number;
  /** Standardized logistic weights, in feature order. */
  weights: number[];
  /** Bootstrap standard errors of the weights, 200 seeded refits. */
  weight_se: number[];
  /** Token rate by no-token age: peers under a year old against peers three years or more. */
  age_young_rate: number;
  age_young_n: number;
  age_old_rate: number;
  age_old_n: number;
  ablation: OddsAblationRow[];
}

/** One group of the 758-protocol ledger. */
export interface LedgerGroup {
  key: string;
  label: string;
  count: number;
  detail: string;
}

/** The per-row model breakdown, so the implied value can be checked by hand. */
export interface ModelBreakdown {
  log_tvl: number;
  growth_pct: number;
  fitted_log_mcap: number;
  if_launches_usd: number;
  band_low_usd: number;
  band_high_usd: number;
  /** The per-category band factors this row's band was priced with. */
  band_p25_factor: number;
  band_p75_factor: number;
  odds: number;
  odds_log_tvl: number;
  odds_log_age: number;
  odds_cat_rate: number;
  odds_growth: number;
  deposit_usd: number;
  farmers: number;
  drop_pool_usd: number;
  expected_drop_usd: number;
  fees_usd: number;
  /** The gas bill, split: setup, one action a week, and the claim. */
  gas_setup_usd: number;
  gas_weekly_usd: number;
  gas_claim_usd: number;
  opportunity_usd: number;
  /** Net at the low end of the band, and what that pays an hour. */
  net_low_usd: number;
  net_low_hour_usd: number;
  hours: number;
  age_days: number | null;
  hold_days: number;
}

/** One traded comparable a row's launch value is priced against. */
export interface Anchor {
  slug: string;
  name: string;
  tvl_usd: number;
  mcap_usd: number;
  mcap_tvl: number;
  same_category: boolean;
}

/** One deposit tier's farm economics. */
export interface FarmTier {
  deposit_usd: number;
  net_usd: number;
  net_hour_usd: number;
  verdict: 'FARM' | 'MARGINAL' | 'SKIP';
}

/** One row of board.json. */
export interface BoardRow {
  rank: number;
  rank_low: number;
  rank_high: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  age_days: number | null;
  token_status: 'pre-token';
  on_watchlist: boolean;
  implied_value_usd: number;
  if_launches_usd: number;
  band_low_usd: number;
  band_high_usd: number;
  odds: number;
  verdict: 'FARM' | 'MARGINAL' | 'SKIP';
  net_usd: number;
  net_hour_usd: number;
  breakeven_usd: number;
  /** The largest deposit that still pays, at the point estimate; null when no deposit pays. */
  max_viable_deposit_usd: number | null;
  tiers: FarmTier[];
  anchors: Anchor[];
  model: ModelBreakdown;
  farm_steps: string[];
}

/** A live-token protocol for the dashboard's Live view. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
  mcap_tvl: number | null;
}

/** A protocol the board does not rank, with the group it landed in and why. */
export interface SetAsideRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  group: string;
  detail: string;
}

/** Everything the dashboard needs. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  above_floor_off_list: number;
  total_implied_usd: number;
  total_if_launches_usd: number;
  farm_count: number;
  marginal_count: number;
  skip_count: number;
  value: ValueEvidence;
  odds: OddsEvidence;
  ledger: LedgerGroup[];
  /** FNV-1a checksum of the board, recomputed by the dashboard. */
  checksum: string;
  rows: BoardRow[];
  live: LiveRow[];
  /** Every protocol the board does not rank, with its ledger group. */
  setaside: SetAsideRow[];
}

/** Why a snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;
const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;
const round2 = (n: number): number => Math.round(n * 100) / 100;

/** A finite number, else `fallback`. */
function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** Whole days from `listedAt` to `asOf`, clamped at zero; null when either is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** The median of a list; NaN when empty. */
function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length === 0) return NaN;
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** The q-th quantile of a list by linear interpolation; NaN when empty. */
function quantile(values: number[], q: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  if (sorted.length === 0) return NaN;
  const pos = q * (sorted.length - 1);
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return sorted[lo]!;
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (pos - lo);
}

/** How far off a prediction is: the larger of the two over the smaller. */
function missRatio(predicted: number, actual: number): number {
  return Math.max(predicted, actual) / Math.min(predicted, actual);
}

/**
 * A Huber robust fit by iteratively reweighted least squares, tested
 * against the plain least-squares fit on the same held-out folds. It
 * down-weights comparables whose caps sit far from the line; whether that
 * helps is an out-of-sample question, answered in the ablation table.
 */
function huberFit(X: number[][], y: number[], delta = 1.345, iterations = 50): number[] | null {
  let beta = ols(X, y);
  if (beta === null) return null;
  for (let it = 0; it < iterations; it++) {
    const resid = X.map((r, i) => y[i]! - r.reduce((s, x, j) => s + x * beta![j]!, 0));
    const med = median(resid);
    const scale = 1.4826 * median(resid.map((r) => Math.abs(r - med))) || 1;
    const w = resid.map((r) => {
      const u = Math.abs(r) / (delta * scale);
      return u <= 1 ? 1 : 1 / u;
    });
    const next = ols(X.map((r, i) => r.map((v) => v * Math.sqrt(w[i]!))), y.map((v, i) => v * Math.sqrt(w[i]!)));
    if (next === null) return beta;
    const done = next.every((v, j) => Math.abs(v - beta![j]!) < 1e-9);
    beta = next;
    if (done) break;
  }
  return beta;
}

/**
 * Ordinary least squares by the normal equations with Gaussian elimination.
 * Returns null when the design is singular.
 */
function ols(X: number[][], y: number[]): number[] | null {
  const n = X.length;
  const k = X[0]!.length;
  const XtX: number[][] = Array.from({ length: k }, () => Array(k).fill(0));
  const Xty: number[] = Array(k).fill(0);
  for (let i = 0; i < n; i++) {
    for (let a = 0; a < k; a++) {
      Xty[a]! += X[i]![a]! * y[i]!;
      for (let b = 0; b < k; b++) XtX[a]![b]! += X[i]![a]! * X[i]![b]!;
    }
  }
  const A = XtX.map((r, i) => [...r, Xty[i]!]);
  for (let c = 0; c < k; c++) {
    let piv = c;
    for (let r = c + 1; r < k; r++) if (Math.abs(A[r]![c]!) > Math.abs(A[piv]![c]!)) piv = r;
    [A[c], A[piv]] = [A[piv]!, A[c]!];
    if (Math.abs(A[c]![c]!) < 1e-12) return null;
    for (let r = c + 1; r < k; r++) {
      const f = A[r]![c]! / A[c]![c]!;
      for (let j = c; j <= k; j++) A[r]![j]! -= f * A[c]![j]!;
    }
  }
  const beta: number[] = Array(k).fill(0);
  for (let r = k - 1; r >= 0; r--) {
    let s = A[r]![k]!;
    for (let j = r + 1; j < k; j++) s -= A[r]![j]! * beta[j]!;
    beta[r] = s / A[r]![r]!;
  }
  return beta;
}

/** A fitted logistic model: weights on standardized features, with the scalers. */
interface LogisticModel {
  weights: number[];
  means: number[];
  sds: number[];
}

/**
 * Logistic regression by batch gradient descent, deterministic: fixed
 * iterations, fixed step, a small L2 penalty on the slopes. Features are
 * standardized (except the intercept) so one step size fits all terms.
 */
function fitLogistic(X: number[][], y: number[], iterations = 800, step = 0.5): LogisticModel {
  const k = X[0]!.length;
  const means: number[] = Array(k).fill(0);
  const sds: number[] = Array(k).fill(1);
  for (let j = 1; j < k; j++) {
    means[j] = X.reduce((s, r) => s + r[j]!, 0) / X.length;
    sds[j] = Math.sqrt(X.reduce((s, r) => s + (r[j]! - means[j]!) ** 2, 0) / X.length) || 1;
  }
  const Xs = X.map((r) => r.map((v, j) => (j === 0 ? v : (v - means[j]!) / sds[j]!)));
  const w: number[] = Array(k).fill(0);
  for (let it = 0; it < iterations; it++) {
    const g: number[] = Array(k).fill(0);
    for (let i = 0; i < Xs.length; i++) {
      const z = Xs[i]!.reduce((s, x, j) => s + x * w[j]!, 0);
      const p = 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, z))));
      for (let j = 0; j < k; j++) g[j]! += (p - y[i]!) * Xs[i]![j]!;
    }
    for (let j = 0; j < k; j++) w[j]! -= (step / Xs.length) * g[j]! + (j > 0 ? 0.001 * w[j]! : 0);
  }
  return { weights: w, means, sds };
}

/** A logistic model's probability for one feature row. */
function predictLogistic(m: LogisticModel, x: number[]): number {
  const xs = x.map((v, j) => (j === 0 ? v : (v - m.means[j]!) / m.sds[j]!));
  const z = xs.reduce((s, v, j) => s + v * m.weights[j]!, 0);
  return 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, z))));
}

/** The mean squared error of probabilities against 0/1 outcomes. */
function brierScore(predicted: number[], actual: number[]): number {
  return predicted.reduce((s, p, i) => s + (p - actual[i]!) ** 2, 0) / actual.length;
}

/**
 * The AUC of probabilities against 0/1 outcomes: how often a peer that
 * records a token scores above one that does not, ties counting half. It
 * reads the ranking alone, where the Brier score also reads calibration.
 */
function aucScore(predicted: number[], actual: number[]): number {
  const pos = predicted.filter((_, i) => actual[i] === 1);
  const neg = predicted.filter((_, i) => actual[i] === 0);
  if (pos.length === 0 || neg.length === 0) return 0.5;
  let wins = 0;
  for (const p of pos) {
    for (const n of neg) wins += p > n ? 1 : p === n ? 0.5 : 0;
  }
  return wins / (pos.length * neg.length);
}

/**
 * A seeded generator for the bootstrap: mulberry32 at a fixed seed, so the
 * 200 refits draw the same resamples on every run and the printed standard
 * errors are part of the deterministic output.
 */
function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The standard deviation of a column of bootstrap refits, one per coefficient. */
function bootstrapSe(fits: number[][]): number[] {
  if (fits.length === 0) return [];
  return fits[0]!.map((_, j) => {
    const col = fits.map((f) => f[j]!);
    const mean = col.reduce((s, v) => s + v, 0) / col.length;
    return Math.sqrt(col.reduce((s, v) => s + (v - mean) ** 2, 0) / col.length);
  });
}

/**
 * Two hundred bootstrap refits of the odds model: the peers resampled with
 * replacement at the fixed seed, the kept terms refitted each time, so the
 * weights carry an honest spread rather than a bare point estimate.
 */
function oddsBootstrapFits(peers: SnapshotProtocol[], y: number[], feat: FeatureFn): number[][] {
  const rand = seededRandom(20261114);
  const fits: number[][] = [];
  for (let b = 0; b < 200; b++) {
    const idx = peers.map(() => Math.floor(rand() * peers.length));
    const m = fitLogistic(idx.map((i) => feat(peers[i]!)), idx.map((i) => y[i]!));
    fits.push(m.weights);
  }
  return fits;
}

/** FNV-1a, 32-bit, as eight hex digits: the board's checksum. */
export function checksumOf(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
/** Whole words that mark a wrapped or staked product. */
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;
/** Categories that are not a protocol waiting on a launch of its own. */
const EXCLUDED_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);
/** Exchange names a product name may not begin with. */
const EXCHANGES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** Whether a protocol is one the board may rank: pre-token, not an exchange, not a versioned pool, not a wrapped, staked or bridged product. */
export function isRankable(p: SnapshotProtocol): boolean {
  if (!isPreToken(p)) return false;
  if (p.category !== null && EXCLUDED_CATEGORIES.has(p.category)) return false;
  if (VERSIONED.test(p.name)) return false;
  if (WRAPPED_WORD.test(p.name)) return false;
  if (EXCHANGES.some((e) => p.name.startsWith(e))) return false;
  return true;
}

/** The first exclusion rule a protocol breaks, for the ledger; null when none. */
function exclusionReason(p: SnapshotProtocol): string | null {
  if (p.category === 'Bridge' || p.category === 'Canonical Bridge') return 'bridge';
  if (p.category === 'Liquid Staking' || p.category === 'Liquid Restaking' || p.category === 'Restaked BTC') return 'liquid-staking';
  if (p.category === 'CEX' || EXCHANGES.some((e) => p.name.startsWith(e))) return 'exchange';
  if (VERSIONED.test(p.name) || WRAPPED_WORD.test(p.name)) return 'versioned-wrapped';
  return null;
}

/** A live-token protocol's market-cap-to-TVL ratio, or null when it cannot price anything. */
function marketMultiple(p: SnapshotProtocol): number | null {
  if (p.mcap_usd === null || p.tvl_usd <= 0) return null;
  const m = p.mcap_usd / p.tvl_usd;
  if (!Number.isFinite(m) || m <= 0 || m >= 50) return null;
  return m;
}

/** The clean comparables: traded, not excluded, with a usable multiple. */
export function cleanComps(snapshot: Snapshot): SnapshotProtocol[] {
  return snapshot.protocols.filter((p) => !isPreToken(p) && exclusionReason(p) === null && marketMultiple(p) !== null);
}

/** Growth clamped to the model's range, as a fraction. */
function growthFrac(p: SnapshotProtocol, model: ModelConstants): number {
  return Math.min(model.growth_cap, Math.max(model.growth_floor, finite(p.change_7d, 0))) / 100;
}

/** The fitted value model's features: intercept, log TVL, growth. */
type FeatureFn = (p: SnapshotProtocol) => number[];
const VALUE_FEATURES: Record<string, FeatureFn> = {
  size: (p) => [1, Math.log10(p.tvl_usd)],
  growth: (p) => [1, Math.log10(p.tvl_usd), growthFrac(p, MODEL)],
};

/** Leave-one-out median miss for one feature set. */
function looMiss(comps: SnapshotProtocol[], feat: FeatureFn): number {
  const misses: number[] = [];
  for (let i = 0; i < comps.length; i++) {
    const rest = comps.filter((_, j) => j !== i);
    const beta = ols(rest.map(feat), rest.map((p) => Math.log10(p.mcap_usd!)));
    if (beta === null) return NaN;
    const pred = feat(comps[i]!).reduce((s, x, k) => s + x * beta[k]!, 0);
    misses.push(missRatio(10 ** pred, comps[i]!.mcap_usd!));
  }
  return median(misses);
}

/** Walk-forward median miss: earlier listings fit, later listings are priced. */
function wfMiss(comps: SnapshotProtocol[], feat: FeatureFn): number {
  const dated = comps.filter((p) => p.listed_at !== null).sort((a, b) => (a.listed_at! < b.listed_at! ? -1 : 1));
  const half = Math.floor(dated.length / 2);
  const train = dated.slice(0, half);
  const test = dated.slice(half);
  const beta = ols(train.map(feat), train.map((p) => Math.log10(p.mcap_usd!)));
  if (beta === null) return NaN;
  return median(test.map((p) => missRatio(10 ** feat(p).reduce((s, x, k) => s + x * beta[k]!, 0), p.mcap_usd!)));
}

/** Leave-one-out miss ratios for the flat median multiple, one per comparable. */
function looMissesFlat(comps: SnapshotProtocol[]): number[] {
  const misses: number[] = [];
  for (let i = 0; i < comps.length; i++) {
    const rest = comps.filter((_, j) => j !== i);
    misses.push(missRatio(comps[i]!.tvl_usd * median(rest.map((p) => marketMultiple(p)!)), comps[i]!.mcap_usd!));
  }
  return misses;
}

/** Leave-one-out median miss for the flat median multiple. */
function looMissFlat(comps: SnapshotProtocol[]): number {
  return median(looMissesFlat(comps));
}

/** Walk-forward median miss for the flat median multiple. */
function wfMissFlat(comps: SnapshotProtocol[]): number {
  const dated = comps.filter((p) => p.listed_at !== null).sort((a, b) => (a.listed_at! < b.listed_at! ? -1 : 1));
  const half = Math.floor(dated.length / 2);
  const train = dated.slice(0, half);
  const test = dated.slice(half);
  const flat = median(train.map((p) => marketMultiple(p)!));
  return median(test.map((p) => missRatio(p.tvl_usd * flat, p.mcap_usd!)));
}

/** The same three held-out misses under a different fitter, for the Huber test. */
function looMissFit(comps: SnapshotProtocol[], feat: FeatureFn, fit: (X: number[][], y: number[]) => number[] | null): number {
  const misses: number[] = [];
  for (let i = 0; i < comps.length; i++) {
    const rest = comps.filter((_, j) => j !== i);
    const beta = fit(rest.map(feat), rest.map((p) => Math.log10(p.mcap_usd!)));
    if (beta === null) return NaN;
    misses.push(missRatio(10 ** feat(comps[i]!).reduce((s, x, j) => s + x * beta[j]!, 0), comps[i]!.mcap_usd!));
  }
  return median(misses);
}

function kfoldMissFit(comps: SnapshotProtocol[], feat: FeatureFn, fit: (X: number[][], y: number[]) => number[] | null, k = 10): number {
  const sorted = [...comps].sort((a, b) => (a.slug < b.slug ? -1 : 1));
  const misses: number[] = [];
  for (let f = 0; f < k; f++) {
    const test = sorted.filter((_, i) => i % k === f);
    const train = sorted.filter((_, i) => i % k !== f);
    const beta = fit(train.map(feat), train.map((p) => Math.log10(p.mcap_usd!)));
    if (beta === null) return NaN;
    for (const p of test) misses.push(missRatio(10 ** feat(p).reduce((s, x, j) => s + x * beta[j]!, 0), p.mcap_usd!));
  }
  return median(misses);
}

function wfMissFit(comps: SnapshotProtocol[], feat: FeatureFn, fit: (X: number[][], y: number[]) => number[] | null): number {
  const dated = comps.filter((p) => p.listed_at !== null).sort((a, b) => (a.listed_at! < b.listed_at! ? -1 : 1));
  const half = Math.floor(dated.length / 2);
  const train = dated.slice(0, half);
  const test = dated.slice(half);
  const beta = fit(train.map(feat), train.map((p) => Math.log10(p.mcap_usd!)));
  if (beta === null) return NaN;
  return median(test.map((p) => missRatio(10 ** feat(p).reduce((s, x, j) => s + x * beta[j]!, 0), p.mcap_usd!)));
}

/**
 * Ten-fold median miss for one feature set. Folds are deterministic: the
 * comparables are sorted by slug and dealt round-robin, so the same fold
 * holds the same protocols on every run. Each fold is priced by a model
 * fitted on the other nine.
 */
function kfoldMiss(comps: SnapshotProtocol[], feat: FeatureFn, k = 10): number {
  const sorted = [...comps].sort((a, b) => (a.slug < b.slug ? -1 : 1));
  const misses: number[] = [];
  for (let f = 0; f < k; f++) {
    const test = sorted.filter((_, i) => i % k === f);
    const train = sorted.filter((_, i) => i % k !== f);
    const beta = ols(train.map(feat), train.map((p) => Math.log10(p.mcap_usd!)));
    if (beta === null) return NaN;
    for (const p of test) misses.push(missRatio(10 ** feat(p).reduce((s, x, j) => s + x * beta[j]!, 0), p.mcap_usd!));
  }
  return median(misses);
}

/** Ten-fold median miss for the flat median multiple. */
function kfoldMissFlat(comps: SnapshotProtocol[], k = 10): number {
  const sorted = [...comps].sort((a, b) => (a.slug < b.slug ? -1 : 1));
  const misses: number[] = [];
  for (let f = 0; f < k; f++) {
    const test = sorted.filter((_, i) => i % k === f);
    const train = sorted.filter((_, i) => i % k !== f);
    const flat = median(train.map((p) => marketMultiple(p)!));
    for (const p of test) misses.push(missRatio(p.tvl_usd * flat, p.mcap_usd!));
  }
  return median(misses);
}

/** Ten-fold median miss with a shrunk category effect on the residuals. */
function kfoldMissCategory(comps: SnapshotProtocol[], shrinkK: number, k = 10): number {
  const sorted = [...comps].sort((a, b) => (a.slug < b.slug ? -1 : 1));
  const misses: number[] = [];
  for (let f = 0; f < k; f++) {
    const test = sorted.filter((_, i) => i % k === f);
    const train = sorted.filter((_, i) => i % k !== f);
    const beta = ols(train.map(VALUE_FEATURES.size), train.map((p) => Math.log10(p.mcap_usd!)));
    if (beta === null) return NaN;
    const byCat = new Map<string, number[]>();
    train.forEach((p) => {
      const r = Math.log10(p.mcap_usd!) - (beta[0]! + beta[1]! * Math.log10(p.tvl_usd));
      const c = p.category ?? 'Uncategorized';
      const list = byCat.get(c) ?? [];
      list.push(r);
      byCat.set(c, list);
    });
    for (const p of test) {
      const c = p.category ?? 'Uncategorized';
      const list = byCat.get(c) ?? [];
      const effect = list.length === 0 ? 0 : (list.reduce((s, v) => s + v, 0) / list.length) * (list.length / (list.length + shrinkK));
      misses.push(missRatio(10 ** (beta[0]! + beta[1]! * Math.log10(p.tvl_usd) + effect), p.mcap_usd!));
    }
  }
  return median(misses);
}

/** Leave-one-out median miss with a shrunk category effect on the residuals. */
function looMissCategory(comps: SnapshotProtocol[], shrinkK: number): number {
  const misses: number[] = [];
  for (let i = 0; i < comps.length; i++) {
    const rest = comps.filter((_, j) => j !== i);
    const beta = ols(rest.map(VALUE_FEATURES.size), rest.map((p) => Math.log10(p.mcap_usd!)));
    if (beta === null) return NaN;
    const byCat = new Map<string, number[]>();
    rest.forEach((p) => {
      const r = Math.log10(p.mcap_usd!) - (beta[0]! + beta[1]! * Math.log10(p.tvl_usd));
      const c = p.category ?? 'Uncategorized';
      const list = byCat.get(c) ?? [];
      list.push(r);
      byCat.set(c, list);
    });
    const c = comps[i]!.category ?? 'Uncategorized';
    const list = byCat.get(c) ?? [];
    const effect = list.length === 0 ? 0 : (list.reduce((s, v) => s + v, 0) / list.length) * (list.length / (list.length + shrinkK));
    misses.push(missRatio(10 ** (beta[0]! + beta[1]! * Math.log10(comps[i]!.tvl_usd) + effect), comps[i]!.mcap_usd!));
  }
  return median(misses);
}

/** Walk-forward median miss with a shrunk category effect on the residuals. */
function wfMissCategory(comps: SnapshotProtocol[], shrinkK: number): number {
  const dated = comps.filter((p) => p.listed_at !== null).sort((a, b) => (a.listed_at! < b.listed_at! ? -1 : 1));
  const half = Math.floor(dated.length / 2);
  const train = dated.slice(0, half);
  const test = dated.slice(half);
  const beta = ols(train.map(VALUE_FEATURES.size), train.map((p) => Math.log10(p.mcap_usd!)));
  if (beta === null) return NaN;
  const byCat = new Map<string, number[]>();
  train.forEach((p) => {
    const r = Math.log10(p.mcap_usd!) - (beta[0]! + beta[1]! * Math.log10(p.tvl_usd));
    const c = p.category ?? 'Uncategorized';
    const list = byCat.get(c) ?? [];
    list.push(r);
    byCat.set(c, list);
  });
  return median(
    test.map((p) => {
      const c = p.category ?? 'Uncategorized';
      const list = byCat.get(c) ?? [];
      const effect = list.length === 0 ? 0 : (list.reduce((s, v) => s + v, 0) / list.length) * (list.length / (list.length + shrinkK));
      return missRatio(10 ** (beta[0]! + beta[1]! * Math.log10(p.tvl_usd) + effect), p.mcap_usd!);
    }),
  );
}
/** The fitted value model and every test it survived — and the ones it did not. */
export function fitValueModel(snapshot: Snapshot): {
  evidence: ValueEvidence;
  predict: (p: SnapshotProtocol) => number;
  /** Refit the kept terms on a resampled comparable set, for the rank bootstrap. */
  refitPredict: (pool: SnapshotProtocol[]) => (p: SnapshotProtocol) => number;
  looResiduals: number[];
  /** Per-category P25-P75 factors, shrunk toward the global band. */
  categoryBands: Map<string, { p25: number; p75: number; n: number }>;
} {
  const comps = cleanComps(snapshot);
  const medianAge = median(comps.map((p) => ageDays(snapshot.as_of, p.listed_at)).filter((a): a is number => a !== null));
  const logAge = (p: SnapshotProtocol): number => Math.log10((ageDays(snapshot.as_of, p.listed_at) ?? medianAge) + 1);
  const logChains = (p: SnapshotProtocol): number => Math.log10(Math.max(p.chains.length, 1));
  const bySlug = [...comps].sort((a, b) => (a.slug < b.slug ? -1 : 1));
  const shuffledGrowth = new Map(bySlug.map((p, i) => [p.slug, growthFrac(bySlug[(i + 1) % bySlug.length]!, MODEL)]));

  // The ablation: each candidate term, held-out three ways. A term enters the
  // model only when it lowers the combined leave-one-out and walk-forward
  // miss by at least 1% without raising either test by more than 2%, judged
  // against the model so far; the ten-fold miss is reported for every term
  // as a third check, not a selection input, so the rule stays the one the
  // board has always used. The selection below runs that rule; the table
  // reports the same numbers. The 1% floor matters: with 91 comparables, a
  // smaller move is noise, and the shuffled control term is the proof — it
  // improves one test by chance and must still fail the rule.
  const flatLoo = looMissFlat(comps);
  const flatKf = kfoldMissFlat(comps);
  const flatWf = wfMissFlat(comps);
  const sizeLoo = looMiss(comps, VALUE_FEATURES.size);
  const sizeKf = kfoldMiss(comps, VALUE_FEATURES.size);
  const sizeWf = wfMiss(comps, VALUE_FEATURES.size);
  const keeps = (loo: number, wf: number, baseLoo: number, baseWf: number): boolean =>
    loo + wf < (baseLoo + baseWf) * 0.99 && loo <= baseLoo * 1.02 && wf <= baseWf * 1.02;

  const growthFeat: FeatureFn = (p) => [1, Math.log10(p.tvl_usd), growthFrac(p, MODEL)];
  const growthLoo = looMiss(comps, growthFeat);
  const growthKf = kfoldMiss(comps, growthFeat);
  const growthWf = wfMiss(comps, growthFeat);
  const growthKept = keeps(growthLoo, growthWf, sizeLoo, sizeWf);

  const baseFeat = growthKept ? growthFeat : VALUE_FEATURES.size;
  const baseLoo = growthKept ? growthLoo : sizeLoo;
  const baseWf = growthKept ? growthWf : sizeWf;
  const ageFeat: FeatureFn = (p) => [...baseFeat(p), logAge(p)];
  const ageLoo = looMiss(comps, ageFeat);
  const ageKf = kfoldMiss(comps, ageFeat);
  const ageWf = wfMiss(comps, ageFeat);
  const ageKept = keeps(ageLoo, ageWf, baseLoo, baseWf);

  const feat2 = ageKept ? ageFeat : baseFeat;
  const loo2 = ageKept ? ageLoo : baseLoo;
  const wf2 = ageKept ? ageWf : baseWf;
  const chainsFeat: FeatureFn = (p) => [...feat2(p), logChains(p)];
  const chainsLoo = looMiss(comps, chainsFeat);
  const chainsKf = kfoldMiss(comps, chainsFeat);
  const chainsWf = wfMiss(comps, chainsFeat);
  const chainsKept = keeps(chainsLoo, chainsWf, loo2, wf2);

  const feat = chainsKept ? chainsFeat : feat2;
  const allFeat: FeatureFn = (p) => [1, Math.log10(p.tvl_usd), growthFrac(p, MODEL), logAge(p), logChains(p)];
  const allLoo = looMiss(comps, allFeat);
  const allKf = kfoldMiss(comps, allFeat);
  const allWf = wfMiss(comps, allFeat);
  const catLoo = looMissCategory(comps, 3);
  const catKf = kfoldMissCategory(comps, 3);
  const catWf = wfMissCategory(comps, 3);
  const catKept = keeps(catLoo, catWf, sizeLoo, sizeWf);
  const controlFeat: FeatureFn = (p) => [...feat(p), shuffledGrowth.get(p.slug)!];
  const controlLoo = looMiss(comps, controlFeat);
  const controlKf = kfoldMiss(comps, controlFeat);
  const controlWf = wfMiss(comps, controlFeat);
  // The Huber robust fit on the same features and folds: down-weighting the
  // far-off comparables sounds right and is tested, not assumed.
  const huberLoo = looMissFit(comps, feat, huberFit);
  const huberKf = kfoldMissFit(comps, feat, huberFit);
  const huberWf = wfMissFit(comps, feat, huberFit);

  const beta = ols(comps.map(feat), comps.map((p) => Math.log10(p.mcap_usd!)));
  if (beta === null) throw new SnapshotError('the value model has no fit: the comparables are singular');
  const predict = (p: SnapshotProtocol): number => feat(p).reduce((s, x, k) => s + x * beta[k]!, 0);

  // Leave-one-out residuals under the fitted model, for the band and its honesty.
  const looResiduals: number[] = [];
  const blindPoints: [number, number][] = [];
  const looByCat = new Map<string, number[]>();
  for (let i = 0; i < comps.length; i++) {
    const rest = comps.filter((_, j) => j !== i);
    const b = ols(rest.map(feat), rest.map((p) => Math.log10(p.mcap_usd!)));
    if (b === null) continue;
    const predLog = feat(comps[i]!).reduce((s, x, k) => s + x * b[k]!, 0);
    const r = Math.log10(comps[i]!.mcap_usd!) - predLog;
    blindPoints.push([round4(predLog), round4(Math.log10(comps[i]!.mcap_usd!))]);
    looResiduals.push(r);
    const c = comps[i]!.category ?? 'Uncategorized';
    const list = looByCat.get(c) ?? [];
    list.push(r);
    looByCat.set(c, list);
  }
  const bandP25 = 10 ** quantile(looResiduals, 0.25);
  const bandP75 = 10 ** quantile(looResiduals, 0.75);
  const bandP10 = 10 ** quantile(looResiduals, 0.1);
  const bandP90 = 10 ** quantile(looResiduals, 0.9);
  const inside = (lo: number, hi: number): number => looResiduals.filter((r) => r >= Math.log10(lo) && r <= Math.log10(hi)).length / looResiduals.length;

  // Within-2x / within-3x shares: the same leave-one-out residuals as miss
  // ratios, so the reader can see how often the model lands close, not just
  // how far it lands on average. The flat multiple's within-3x share is the
  // baseline the fitted model has to beat.
  const looMisses = looResiduals.map((r) => 10 ** Math.abs(r));
  const within = (k: number): number => looMisses.filter((m) => m <= k).length / looMisses.length;
  const flatWithin3 = looMissesFlat(comps).filter((m) => m <= 3).length / comps.length;

  // Per-category bands: each category's own P25-P75 from its comparables'
  // residuals, shrunk toward the global band in log space. A category with
  // few comparables mostly keeps the global band; a well-stocked one mostly
  // keeps its own. Categories with no comparables fall back to the global
  // band at row time.
  const g25 = Math.log10(bandP25);
  const g75 = Math.log10(bandP75);
  const categoryBands = new Map<string, { p25: number; p75: number; n: number }>();
  const bandByCategory: CategoryBand[] = [];
  for (const [c, list] of [...looByCat.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    const w = list.length / (list.length + 3);
    const p25 = 10 ** (w * quantile(list, 0.25) + (1 - w) * g25);
    const p75 = 10 ** (w * quantile(list, 0.75) + (1 - w) * g75);
    categoryBands.set(c, { p25, p75, n: list.length });
    bandByCategory.push({ category: c, n: list.length, p25: round4(p25), p75: round4(p75) });
  }
  const catBandOf = (p: SnapshotProtocol): { p25: number; p75: number } =>
    categoryBands.get(p.category ?? 'Uncategorized') ?? { p25: bandP25, p75: bandP75 };
  // Honesty of the category bands, on the same leave-one-out residuals.
  let insideCatCount = 0;
  for (const [c, list] of looByCat.entries()) {
    const b = categoryBands.get(c)!;
    insideCatCount += list.filter((r) => r >= Math.log10(b.p25) && r <= Math.log10(b.p75)).length;
  }
  const honestyCatBand = insideCatCount / looResiduals.length;

  const residuals = comps.map((p) => Math.log10(p.mcap_usd!) - predict(p));
  const residualSd = Math.sqrt(residuals.reduce((s, r) => s + r * r, 0) / residuals.length);

  // Bootstrap standard errors for the coefficients: the comparables
  // resampled with replacement 200 times at the fixed seed, refitted each
  // time, so every printed coefficient carries its spread.
  const bootRand = seededRandom(20261114);
  const bootFits: number[][] = [];
  for (let b = 0; b < 200; b++) {
    const sample = comps.map(() => comps[Math.floor(bootRand() * comps.length)]!);
    const bb = ols(sample.map(feat), sample.map((p) => Math.log10(p.mcap_usd!)));
    if (bb !== null) bootFits.push(bb);
  }
  const coefficientSe = bootstrapSe(bootFits);

  // Walk-forward range honesty: fit the model and price its bands on the
  // older half of the comparables, then count how many of the newer half's
  // real caps land inside those bands. The stated shares are 50% and 80%;
  // this is what the bands did on listings they never saw.
  const datedComps = comps.filter((p) => p.listed_at !== null).sort((a, b) => (a.listed_at! < b.listed_at! ? -1 : 1));
  const wfHalf = Math.floor(datedComps.length / 2);
  const wfTrain = datedComps.slice(0, wfHalf);
  const wfTest = datedComps.slice(wfHalf);
  const wfBeta = ols(wfTrain.map(feat), wfTrain.map((p) => Math.log10(p.mcap_usd!)));
  let honestyWf2575 = 0;
  let honestyWf1090 = 0;
  if (wfBeta !== null && wfTest.length > 0) {
    const wfPredict = (p: SnapshotProtocol): number => feat(p).reduce((s, x, k) => s + x * wfBeta[k]!, 0);
    const trainResid = wfTrain.map((p) => Math.log10(p.mcap_usd!) - wfPredict(p));
    const wfBand = (q: number): number => quantile(trainResid, q);
    const testResid = wfTest.map((p) => Math.log10(p.mcap_usd!) - wfPredict(p));
    const share = (lo: number, hi: number): number => testResid.filter((r) => r >= lo && r <= hi).length / testResid.length;
    honestyWf2575 = share(wfBand(0.25), wfBand(0.75));
    honestyWf1090 = share(wfBand(0.1), wfBand(0.9));
  }

  const evidence: ValueEvidence = {
    comps: comps.length,
    intercept: round4(beta[0]!),
    slope_log_tvl: round4(beta[1]!),
    coef_growth: round4(growthKept ? beta[2]! : 0),
    terms: ['intercept', 'log10(TVL)', ...(growthKept ? ['growth'] : []), ...(ageKept ? ['log age'] : []), ...(chainsKept ? ['log chains'] : [])],
    coefficients: beta.map(round4),
    coefficient_se: coefficientSe.map(round4),
    residual_sd_log10: round4(residualSd),
    band_p25: round4(bandP25),
    band_p75: round4(bandP75),
    band_p10: round4(bandP10),
    band_p90: round4(bandP90),
    kfold_miss: round2(kfoldMiss(comps, feat)),
    band_by_category: bandByCategory,
    honesty_cat_band: round4(honestyCatBand),
    honesty_p25_p75: round4(inside(bandP25, bandP75)),
    honesty_p10_p90: round4(inside(bandP10, bandP90)),
    honesty_wf_p25_p75: round4(honestyWf2575),
    honesty_wf_p10_p90: round4(honestyWf1090),
    within_2x: round4(within(2)),
    within_3x: round4(within(3)),
    flat_within_3x: round4(flatWithin3),
    ablation: [
      { term: 'flat median multiple', loo_miss: round2(flatLoo), kfold_miss: round2(flatKf), wf_miss: round2(flatWf), verdict: 'baseline' },
      { term: '+ size curve, in TVL', loo_miss: round2(sizeLoo), kfold_miss: round2(sizeKf), wf_miss: round2(sizeWf), verdict: 'kept' },
      { term: '+ 7-day TVL growth', loo_miss: round2(growthLoo), kfold_miss: round2(growthKf), wf_miss: round2(growthWf), verdict: growthKept ? 'kept' : 'not kept' },
      { term: '+ age, years listed', loo_miss: round2(ageLoo), kfold_miss: round2(ageKf), wf_miss: round2(ageWf), verdict: ageKept ? 'kept' : 'not kept' },
      { term: '+ chain count', loo_miss: round2(chainsLoo), kfold_miss: round2(chainsKf), wf_miss: round2(chainsWf), verdict: chainsKept ? 'kept' : 'not kept' },
      { term: '+ age + chains together', loo_miss: round2(allLoo), kfold_miss: round2(allKf), wf_miss: round2(allWf), verdict: 'not kept' },
      { term: '+ category effect, shrunk', loo_miss: round2(catLoo), kfold_miss: round2(catKf), wf_miss: round2(catWf), verdict: catKept ? 'kept' : 'not kept' },
      { term: '+ control: shuffled growth (placebo)', loo_miss: round2(controlLoo), kfold_miss: round2(controlKf), wf_miss: round2(controlWf), verdict: 'control' },
      { term: 'Huber robust fit, same terms', loo_miss: round2(huberLoo), kfold_miss: round2(huberKf), wf_miss: round2(huberWf), verdict: keeps(huberLoo, huberWf, loo2, wf2) ? 'kept' : 'not kept' },
    ],
    blind_points: blindPoints,
  };
  const refitPredict = (pool: SnapshotProtocol[]): ((p: SnapshotProtocol) => number) => {
    const b = ols(pool.map(feat), pool.map((p) => Math.log10(p.mcap_usd!)));
    if (b === null) return predict;
    return (p: SnapshotProtocol): number => feat(p).reduce((s, x, k) => s + x * b[k]!, 0);
  };
  return { evidence, predict, refitPredict, looResiduals, categoryBands };
}

/** The fitted odds model and its evidence. */
export function fitOddsModel(
  snapshot: Snapshot,
  model: ModelConstants = MODEL,
): {
  evidence: OddsEvidence;
  predict: (p: SnapshotProtocol) => number;
  /** Refit the kept terms on a resampled peer set, for the rank bootstrap. */
  refitPredict: (pool: SnapshotProtocol[]) => (p: SnapshotProtocol) => number;
  features: (p: SnapshotProtocol) => { log_tvl: number; log_age: number; cat_rate: number; growth: number };
} {
  const peers = snapshot.protocols.filter((p) => exclusionReason(p) === null);
  const y = peers.map((p) => (isPreToken(p) ? 0 : 1));
  const baseRate = y.reduce((s, v) => s + v, 0) / y.length;
  const ages = peers.map((p) => ageDays(snapshot.as_of, p.listed_at)).filter((a): a is number => a !== null);
  const medianAge = median(ages);
  const logAge = (p: SnapshotProtocol): number => Math.log10((ageDays(snapshot.as_of, p.listed_at) ?? medianAge) + 1);

  // Each category's token rate, shrunk toward the base rate.
  const byCat = new Map<string, { n: number; t: number }>();
  for (const p of peers) {
    const c = p.category ?? 'Uncategorized';
    const s = byCat.get(c) ?? { n: 0, t: 0 };
    s.n++;
    if (!isPreToken(p)) s.t++;
    byCat.set(c, s);
  }
  const catRate = (p: SnapshotProtocol): number => {
    const s = byCat.get(p.category ?? 'Uncategorized');
    if (s === undefined) return baseRate;
    return (s.t + model.category_prior * baseRate) / (s.n + model.category_prior);
  };

  const terms: { name: string; fn: (p: SnapshotProtocol) => number }[] = [
    { name: 'size, in TVL', fn: (p) => Math.log10(p.tvl_usd) },
    { name: 'age, years listed', fn: logAge },
    { name: 'category token rate', fn: catRate },
    { name: '7-day TVL growth', fn: (p) => growthFrac(p, model) },
  ];
  const dated = peers.filter((p) => p.listed_at !== null).sort((a, b) => (a.listed_at! < b.listed_at! ? -1 : 1));
  const half = Math.floor(dated.length / 2);
  const train = dated.slice(0, half);
  const test = dated.slice(half);
  const trainBase = train.filter((p) => !isPreToken(p)).length / train.length;
  const testY = test.map((p) => (isPreToken(p) ? 0 : 1));

  /** Ten-fold scores: each fold is scored by a model fitted on the other nine. */
  const kfoldScores = (pool: SnapshotProtocol[], poolY: number[], feat: FeatureFn, k = 10): { brier: number; auc: number } => {
    const order = pool.map((p, i) => i).sort((a, b) => (pool[a]!.slug < pool[b]!.slug ? -1 : 1));
    const pred: number[] = Array(pool.length).fill(0);
    for (let f = 0; f < k; f++) {
      const testIdx = order.filter((_, j) => j % k === f);
      const trainIdx = order.filter((_, j) => j % k !== f);
      const m = fitLogistic(trainIdx.map((i) => feat(pool[i]!)), trainIdx.map((i) => poolY[i]!));
      for (const i of testIdx) pred[i] = predictLogistic(m, feat(pool[i]!));
    }
    return { brier: brierScore(pred, poolY), auc: aucScore(pred, poolY) };
  };

  const score = (feat: FeatureFn): { brier: number; kf: number; wf: number; kfAuc: number; wfAuc: number } => {
    const m = fitLogistic(peers.map(feat), y);
    const brier = brierScore(peers.map((p) => predictLogistic(m, feat(p))), y);
    const kf = kfoldScores(peers, y, feat);
    const m2 = fitLogistic(train.map(feat), train.map((p) => (isPreToken(p) ? 0 : 1)));
    const wfPred = test.map((p) => predictLogistic(m2, feat(p)));
    return { brier, kf: kf.brier, wf: brierScore(wfPred, testY), kfAuc: kf.auc, wfAuc: aucScore(wfPred, testY) };
  };
  const baseBrier = brierScore(peers.map(() => baseRate), y);
  const wfBaseBrier = brierScore(test.map(() => trainBase), testY);
  // A term is kept when it lowers the combined Brier score by at least 1%
  // without raising either test by more than 2%, judged against the model
  // so far. The ten-fold Brier is reported for every term as a third check,
  // not a selection input.
  const keeps = (b: number, w: number, baseB: number, baseW: number): boolean => b + w < (baseB + baseW) * 0.99 && b <= baseB * 1.02 && w <= baseW * 1.02;

  // Sequential selection: each term is tested against the model so far, and
  // the fitted model uses exactly the terms the rule kept.
  const keptTerms: { name: string; fn: (p: SnapshotProtocol) => number }[] = [];
  const ablation: OddsAblationRow[] = [
    { term: 'base rate, no terms', brier: round4(baseBrier), kfold_brier: round4(baseBrier), wf_brier: round4(wfBaseBrier), kfold_auc: 0.5, wf_auc: 0.5, verdict: 'baseline' },
  ];
  let curBrier = baseBrier;
  let curWf = wfBaseBrier;
  let curKfAuc = 0.5;
  let curWfAuc = 0.5;
  for (const t of terms) {
    const trial: FeatureFn = (p) => [1, ...keptTerms.map((k) => k.fn(p)), t.fn(p)];
    const s = score(trial);
    const kept = keeps(s.brier, s.wf, curBrier, curWf);
    ablation.push({ term: `+ ${t.name}`, brier: round4(s.brier), kfold_brier: round4(s.kf), wf_brier: round4(s.wf), kfold_auc: round4(s.kfAuc), wf_auc: round4(s.wfAuc), verdict: kept ? 'kept' : 'not kept' });
    if (kept) {
      keptTerms.push(t);
      curBrier = s.brier;
      curWf = s.wf;
      curKfAuc = s.kfAuc;
      curWfAuc = s.wfAuc;
    }
  }
  const feat: FeatureFn = (p) => [1, ...keptTerms.map((k) => k.fn(p))];
  const full = fitLogistic(peers.map(feat), y);
  const kfoldFinal = kfoldScores(peers, y, feat).brier;

  // Two more candidates, tested and reported like the rest. A shrunk
  // per-category logit offset on top of the kept terms — category partial
  // pooling — and a placebo: the growth term with its values shuffled
  // across peers, which must not help.
  const catOffsets = (pool: SnapshotProtocol[], m: LogisticModel, f: FeatureFn, k: number): Map<string, number> => {
    const byCat = new Map<string, { n: number; sum: number }>();
    for (const p of pool) {
      const c = p.category ?? 'Uncategorized';
      const s = byCat.get(c) ?? { n: 0, sum: 0 };
      s.n++;
      s.sum += (isPreToken(p) ? 0 : 1) - predictLogistic(m, f(p));
      byCat.set(c, s);
    }
    const offs = new Map<string, number>();
    for (const [c, s] of byCat) offs.set(c, (s.n / (s.n + k)) * Math.max(-1.5, Math.min(1.5, (s.sum / s.n) * 4)));
    return offs;
  };
  const applyOffset = (prob: number, p: SnapshotProtocol, offs: Map<string, number>): number => {
    const o = offs.get(p.category ?? 'Uncategorized') ?? 0;
    const q = Math.min(0.999, Math.max(0.001, prob));
    return 1 / (1 + Math.exp(-(Math.log(q / (1 - q)) + o)));
  };
  const offsetScores = (k: number): { brier: number; kf: number; wf: number; kfAuc: number; wfAuc: number } => {
    const offsFull = catOffsets(peers, full, feat, k);
    const brier = brierScore(peers.map((p) => applyOffset(predictLogistic(full, feat(p)), p, offsFull)), y);
    const order = peers.map((p, i) => i).sort((a, b) => (peers[a]!.slug < peers[b]!.slug ? -1 : 1));
    const pred: number[] = Array(peers.length).fill(0);
    for (let f = 0; f < 10; f++) {
      const testIdx = order.filter((_, j) => j % 10 === f);
      const trainIdx = order.filter((_, j) => j % 10 !== f);
      const tr = trainIdx.map((i) => peers[i]!);
      const m = fitLogistic(tr.map(feat), tr.map((p) => (isPreToken(p) ? 0 : 1)));
      const offs = catOffsets(tr, m, feat, k);
      for (const i of testIdx) pred[i] = applyOffset(predictLogistic(m, feat(peers[i]!)), peers[i]!, offs);
    }
    const m2 = fitLogistic(train.map(feat), train.map((p) => (isPreToken(p) ? 0 : 1)));
    const offsWf = catOffsets(train, m2, feat, k);
    const wfPred = test.map((p) => applyOffset(predictLogistic(m2, feat(p)), p, offsWf));
    return { brier, kf: brierScore(pred, y), wf: brierScore(wfPred, testY), kfAuc: aucScore(pred, y), wfAuc: aucScore(wfPred, testY) };
  };
  const offS = offsetScores(10);
  const offsetKept = keeps(offS.brier, offS.wf, curBrier, curWf);
  ablation.push({ term: '+ category offset, shrunk', brier: round4(offS.brier), kfold_brier: round4(offS.kf), wf_brier: round4(offS.wf), kfold_auc: round4(offS.kfAuc), wf_auc: round4(offS.wfAuc), verdict: offsetKept ? 'kept' : 'not kept' });
  const bySlugPeers = [...peers].sort((a, b) => (a.slug < b.slug ? -1 : 1));
  const shuffledGrowth = new Map(bySlugPeers.map((p, i) => [p.slug, growthFrac(bySlugPeers[(i + 1) % bySlugPeers.length]!, model)]));
  const placeboS = score((p) => [...feat(p), shuffledGrowth.get(p.slug)!]);
  ablation.push({ term: '+ control: shuffled growth (placebo)', brier: round4(placeboS.brier), kfold_brier: round4(placeboS.kf), wf_brier: round4(placeboS.wf), kfold_auc: round4(placeboS.kfAuc), wf_auc: round4(placeboS.wfAuc), verdict: 'control' });

  // Calibration on the newer half: what the later listings actually did,
  // against the mean odds a model fitted only on the older half gave them.
  const trainModel = fitLogistic(train.map(feat), train.map((p) => (isPreToken(p) ? 0 : 1)));
  const testPred = test.map((p) => predictLogistic(trainModel, feat(p)));
  const calibrationRate = testY.reduce((s, v) => s + v, 0) / testY.length;
  const calibrationMean = testPred.reduce((s, v) => s + v, 0) / testPred.length;

  // Nested check: the selection rule runs on the older half alone — its own
  // in-sample Brier and an inner walk-forward split — then the terms it
  // picks are fitted on the whole older half and scored on the newer half,
  // against fitting every term and against the base rate alone. If picking
  // terms on the older half still beats both on unseen listings, the
  // selection is not overfitting the full sample.
  const innerHalf = Math.floor(train.length / 2);
  const innerTrain = train.slice(0, innerHalf);
  const innerTest = train.slice(innerHalf);
  const innerTrainY = innerTrain.map((p) => (isPreToken(p) ? 0 : 1));
  const innerTestY = innerTest.map((p) => (isPreToken(p) ? 0 : 1));
  const trainY = train.map((p) => (isPreToken(p) ? 0 : 1));
  const innerBase = innerTrainY.reduce((s, v) => s + v, 0) / innerTrainY.length;
  const innerScore = (f: FeatureFn): { brier: number; wf: number } => {
    const m = fitLogistic(train.map(f), trainY);
    const brier = brierScore(train.map((p) => predictLogistic(m, f(p))), trainY);
    const m2 = fitLogistic(innerTrain.map(f), innerTrainY);
    const wf = brierScore(innerTest.map((p) => predictLogistic(m2, f(p))), innerTestY);
    return { brier, wf };
  };
  const innerBaseBrier = brierScore(train.map(() => trainBase), trainY);
  const innerBaseWf = brierScore(innerTest.map(() => innerBase), innerTestY);
  const nestedKept: { name: string; fn: (p: SnapshotProtocol) => number }[] = [];
  let nB = innerBaseBrier;
  let nW = innerBaseWf;
  for (const t of terms) {
    const trial: FeatureFn = (p) => [1, ...nestedKept.map((k) => k.fn(p)), t.fn(p)];
    const s = innerScore(trial);
    if (keeps(s.brier, s.wf, nB, nW)) {
      nestedKept.push(t);
      nB = s.brier;
      nW = s.wf;
    }
  }
  const nestedFeat: FeatureFn = (p) => [1, ...nestedKept.map((k) => k.fn(p))];
  const nestedModel = fitLogistic(train.map(nestedFeat), trainY);
  const nestedRuleBrier = brierScore(test.map((p) => predictLogistic(nestedModel, nestedFeat(p))), testY);
  const allFeat: FeatureFn = (p) => [1, ...terms.map((t) => t.fn(p))];
  const allModel = fitLogistic(train.map(allFeat), trainY);
  const nestedAllBrier = brierScore(test.map((p) => predictLogistic(allModel, allFeat(p))), testY);

  // The age gradient in plain terms: how often a peer records a token,
  // split by how long it has been listed. The odds model reads age as a
  // term; this is the same fact without the model around it.
  const ageCount = (lo: number, hi: number): number =>
    peers.filter((p) => { const a = ageDays(snapshot.as_of, p.listed_at); return a !== null && a >= lo && a < hi; }).length;
  const ageRate = (lo: number, hi: number): number => {
    const pool = peers.filter((p) => { const a = ageDays(snapshot.as_of, p.listed_at); return a !== null && a >= lo && a < hi; });
    return pool.length === 0 ? 0 : pool.filter((p) => !isPreToken(p)).length / pool.length;
  };

  const evidence: OddsEvidence = {
    peers: peers.length,
    with_token: y.reduce((s, v) => s + v, 0),
    base_rate: round4(baseRate),
    base_brier: round4(baseBrier),
    brier: round4(curBrier),
    kfold_brier: round4(kfoldFinal),
    wf_brier: round4(curWf),
    wf_base_brier: round4(wfBaseBrier),
    kfold_auc: round4(curKfAuc),
    wf_auc: round4(curWfAuc),
    calibration_test_n: test.length,
    calibration_test_rate: round4(calibrationRate),
    calibration_mean_pred: round4(calibrationMean),
    nested_rule_brier: round4(nestedRuleBrier),
    nested_all_brier: round4(nestedAllBrier),
    nested_base_brier: round4(wfBaseBrier),
    weights: full.weights.map(round4),
    weight_se: bootstrapSe(oddsBootstrapFits(peers, y, feat)).map(round4),
    age_young_rate: round4(ageRate(0, 365)),
    age_young_n: ageCount(0, 365),
    age_old_rate: round4(ageRate(1095, Number.MAX_SAFE_INTEGER)),
    age_old_n: ageCount(1095, Number.MAX_SAFE_INTEGER),
    ablation,
  };
  const fullOffsets = offsetKept ? catOffsets(peers, full, feat, 10) : null;
  const predict = (p: SnapshotProtocol): number => {
    const raw = predictLogistic(full, feat(p));
    const odds = fullOffsets !== null ? applyOffset(raw, p, fullOffsets) : raw;
    return Math.min(model.odds_cap, Math.max(model.odds_floor, odds));
  };
  /** Refit the kept terms on a resampled peer set, for the rank bootstrap. */
  const refitPredict = (pool: SnapshotProtocol[]): ((p: SnapshotProtocol) => number) => {
    const m = fitLogistic(pool.map(feat), pool.map((p) => (isPreToken(p) ? 0 : 1)));
    const offs = offsetKept ? catOffsets(pool, m, feat, 10) : null;
    return (p: SnapshotProtocol): number => {
      const raw = predictLogistic(m, feat(p));
      const odds = offs !== null ? applyOffset(raw, p, offs) : raw;
      return Math.min(model.odds_cap, Math.max(model.odds_floor, odds));
    };
  };
  /** The odds features the model read for one protocol, for the breakdown. */
  const features = (p: SnapshotProtocol): { log_tvl: number; log_age: number; cat_rate: number; growth: number } => ({
    log_tvl: Math.log10(p.tvl_usd),
    log_age: logAge(p),
    cat_rate: catRate(p),
    growth: growthFrac(p, model),
  });
  return { evidence, predict, refitPredict, features };
}

/** The snapshot's protocols by slug. */
function bySlug(protocols: SnapshotProtocol[]): Map<string, SnapshotProtocol> {
  return new Map(protocols.map((p) => [p.slug, p]));
}

/** How much capital one farm position needs, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 250;
  if (p.tvl_usd >= 1_000_000_000) return 150;
  if (p.tvl_usd >= 100_000_000) return 100;
  return 50;
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** A step as one string: action, cost and time, within the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

/** The first chain a protocol names, or a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** A second chain when the protocol runs on more than one, else the first. */
function secondChainOf(p: SnapshotProtocol): string {
  if (p.chains.length > 1) return p.chains[1]!;
  return chainOf(p);
}

/**
 * The category's two actions, in the words a farmer can follow. The first opens
 * the position; the second adds a different qualifying action, so the plan is
 * not one deposit repeated.
 */
function actionsFor(p: SnapshotProtocol, capitalUsd: number, chain: string, chain2: string): [string, string] {
  const c = (p.category ?? '').toLowerCase();
  const n = p.name;
  const capital = capitalUsd.toLocaleString('en-US');
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) {
    return [
      `Supply $${capital} of USDC to ${n} on ${chain} and keep the position open.`,
      `Borrow a small amount against that supply, then repay half of it, so the position shows both sides of the market.`,
    ];
  }
  if (c.includes('dex') || c.includes('leveraged farm')) {
    return [
      `Provide $${capital} of liquidity to ${n}'s deepest pool on ${chain} and keep the position open.`,
      `Swap a small amount through ${n} on ${chain2} so the wallet shows volume on a second chain.`,
    ];
  }
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('basis')) {
    return [
      `Deposit $${capital} of USDC as margin on ${n} and open one small hedged position.`,
      `Close and reopen a small position once a week so the account shows steady trading activity.`,
    ];
  }
  if (c.includes('prediction')) {
    return [
      `Fund $${capital} and take one position on ${n}'s most liquid market.`,
      `Take a second, opposite-side position in a different market so the account shows two markets.`,
    ];
  }
  if (c.includes('curator') || c.includes('allocator')) {
    return [
      `Deposit $${capital} into a ${n} vault on ${chain} and keep the shares.`,
      `Deposit a smaller amount into a second ${n} vault on ${chain2} to spread the position across vaults.`,
    ];
  }
  if (c.includes('stable')) {
    return [
      `Mint or deposit $${capital} of the stable asset through ${n} on ${chain}.`,
      `Move half of the minted asset into ${n}'s savings or staking option and hold it there.`,
    ];
  }
  if (c.includes('rwa')) {
    return [
      `Mint $${capital} of ${n}'s yield-bearing asset on ${chain} and hold it.`,
      `If the asset can be used as collateral, supply a small part of it to a lending market and keep the loan small.`,
    ];
  }
  if (c.includes('insurance')) {
    return [
      `Buy $${capital} of cover from ${n} on ${chain} and keep the policy active.`,
      `Renew or extend the cover once before it lapses so the account shows a second purchase.`,
    ];
  }
  if (c.includes('yield') || c.includes('aggregator')) {
    return [
      `Deposit $${capital} into ${n}'s highest-TVL strategy on ${chain} and keep the shares.`,
      `Claim the strategy's rewards once and redeposit them, so the account shows a harvest.`,
    ];
  }
  if (c.includes('chain')) {
    return [
      `Bridge $${capital} of USDC to the chain ${n} runs and use it in one of its own apps.`,
      `Make one transaction a week on the chain, such as a swap or a stake, to keep the address active.`,
    ];
  }
  if (c.includes('payment')) {
    return [
      `Fund $${capital} and make one payment through ${n} on ${chain}.`,
      `Set up a second payment in the following week so the account shows repeat use.`,
    ];
  }
  if (c.includes('governance') || c.includes('incentive')) {
    return [
      `Deposit $${capital} into ${n} on ${chain} and keep the position open.`,
      `Vote once in ${n}'s governance with the position, if a vote is live, and keep the receipt.`,
    ];
  }
  return [
    `Deposit $${capital} of USDC into ${n} on ${chain} and keep the position open.`,
    `Make a second, different action in ${n} on ${chain2}, such as a deposit, a swap or a vote.`,
  ];
}

/** A protocol's farm plan: seven steps — the timeline and the deposit tiers included, the last carrying the costed verdict. */
export function farmSteps(
  p: SnapshotProtocol,
  age: number | null,
  verdict: BoardRow['verdict'],
  net: number,
  breakeven: number,
  deposit: number,
  tiers: FarmTier[],
  maxViable: number | null,
  netLow: number,
  netLowHour: number,
): FarmStep[] {
  const chain = chainOf(p);
  const chain2 = secondChainOf(p);
  const capital = deposit;
  const hold = holdDaysFor(age);
  const [first, second] = actionsFor(p, capital, chain, chain2);
  const gas = capital >= 150 ? 3 : 2;
  const tierLine = tiers.map((t) => `$${t.deposit_usd.toLocaleString('en-US')}: ${t.net_usd >= 0 ? '+' : '−'}$${Math.abs(t.net_usd).toFixed(0)}`).join(', ');
  const viableLine =
    maxViable === null
      ? 'No deposit size pays at the point estimate: the carry on the deposit beats the drop per dollar at every size.'
      : `The drop is pro-rata to the deposit up to the $${MODEL.plan_cap_usd.toLocaleString('en-US')} plan cap and stops there: a larger deposit earns no more of it, so the cap is the largest position worth opening.`;
  const verdictLine =
    verdict === 'FARM'
      ? `This plan pays even at the low end of the band and clears $${MODEL.hourly_bar_usd} an hour at the point estimate: expected net $${net.toFixed(0)} on a $${deposit.toLocaleString('en-US')} deposit after fees.`
      : verdict === 'MARGINAL'
        ? netLow > 0
          ? `This plan pays at the low end of the band but under $${MODEL.hourly_bar_usd} an hour at the point estimate, so it is marginal, not a farm: expected net $${net.toFixed(0)} on a $${deposit.toLocaleString('en-US')} deposit after fees.`
          : `This plan pays at the point estimate only: expected net $${net.toFixed(0)} on a $${deposit.toLocaleString('en-US')} deposit after fees, and it loses at the low end of the band.`
        : `This plan does not pay at a $${deposit.toLocaleString('en-US')} deposit: expected net $${net.toFixed(0)} after fees. It pays only if the launch tops about $${breakeven >= 1_000_000 ? `${(breakeven / 1_000_000).toFixed(1)}M` : `${Math.round(breakeven).toLocaleString('en-US')}`}.`;
  return [
    {
      text: `Before depositing, check ${p.name}'s own docs and app for a points, season or rewards page, and read its eligibility rules: some programs exclude whole countries, require a minimum balance, or count only activity after a start date. If the rules exclude your wallet, stop here — the plan below cannot fix that.`,
      cost: 'no fee to check',
      time: '10 minutes',
    },
    {
      text: 'Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.',
      cost: 'under $1 of gas for the first transaction',
      time: '5 minutes',
    },
    { text: first, cost: `$${capital.toLocaleString('en-US')} of capital and about $${gas} of gas`, time: '15 minutes to set up' },
    { text: second, cost: 'about $0.50 of gas, no new capital', time: '10 minutes' },
    {
      text: 'Make one qualifying action each week, such as a deposit, a borrow, a swap or a vote.',
      cost: 'about $0.50 of gas a week',
      time: '10 minutes a week',
    },
    {
      text: `Timeline: week 1 sets the position up; weeks 2 to ${Math.max(2, Math.ceil(hold / 7))} keep one action a week; day ${hold} is the earliest the position has counted in more than one snapshot; check the points page then, and claim only from the link the protocol itself publishes.`,
      cost: 'about $0.50 of gas a week',
      time: `${hold} days in total`,
    },
    {
      text: `Hold the position for at least ${hold} days so the activity is counted in more than one snapshot.`,
      cost: `the $${capital.toLocaleString('en-US')} stays in the position`,
      time: `${hold} days`,
    },
    {
      text: `${verdictLine} Net by deposit tier — ${tierLine}. ${viableLine}`,
      cost: 'no fee to check, and never pay to claim',
      time: '10 minutes',
    },
    {
      text: `Exit triggers: leave early if ${p.name} announces a token with eligibility that excludes this wallet, if its TVL falls by more than half from the snapshot, or if a points program ends with no token announced within 30 days. Withdrawing costs one transaction; staying past a dead program costs the carry every week.`,
      cost: 'about $1 of gas to withdraw',
      time: '10 minutes',
    },
  ];
}

/** The ranked board: the whole watchlist, then every other rankable pre-token protocol. */
export function buildBoard(
  snapshot: Snapshot,
  value: ReturnType<typeof fitValueModel>,
  odds: ReturnType<typeof fitOddsModel>,
  model: ModelConstants = MODEL,
): BoardRow[] {
  const index = bySlug(snapshot.protocols);
  const chosen = new Map<string, SnapshotProtocol>();
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  const early = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isRankable(p))
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
  for (const p of early) chosen.set(p.slug, p);

  const watch = new Set(snapshot.watchlist);
  const ev = value.evidence;
  const comps = cleanComps(snapshot);
  const anchorPool = comps.map((c) => ({ c, logTvl: Math.log10(c.tvl_usd) }));

  /**
   * Net of fees at one deposit, at the point estimate and at the low end of
   * the band, with the gas bill split. The drop is pro-rata to the deposit
   * up to the plan cap: a wallet at the cap takes one farmer's share of the
   * pool, a wallet below it takes that fraction of a share, and a deposit
   * above the cap earns no more — the cap is what keeps a $2.7B protocol's
   * drop from reading as free money.
   */
  const netAt = (
    deposit: number,
    launchValue: number,
    bandLowValue: number,
    oddsValue: number,
    farmers: number,
    hold: number,
  ): { net: number; netLow: number; fees: number; gasSetup: number; gasWeekly: number; gasClaim: number; opportunity: number; expectedDrop: number; lowDrop: number } => {
    const share = Math.min(deposit, model.plan_cap_usd) / model.plan_cap_usd;
    const expectedDrop = (launchValue * model.drop_share * share / farmers) * oddsValue;
    const lowDrop = (bandLowValue * model.drop_share * share / farmers) * oddsValue;
    const gasSetup = deposit >= 150 ? model.gas_large : model.gas_small;
    const gasWeekly = model.gas_weekly * Math.ceil(hold / 7);
    const gasClaim = model.gas_claim;
    const fees = gasSetup + gasWeekly + gasClaim;
    const opportunity = deposit * model.opportunity_apy * (hold / 365);
    return { net: expectedDrop - fees - opportunity, netLow: lowDrop - fees - opportunity, fees, gasSetup, gasWeekly, gasClaim, opportunity, expectedDrop, lowDrop };
  };

  const rows = [...chosen.values()].map((p) => {
    const age = ageDays(snapshot.as_of, p.listed_at);
    const fittedLog = value.predict(p);
    const ifLaunches = 10 ** fittedLog;
    // The band is priced per category: this protocol's category band when
    // its category has comparables, the global band otherwise.
    const band = value.categoryBands.get(p.category ?? 'Uncategorized') ?? { p25: ev.band_p25, p75: ev.band_p75 };
    const bandLow = ifLaunches * band.p25;
    const bandHigh = ifLaunches * band.p75;
    const oddsValue = odds.predict(p);
    const implied = Math.max(1, Math.round(ifLaunches * oddsValue));

    // The farm economics, from the stated assumptions. The headline deposit
    // is the plan cap; the farmer count is the TVL divided by that cap, so
    // the drop per wallet is the pool spread over every capped position the
    // protocol's own size implies.
    const deposit = model.plan_cap_usd;
    const hold = holdDaysFor(age);
    const farmers = Math.min(model.max_farmers, Math.max(model.min_farmers, Math.round(p.tvl_usd / model.plan_cap_usd)));
    const dropPool = ifLaunches * model.drop_share;
    const std = netAt(deposit, ifLaunches, bandLow, oddsValue, farmers, hold);
    const expectedDrop = std.expectedDrop;
    const net = std.net;
    const netLow = std.netLow;
    const fees = std.fees;
    const opportunity = std.opportunity;
    const hours = 0.5 + (hold / 7) * (10 / 60) + 0.2;
    const netLowHour = netLow / hours;
    const netHour = net / hours;
    // FARM takes both: the net stays positive at the low end of the band —
    // the plan pays even in a bad launch — and the point estimate pays the
    // hourly bar, so the time is worth spending. A plan that pays pennies
    // an hour is not worth farming even when it pays, so it lands in
    // MARGINAL with the plans that pay at the point estimate only.
    const verdict: BoardRow['verdict'] = netLow > 0 && netHour >= model.hourly_bar_usd ? 'FARM' : net > 0 ? 'MARGINAL' : 'SKIP';
    // The launch value at which the plan-cap position breaks even.
    const breakeven = (fees + opportunity) * farmers / (model.drop_share * oddsValue);

    // The deposit tiers: the same economics at $500, $2,500 and the plan
    // cap, judged by the same rule.
    const tiers: FarmTier[] = [500, 2500, model.plan_cap_usd].map((d) => {
      const t = netAt(d, ifLaunches, bandLow, oddsValue, farmers, hold);
      return {
        deposit_usd: d,
        net_usd: round2(t.net),
        net_hour_usd: round2(t.net / hours),
        verdict: t.netLow > 0 && t.net / hours >= model.hourly_bar_usd ? 'FARM' : t.net > 0 ? 'MARGINAL' : 'SKIP',
      };
    });

    // Whether any deposit pays: below the cap the drop grows with the
    // deposit while the carry grows at the same rate, so the plan pays at
    // some size exactly when the drop per dollar beats the carry per
    // dollar; then the largest deposit that still pays is the cap itself.
    const dropPerDollar = (dropPool * oddsValue / farmers) / model.plan_cap_usd;
    const carryPerDollar = model.opportunity_apy * (hold / 365);
    const maxViable: number | null = dropPerDollar > carryPerDollar ? model.plan_cap_usd : null;

    // The anchors: the three nearest traded comparables, same category
    // first, then nearest by size.
    const logTvl = Math.log10(p.tvl_usd);
    const anchors: Anchor[] = anchorPool
      .map(({ c, logTvl: cl }) => ({ c, same: (c.category ?? 'Uncategorized') === (p.category ?? 'Uncategorized'), dist: Math.abs(cl - logTvl) }))
      .sort((a, b) => (a.same === b.same ? a.dist - b.dist : a.same ? -1 : 1))
      .slice(0, 3)
      .map(({ c, same }) => ({
        slug: c.slug,
        name: c.name,
        tvl_usd: c.tvl_usd,
        mcap_usd: c.mcap_usd!,
        mcap_tvl: round4(marketMultiple(c)!),
        same_category: same,
      }));

    const oddsFeat = odds.features(p);
    const breakdown: ModelBreakdown = {
      log_tvl: round4(Math.log10(p.tvl_usd)),
      growth_pct: round4(growthFrac(p, model) * 100),
      fitted_log_mcap: round4(fittedLog),
      if_launches_usd: Math.round(ifLaunches),
      band_low_usd: Math.round(bandLow),
      band_high_usd: Math.round(bandHigh),
      band_p25_factor: round4(band.p25),
      band_p75_factor: round4(band.p75),
      odds: round4(oddsValue),
      odds_log_tvl: round4(oddsFeat.log_tvl),
      odds_log_age: round4(oddsFeat.log_age),
      odds_cat_rate: round4(oddsFeat.cat_rate),
      odds_growth: round4(oddsFeat.growth),
      deposit_usd: deposit,
      farmers,
      drop_pool_usd: Math.round(dropPool),
      expected_drop_usd: round2(expectedDrop),
      fees_usd: round2(fees),
      gas_setup_usd: std.gasSetup,
      gas_weekly_usd: std.gasWeekly,
      gas_claim_usd: std.gasClaim,
      opportunity_usd: round2(opportunity),
      net_low_usd: round2(netLow),
      net_low_hour_usd: round2(netLowHour),
      hours: round2(hours),
      age_days: age,
      hold_days: hold,
    };
    return {
      p,
      implied,
      ifLaunches,
      bandLow,
      bandHigh,
      bandLowImplied: bandLow * oddsValue,
      bandHighImplied: bandHigh * oddsValue,
      oddsValue,
      verdict,
      net,
      netLow,
      netLowHour,
      hours,
      breakeven,
      maxViable,
      tiers,
      anchors,
      breakdown,
    };
  });
  rows.sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  // The rank range: a bootstrap over both models. Two hundred times, the
  // comparables and the peers are resampled with replacement at the fixed
  // seed, both models refit, and every row repriced and reranked. The
  // printed range is the 10th to 90th percentile of those ranks — how far
  // sampling noise alone moves a row, with the method held fixed.
  const rankSamples = new Map<string, number[]>();
  {
    const peers = snapshot.protocols.filter((p) => exclusionReason(p) === null);
    const rand = seededRandom(20261115);
    for (let b = 0; b < 200; b++) {
      const compSample = comps.map(() => comps[Math.floor(rand() * comps.length)]!);
      const peerSample = peers.map(() => peers[Math.floor(rand() * peers.length)]!);
      const vPred = value.refitPredict(compSample);
      const oPred = odds.refitPredict(peerSample);
      const priced = rows.map((r) => ({ slug: r.p.slug, implied: Math.max(1, Math.round(10 ** vPred(r.p) * oPred(r.p))) }));
      priced.sort((a, b2) => b2.implied - a.implied || (a.slug < b2.slug ? -1 : a.slug > b2.slug ? 1 : 0));
      priced.forEach((r, i) => {
        const list = rankSamples.get(r.slug) ?? [];
        list.push(i + 1);
        rankSamples.set(r.slug, list);
      });
    }
  }
  const rankRange = (slug: string, rank: number): [number, number] => {
    const list = rankSamples.get(slug) ?? [rank];
    const lo = Math.max(1, Math.floor(quantile(list, 0.1)));
    const hi = Math.min(rows.length, Math.ceil(quantile(list, 0.9)));
    return [Math.min(lo, rank), Math.max(hi, rank)];
  };
  return rows.map((r, i) => {
    const [rankLow, rankHigh] = rankRange(r.p.slug, i + 1);
    return {
    rank: i + 1,
    rank_low: rankLow,
    rank_high: rankHigh,
    slug: r.p.slug,
    name: r.p.name,
    category: r.p.category,
    chains: r.p.chains,
    tvl_usd: r.p.tvl_usd,
    change_7d: r.p.change_7d,
    age_days: r.breakdown.age_days,
    token_status: 'pre-token',
    on_watchlist: watch.has(r.p.slug),
    implied_value_usd: r.implied,
    if_launches_usd: Math.round(r.ifLaunches),
    band_low_usd: Math.round(r.bandLow),
    band_high_usd: Math.round(r.bandHigh),
    odds: round4(r.oddsValue),
    verdict: r.verdict,
    net_usd: round2(r.net),
    net_hour_usd: round2(r.net / r.hours),
    breakeven_usd: Math.round(r.breakeven),
    max_viable_deposit_usd: r.maxViable,
    tiers: r.tiers,
    anchors: r.anchors,
    model: r.breakdown,
    farm_steps: farmSteps(r.p, r.breakdown.age_days, r.verdict, r.net, r.breakeven, r.breakdown.deposit_usd, r.tiers, r.maxViable, r.netLow, r.netLowHour).map(stepText),
    };
  });
}

/** The ledger's labels: each group, its name and why a protocol lands there. */
const LEDGER_LABELS: Record<string, [string, string]> = {
  'ranked-watchlist': ['Ranked · watchlist', 'on the house list'],
  'ranked-early': ['Ranked · early, below the floor', 'pre-token, under $50M TVL'],
  'ranked-offlist': ['Ranked · off-list, above the floor', 'pre-token, over $50M, not on the list'],
  'priced-comp': ['Token trades · priced comp', 'a token with a market cap of $1M or more'],
  'token-no-cap': ['Token recorded · no usable cap', 'has a token, no market cap of $1M or more'],
  'out-bridge': ['Out · bridge', 'moves value, launches nothing of its own'],
  'out-liquid-staking': ['Out · liquid staking', 'a staked-token product'],
  'out-exchange': ['Out · exchange', 'an exchange or its product'],
  'out-versioned-wrapped': ['Out · versioned or wrapped', 'a pool or a wrapped product'],
};

/**
 * The ledger group one protocol lands in. Token first: a protocol that
 * records a token is filed by its token, whatever its category; only a
 * pre-token protocol can be out by rule. That is the house list's own order —
 * the out groups count pre-token protocols only — and the ledger must match
 * it, or the accounting disagrees with the list it claims to file.
 */
function ledgerGroupOf(p: SnapshotProtocol, ranked: Set<string>, watch: Set<string>, floorUsd: number): string {
  if (ranked.has(p.slug)) {
    if (watch.has(p.slug)) return 'ranked-watchlist';
    if (p.tvl_usd >= floorUsd) return 'ranked-offlist';
    return 'ranked-early';
  }
  if (!isPreToken(p)) {
    return p.mcap_usd !== null && p.mcap_usd >= 1_000_000 ? 'priced-comp' : 'token-no-cap';
  }
  const reason = exclusionReason(p);
  if (reason !== null) return `out-${reason}`;
  // Unreachable: a pre-token protocol with no exclusion reason is rankable.
  // Filed here only so the ledger still sums to the whole snapshot.
  return 'token-no-cap';
}

/** The 758-protocol ledger: every protocol in exactly one group. */
export function buildLedger(snapshot: Snapshot, board: BoardRow[]): LedgerGroup[] {
  const ranked = new Set(board.map((r) => r.slug));
  const watch = new Set(snapshot.watchlist);
  const groups: Record<string, number> = {
    'ranked-watchlist': 0,
    'ranked-early': 0,
    'ranked-offlist': 0,
    'priced-comp': 0,
    'token-no-cap': 0,
    'out-bridge': 0,
    'out-liquid-staking': 0,
    'out-exchange': 0,
    'out-versioned-wrapped': 0,
  };
  for (const p of snapshot.protocols) {
    groups[ledgerGroupOf(p, ranked, watch, snapshot.floor_usd)]!++;
  }
  return Object.entries(groups).map(([key, count]) => ({ key, label: LEDGER_LABELS[key]![0], count, detail: LEDGER_LABELS[key]![1] }));
}

/** Every protocol the board does not rank, with its ledger group and why. */
export function setAsideRows(snapshot: Snapshot, board: BoardRow[]): SetAsideRow[] {
  const ranked = new Set(board.map((r) => r.slug));
  const watch = new Set(snapshot.watchlist);
  return snapshot.protocols
    .filter((p) => !ranked.has(p.slug))
    .map((p) => {
      const group = ledgerGroupOf(p, ranked, watch, snapshot.floor_usd);
      return {
        slug: p.slug,
        name: p.name,
        category: p.category,
        chains: p.chains,
        tvl_usd: p.tvl_usd,
        mcap_usd: p.mcap_usd,
        group,
        detail: LEDGER_LABELS[group]![1],
      };
    })
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
}

/** The live-token protocols, by market cap, for the dashboard's Live view. */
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
      mcap_tvl: marketMultiple(p) === null ? null : round4(marketMultiple(p)!),
    }));
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const value = fitValueModel(snapshot);
  const odds = fitOddsModel(snapshot, model);
  const board = buildBoard(snapshot, value, odds, model);
  const live = liveRows(snapshot);
  const ledger = buildLedger(snapshot, board);
  const setaside = setAsideRows(snapshot, board);
  const early = board.filter((r) => !snapshot.watchlist.includes(r.slug)).length;
  const aboveOff = board.filter((r) => !r.on_watchlist && r.tvl_usd >= snapshot.floor_usd).length;
  const checksum = checksumOf(JSON.stringify(board.map((r) => [r.slug, r.rank, r.implied_value_usd])));
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early,
    above_floor_off_list: aboveOff,
    total_implied_usd: board.reduce((n, r) => n + r.implied_value_usd, 0),
    total_if_launches_usd: board.reduce((n, r) => n + r.if_launches_usd, 0),
    farm_count: board.filter((r) => r.verdict === 'FARM').length,
    marginal_count: board.filter((r) => r.verdict === 'MARGINAL').length,
    skip_count: board.filter((r) => r.verdict === 'SKIP').length,
    value: value.evidence,
    odds: odds.evidence,
    ledger,
    checksum,
    rows: board,
    live,
    setaside,
  };
  return { board, radar };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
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

/** Why a board is not one the gate will take, or null: coverage, ranks, order, one shared implied value, and farm steps. */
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
    for (const s of steps) {
      const t = s.trim();
      if (t.length < 20 || t.length > 600) return `${r.slug} has a farm step of ${t.length} characters`;
    }
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
