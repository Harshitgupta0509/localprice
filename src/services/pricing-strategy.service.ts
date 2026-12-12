import { Decimal } from 'decimal.js';
import { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { PricingConstraintError } from '../domain/pricing/pricing.errors.js';
import type { SellerCostCurrency } from '../domain/pricing/pricing.types.js';
import {
  DISCOUNT_PRESETS,
  INDIA_GST_PERCENT,
  STRATEGY_ENGINE_VERSION,
  effectiveMaximumDiscount,
  fingerprint,
  priceStrategy,
  rateDrift,
  strategyCurrencies,
  type FxTable,
  type PricedPlan,
  type PricingStrategy,
} from '../domain/pricing/strategy-engine.js';
import type { StrategyInput } from '../schemas/strategy.schema.js';
import { AppError } from '../utils/app-error.js';
import { recordAuditEvent } from './audit.service.js';
import { fxProvider } from './fx/cached-fx.provider.js';

/*
  A project's pricing configuration lives in Project.pricingConfig (JSON):
    { ...legacy v1 rules,           // defaultProductType, sellerConstraints, roundingStrategy
      strategy?: StoredStrategy,    // the current v2 strategy and its version number
      strategyHistory?: [...],      // the previous 20 versions, newest first
      priceList?: PublishedPriceList } // prices locked at publish time, used by checkout
  Strategy versions only ever go up. A published price list records the version and
  exchange rates it was made with, so every price can be explained later.
*/

const HISTORY_LIMIT = 20;
const LEGACY_KEYS = ['defaultProductType', 'sellerConstraints', 'roundingStrategy'] as const;

export type StoredStrategy = StrategyInput & { version: number; savedAt: string; savedBy: string; hash: string };

export type LockedRate = { rate: string; provider: string; asOf: string | null };

export type PublishedPlanPrice = {
  planId: string;
  name: string;
  interval: 'month' | 'year' | 'one_time';
  source: { amount: string; currency: string };
  price: { amount: string; net: string; gst: string; currency: 'INR' };
  fx: { rate: string; convertedAmount: string };
  discount: { target: string; actual: string; maximum: string };
  floor: string;
  ceiling: string;
  floorConstraint: string | null;
  constraints: { type: string; amount: string }[];
  adjustments: string[];
  annualSaving: { sourcePercent: string; indiaPercent: string; monthlyPlanId: string } | null;
  cleanPricePoint: boolean;
};

export type PublishedPriceList = {
  strategyVersion: number;
  strategyHash: string;
  engineVersion: typeof STRATEGY_ENGINE_VERSION;
  productType: string;
  taxDisplay: 'inclusive' | 'exclusive';
  gstPercent: string;
  rates: Partial<Record<SellerCostCurrency, LockedRate>>;
  plans: PublishedPlanPrice[];
  publishedAt: string;
  publishedBy: string;
  hash: string;
  // Set once the seller has been emailed that rates moved past their threshold.
  driftNotifiedAt?: string;
};

export type PricingConfigDocument = {
  legacy: Record<string, unknown>;
  strategy?: StoredStrategy;
  history: StoredStrategy[];
  priceList?: PublishedPriceList;
};

const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);

export const readPricingConfig = (raw: unknown): PricingConfigDocument => {
  const value = isObject(raw) ? raw : {};
  const legacy = Object.fromEntries(LEGACY_KEYS.filter((key) => value[key] !== undefined).map((key) => [key, value[key]]));
  return {
    legacy,
    strategy: isObject(value.strategy) ? value.strategy as StoredStrategy : undefined,
    history: Array.isArray(value.strategyHistory) ? value.strategyHistory as StoredStrategy[] : [],
    priceList: isObject(value.priceList) ? value.priceList as PublishedPriceList : undefined,
  };
};

export const writePricingConfig = (document: PricingConfigDocument): Prisma.InputJsonValue => JSON.parse(JSON.stringify({
  ...document.legacy,
  ...(document.strategy ? { strategy: document.strategy } : {}),
  ...(document.history.length ? { strategyHistory: document.history } : {}),
  ...(document.priceList ? { priceList: document.priceList } : {}),
})) as Prisma.InputJsonValue;

const D = (value: number | string) => new Decimal(value.toString());

export const toEngineStrategy = (input: StrategyInput): PricingStrategy => ({
  productType: input.productType,
  discountPercent: D(input.discountPercent),
  maximumDiscountPercent: input.maximumDiscountPercent === undefined ? undefined : D(input.maximumDiscountPercent),
  minimumMarginPercent: input.minimumMarginPercent === undefined ? undefined : D(input.minimumMarginPercent),
  taxDisplay: input.taxDisplay,
  repricingThresholdPercent: D(input.repricingThresholdPercent),
  plans: input.plans.map((plan) => ({
    id: plan.id,
    name: plan.name,
    amount: D(plan.amount),
    currency: plan.currency,
    interval: plan.interval,
    discountPercent: plan.discountPercent === undefined ? undefined : D(plan.discountPercent),
    minimumPriceINR: plan.minimumPriceINR === undefined ? undefined : D(plan.minimumPriceINR),
    cost: plan.cost ? { amount: D(plan.cost.amount), currency: plan.cost.currency } : undefined,
    annualOf: plan.annualOf,
  })),
});

const strategyFields = (stored: StoredStrategy): StrategyInput => {
  const { version: _version, savedAt: _savedAt, savedBy: _savedBy, hash: _hash, ...input } = stored;
  return input;
};

export const fetchRates = async (currencies: SellerCostCurrency[]) => {
  const entries = await Promise.all(currencies.map(async (currency) => {
    const rate = await fxProvider.getRate(currency, 'INR');
    return [currency, rate] as const;
  }));
  const table: FxTable = {};
  const locked: Partial<Record<SellerCostCurrency, LockedRate>> = {};
  for (const [currency, rate] of entries) {
    table[currency] = rate.rate;
    locked[currency] = { rate: rate.rate.toString(), provider: rate.provider, asOf: rate.asOf?.toISOString() ?? null };
  }
  return { table, locked };
};

export const lockedTable = (rates: PublishedPriceList['rates']): FxTable =>
  Object.fromEntries(Object.entries(rates).map(([currency, value]) => [currency, D(value!.rate)])) as FxTable;

const serializePlan = (plan: PricedPlan): PublishedPlanPrice => ({
  planId: plan.planId,
  name: plan.name,
  interval: plan.interval,
  source: { amount: plan.sourceAmount.toFixed(4), currency: plan.sourceCurrency },
  price: { amount: plan.price.toFixed(2), net: plan.net.toFixed(2), gst: plan.gst.toFixed(2), currency: 'INR' },
  fx: { rate: plan.fxRate.toString(), convertedAmount: plan.convertedAmount.toFixed(2) },
  discount: {
    target: plan.targetDiscountPercent.toString(),
    actual: plan.actualDiscountPercent.toFixed(2),
    maximum: plan.maximumDiscountPercent.toString(),
  },
  floor: plan.floorDisplay.toDecimalPlaces(2, Decimal.ROUND_FLOOR).toFixed(2),
  ceiling: plan.ceilingDisplay.toDecimalPlaces(2, Decimal.ROUND_CEIL).toFixed(2),
  floorConstraint: plan.floorConstraint,
  constraints: plan.constraints.map(({ type, amount }) => ({ type, amount: amount.toFixed(2) })),
  adjustments: plan.adjustments,
  annualSaving: plan.annualSaving ? {
    sourcePercent: plan.annualSaving.sourcePercent.toFixed(1),
    indiaPercent: plan.annualSaving.indiaPercent.toFixed(1),
    monthlyPlanId: plan.annualSaving.monthlyPlanId,
  } : null,
  cleanPricePoint: plan.cleanPricePoint,
});

// Runs the engine; constraint conflicts become a 422 the dashboard can show as-is.
export const computePlanPrices = (input: StrategyInput, fx: FxTable) => {
  try {
    return priceStrategy(toEngineStrategy(input), fx).map(serializePlan);
  } catch (error) {
    if (error instanceof PricingConstraintError) throw new AppError(422, 'STRATEGY_CONFLICT', error.message);
    throw error;
  }
};

const loadProject = async (projectId: string) => {
  const project = await prisma.project.findUnique({ where: { id: projectId }, select: { id: true, pricingConfig: true, updatedAt: true } });
  if (!project) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Project not found');
  return { ...project, config: readPricingConfig(project.pricingConfig) };
};

// Optimistic write: fails if anyone changed the project since it was read.
const saveConfig = async (project: Awaited<ReturnType<typeof loadProject>>, document: PricingConfigDocument) => {
  const result = await prisma.project.updateMany({
    where: { id: project.id, updatedAt: project.updatedAt },
    data: { pricingConfig: writePricingConfig(document) },
  });
  if (result.count !== 1) throw new AppError(409, 'STRATEGY_CHANGED', 'Someone else changed this pricing strategy. Reload and try again.');
};

const priceListDiff = (published: PublishedPriceList | undefined, next: PublishedPlanPrice[]) => next.map((plan) => {
  const before = published?.plans.find((entry) => entry.planId === plan.planId);
  return {
    planId: plan.planId,
    published: before?.price.amount ?? null,
    next: plan.price.amount,
    change: before ? D(plan.price.amount).minus(before.price.amount).toFixed(2) : null,
  };
});

export const getStrategyState = async (projectId: string) => {
  const { config } = await loadProject(projectId);
  return {
    strategy: config.strategy ?? null,
    history: config.history.map(({ version, savedAt, savedBy, hash, discountPercent, plans }) => ({
      version, savedAt, savedBy, hash, discountPercent, planCount: plans.length,
    })),
    priceList: config.priceList ?? null,
    presets: DISCOUNT_PRESETS,
    gstPercent: INDIA_GST_PERCENT.toString(),
    defaults: { headroomPercent: effectiveMaximumDiscount(D(0)).toString() },
  };
};

// Live preview with today's rates. Nothing is saved.
export const previewStrategy = async (projectId: string, input: StrategyInput) => {
  const { config } = await loadProject(projectId);
  const { table, locked } = await fetchRates(strategyCurrencies(toEngineStrategy(input)));
  const plans = computePlanPrices(input, table);
  return { plans, rates: locked, diff: priceListDiff(config.priceList, plans) };
};

export const saveStrategy = async (organizationId: string, projectId: string, input: StrategyInput, baseVersion: number, actorUserId: string) => {
  const project = await loadProject(projectId);
  const currentVersion = project.config.strategy?.version ?? 0;
  if (baseVersion !== currentVersion) {
    throw new AppError(409, 'STRATEGY_CHANGED', `This strategy is now at version ${currentVersion}. Reload and try again.`);
  }
  // Refuse to save rules the engine cannot satisfy with today's rates.
  const { table } = await fetchRates(strategyCurrencies(toEngineStrategy(input)));
  const plans = computePlanPrices(input, table);
  const stored: StoredStrategy = {
    ...input, version: currentVersion + 1, savedAt: new Date().toISOString(), savedBy: actorUserId, hash: fingerprint(input),
  };
  const history = project.config.strategy ? [project.config.strategy, ...project.config.history].slice(0, HISTORY_LIMIT) : project.config.history;
  await saveConfig(project, { ...project.config, strategy: stored, history });
  await recordAuditEvent({
    actorUserId, organizationId, action: 'PRICING_STRATEGY_SAVED', resourceType: 'PROJECT', resourceId: projectId,
    metadata: { version: stored.version, hash: stored.hash, discountPercent: input.discountPercent, plans: input.plans.length },
  });
  return { strategy: stored, preview: plans, diff: priceListDiff(project.config.priceList, plans) };
};

export const rollbackStrategy = async (organizationId: string, projectId: string, version: number, baseVersion: number, actorUserId: string) => {
  const { config } = await loadProject(projectId);
  const target = config.history.find((entry) => entry.version === version) ?? (config.strategy?.version === version ? config.strategy : undefined);
  if (!target) throw new AppError(404, 'RESOURCE_NOT_FOUND', `Version ${version} is not in the last ${HISTORY_LIMIT} versions`);
  // A rollback is a new version with old contents, so history never rewrites.
  return saveStrategy(organizationId, projectId, strategyFields(target), baseVersion, actorUserId);
};

// Locks today's exchange rates and the current strategy into the prices checkout uses.
export const publishPriceList = async (organizationId: string, projectId: string, strategyVersion: number, actorUserId: string) => {
  const project = await loadProject(projectId);
  const strategy = project.config.strategy;
  if (!strategy) throw new AppError(409, 'STRATEGY_REQUIRED', 'Save a pricing strategy before publishing prices');
  if (strategy.version !== strategyVersion) {
    throw new AppError(409, 'STRATEGY_CHANGED', `The current strategy is version ${strategy.version}. Review it before publishing.`);
  }
  if (strategy.plans.length === 0) throw new AppError(422, 'PLANS_REQUIRED', 'Add at least one plan before publishing prices');
  const input = strategyFields(strategy);
  const { table, locked } = await fetchRates(strategyCurrencies(toEngineStrategy(input)));
  const plans = computePlanPrices(input, table);
  const body = {
    strategyVersion: strategy.version,
    strategyHash: strategy.hash,
    engineVersion: STRATEGY_ENGINE_VERSION,
    productType: input.productType,
    taxDisplay: input.taxDisplay,
    gstPercent: INDIA_GST_PERCENT.toString(),
    rates: locked,
    plans,
    publishedAt: new Date().toISOString(),
    publishedBy: actorUserId,
  };
  const priceList: PublishedPriceList = { ...body, hash: fingerprint({ ...body, publishedBy: undefined }) };
  const diff = priceListDiff(project.config.priceList, plans);
  await saveConfig(project, { ...project.config, priceList });
  await recordAuditEvent({
    actorUserId, organizationId, action: 'PRICE_LIST_PUBLISHED', resourceType: 'PROJECT', resourceId: projectId,
    metadata: { strategyVersion: strategy.version, priceListHash: priceList.hash, plans: plans.length },
  });
  return { priceList, diff };
};

// Compares locked rates with today's. Re-publishing is the seller's call.
export const getPriceListDrift = async (projectId: string) => {
  const { config } = await loadProject(projectId);
  if (!config.priceList || !config.strategy) return { published: false as const };
  const lockedRates = lockedTable(config.priceList.rates);
  const { table, locked } = await fetchRates(Object.keys(config.priceList.rates) as SellerCostCurrency[]);
  const drift = rateDrift(lockedRates, table);
  const threshold = D(config.strategy.repricingThresholdPercent);
  let next: PublishedPlanPrice[] | null = null;
  let conflict: string | null = null;
  try {
    next = computePlanPrices(strategyFields(config.strategy), table);
  } catch (error) {
    conflict = error instanceof AppError ? error.message : 'Unable to price this strategy with today\'s rates';
  }
  return {
    published: true as const,
    lockedAt: config.priceList.publishedAt,
    thresholdPercent: threshold.toString(),
    largestChangePercent: drift.largestChangePercent.toFixed(2),
    repricingRecommended: drift.largestChangePercent.gte(threshold) || config.strategy.version !== config.priceList.strategyVersion,
    strategyChangedSincePublish: config.strategy.version !== config.priceList.strategyVersion,
    rates: drift.moves.map((move) => ({
      currency: move.currency, locked: move.lockedRate.toString(), current: move.currentRate.toString(), changePercent: move.changePercent.toFixed(2),
    })),
    currentRates: locked,
    diff: next ? priceListDiff(config.priceList, next) : [],
    conflict,
  };
};

// Remembers that this exact published list was flagged, so the seller gets one email per publish.
export const markDriftNotified = async (projectId: string, priceListHash: string, at = new Date()) => {
  const project = await loadProject(projectId);
  const priceList = project.config.priceList;
  if (!priceList || priceList.hash !== priceListHash || priceList.driftNotifiedAt) return false;
  await saveConfig(project, { ...project.config, priceList: { ...priceList, driftNotifiedAt: at.toISOString() } });
  return true;
};

// What a seller's backend reads to show prices: only the published, locked list.
export const getPublishedPriceList = async (projectId: string) => {
  const { config } = await loadProject(projectId);
  if (!config.priceList) throw new AppError(404, 'PRICE_LIST_NOT_PUBLISHED', 'This project has no published India price list yet');
  const { publishedBy: _actor, ...list } = config.priceList;
  return list;
};
