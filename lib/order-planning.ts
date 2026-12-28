import workbook from "@/data/workbook.json";

type WorkbookItemRow = [
  string,
  string,
  string,
  number,
  number,
  string,
  number,
  string,
  string,
  string,
  string,
  number | null,
  number | null,
];

export type SupplierRule = {
  text: string;
  case: number;
  share?: number;
  sup: string;
  group?: string;
  unit?: number;
  bmoq?: number;
  bmov?: number;
  wac?: number;
  moq?: number;
};

type WorkbookData = {
  items: WorkbookItemRow[];
  rules: Record<string, SupplierRule>;
  nosales: string[];
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isWorkbookItemRow(value: unknown): value is WorkbookItemRow {
  return (
    Array.isArray(value) &&
    value.length === 13 &&
    typeof value[0] === "string" &&
    typeof value[1] === "string" &&
    typeof value[2] === "string" &&
    typeof value[3] === "number" &&
    typeof value[4] === "number" &&
    typeof value[5] === "string" &&
    typeof value[6] === "number" &&
    typeof value[7] === "string" &&
    typeof value[8] === "string" &&
    typeof value[9] === "string" &&
    typeof value[10] === "string" &&
    (typeof value[11] === "number" || value[11] === null) &&
    (typeof value[12] === "number" || value[12] === null)
  );
}

function isSupplierRule(value: unknown): value is SupplierRule {
  return (
    isRecord(value) &&
    typeof value.text === "string" &&
    typeof value.case === "number" &&
    typeof value.sup === "string"
  );
}

function parseWorkbook(value: unknown): WorkbookData {
  if (!isRecord(value) || !Array.isArray(value.items) || !isRecord(value.rules) || !Array.isArray(value.nosales)) {
    throw new Error("The planning workbook data has an invalid shape.");
  }
  if (!value.items.every(isWorkbookItemRow)) {
    throw new Error("The planning workbook contains an invalid item row.");
  }
  const rules: Record<string, SupplierRule> = {};
  for (const [id, rule] of Object.entries(value.rules)) {
    if (!isSupplierRule(rule)) {
      throw new Error(`The planning workbook contains an invalid rule for ${id}.`);
    }
    rules[id] = rule;
  }
  if (!value.nosales.every((itemId) => typeof itemId === "string")) {
    throw new Error("The planning workbook contains an invalid no-sales item list.");
  }
  return {
    items: value.items,
    rules,
    nosales: value.nosales,
  };
}

export type Item = {
  id: string;
  dept: string;
  cls: string;
  brand: number;
  pack: number;
  supplier: string;
  lead: number;
  country: string;
  forecast: (number | null)[];
  actual: (number | null)[];
  promotion: string;
  asp: number | null;
  pog: number | null;
  standIn: (number | null)[];
  weekly: number;
  rmse: number;
  annualSales: number;
  rule?: SupplierRule;
};

export type StockEntry = { stock: number; wac: number | null };
export type PlanningSettings = {
  once: boolean;
  rule: "cover" | "fixed";
  min: number;
  sample: boolean;
};
export type Decision = {
  time: string;
  item: string;
  ai: number;
  final: number;
  diff: number;
  reason: string;
};
export type WeekProjection = {
  week: number;
  open: number;
  arrival: number;
  demand: number;
  close: number;
};
export type Calculation = {
  stock: number;
  hasStock: boolean;
  arrivals: Record<number, number>;
  leadWeeks: number;
  reviewWeeks: number;
  calculatedSafetyWeeks: number;
  safetyWeeks: number;
  safetyUnits: number;
  weeks: WeekProjection[];
  riskWeek: number | null;
  orderIn: number | null;
  horizon: number;
  demand: number;
  arriving: number;
  raw: number | null;
  cases: number | null;
};

export type ItemStatus =
  | "Needs DC stock"
  | "Late order"
  | "Shortage risk"
  | "Order now"
  | "Watch"
  | "Healthy";

export type SupplierOrderRow = {
  item: Item;
  calculation: Calculation;
  rule: SupplierRule;
  unit: number;
  needed: number | null;
  cases: number | null;
};

export type ContainerGroup = {
  name: string;
  needed: number;
  containers: number;
  rows: SupplierOrderRow[];
};

export const DEFAULT_SETTINGS: PlanningSettings = {
  once: false,
  rule: "cover",
  min: 2,
  sample: false,
};

const source = parseWorkbook(workbook);
const parseNumbers = (values: string) =>
  values.split(",").map((value) => (value === "" ? null : Number(value)));
const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

export const ITEMS: Item[] = source.items.map((row) => {
  const [id, dept, cls, brand, pack, supplier, lead, country, forecastText, actualText, promotion, asp, pog] = row;
  const forecast = parseNumbers(forecastText);
  const actual = parseNumbers(actualText);
  let level: number | null = null;
  let squaredError = 0;
  let observations = 0;
  const standIn = actual.map((value) => {
    if (value == null) return null;
    if (level == null) {
      level = value;
      return null;
    }
    const prediction = level;
    squaredError += (prediction - value) ** 2;
    observations += 1;
    level = 0.25 * value + 0.75 * level;
    return prediction;
  });
  return {
    id,
    dept,
    cls,
    brand,
    pack,
    supplier,
    lead,
    country,
    forecast,
    actual,
    promotion,
    asp,
    pog,
    standIn,
    weekly: Math.max(0, level ?? 0),
    rmse: observations ? Math.sqrt(squaredError / observations) : 0,
    annualSales: sum(actual.map((value) => value ?? 0)),
    rule: source.rules[id],
  };
});

export const ITEM_BY_ID = new Map(ITEMS.map((item) => [item.id, item]));
export const SUPPLIERS = [...new Set(ITEMS.map((item) => item.supplier))].sort();
export const RULE_SUPPLIERS = [
  ...new Set(Object.values(source.rules).map((rule) => rule.sup)),
]
  .filter((supplier) => ITEMS.some((item) => item.supplier === supplier))
  .sort();
export const ITEMS_WITHOUT_SALES = source.nosales;
export const ITEMS_WITH_MOQ_NO_SALES = source.nosales.flatMap((id) => {
  const rule = source.rules[id];
  return rule?.moq == null
    ? []
    : [{ id, supplier: rule.sup, moq: rule.moq }];
});

export function formatNumber(value: number | null | undefined) {
  return value == null || !Number.isFinite(value)
    ? "–"
    : Math.round(value).toLocaleString("en-US");
}

export function formatMoney(value: number | null | undefined) {
  return value == null ? "–" : `HK$ ${formatNumber(value)}`;
}

export function formatPercent(value: number | null) {
  return value == null ? "–" : `${value.toFixed(1)}%`;
}

export function getAccuracy(
  forecast: (number | null)[],
  actual: (number | null)[],
  from = 0,
) {
  let total = 0;
  let absoluteError = 0;
  let bias = 0;
  for (let week = from; week < 52; week += 1) {
    const prediction = forecast[week];
    const observed = actual[week];
    if (prediction == null || observed == null) continue;
    total += observed;
    absoluteError += Math.abs(prediction - observed);
    bias += prediction - observed;
  }
  return {
    total,
    absoluteError,
    bias,
    wape: total > 0 ? (absoluteError / total) * 100 : null,
    biasPercent: total > 0 ? (bias / total) * 100 : null,
  };
}

function hash(value: string) {
  return [...value].reduce(
    (result, character) => (result * 31 + character.charCodeAt(0)) >>> 0,
    7,
  );
}

export function calculateItem(
  item: Item,
  settings: PlanningSettings,
  stockData: Record<string, StockEntry>,
  arrivalsData: Record<string, Record<number, number>>,
  overrides: Record<string, Record<number, number>>,
  reviews: Record<string, number>,
): Calculation {
  const stockEntry = stockData[item.id];
  const hasStock = stockEntry != null || settings.sample;
  const stock =
    stockEntry?.stock ??
    (settings.sample
      ? item.id === "DGEHID"
        ? 100_000
        : Math.round(item.weekly * (2 + (hash(item.id) % 22)))
      : 0);
  const arrivals = arrivalsData[item.id] ?? (settings.sample && item.id === "DGEHID"
    ? { 2: 40_000, 5: 25_000, 6: 80_000, 8: 25_000 }
    : {});
  const leadWeeks = Math.round((item.lead / 7) * 10) / 10;
  const reviewWeeks = reviews[item.supplier] ?? 3;
  const calculatedSafetyWeeks =
    item.weekly > 0
      ? Math.ceil(
          (1.65 * item.rmse * Math.sqrt(leadWeeks + reviewWeeks)) / item.weekly,
        )
      : 0;
  const safetyWeeks = Math.max(calculatedSafetyWeeks, settings.min);
  const safetyUnits = safetyWeeks * item.weekly;
  const horizon = leadWeeks + reviewWeeks + (settings.once ? 0 : safetyWeeks);
  const weekCount = Math.max(30, Math.ceil(horizon) + 1);
  let inventory = stock;
  const weeks = Array.from({ length: weekCount }, (_, index) => {
    const demand = overrides[item.id]?.[index] ?? item.weekly;
    const arrival = arrivals[index + 1] ?? 0;
    const open = inventory;
    inventory = open + arrival - demand;
    return { week: index + 1, open, arrival, demand, close: inventory };
  });
  const isRisk = (week: WeekProjection) =>
    settings.rule === "fixed" ? week.close < 20_000 : week.close < safetyUnits;
  const riskWeek =
    hasStock && item.weekly > 0
      ? (weeks.find(isRisk)?.week ?? null)
      : null;
  const orderIn =
    riskWeek == null ? null : riskWeek - Math.ceil(leadWeeks) - 1;
  let demand = 0;
  for (let index = 0; index < Math.ceil(horizon); index += 1) {
    demand += weeks[index].demand * Math.min(1, horizon - index);
  }
  const arriving = sum(
    weeks
      .filter((week) => week.week <= Math.ceil(leadWeeks))
      .map((week) => week.arrival),
  );
  const raw = hasStock
    ? Math.max(0, demand + safetyUnits - stock - arriving)
    : null;
  const cases = hasStock ? Math.ceil(Math.round(raw ?? 0) / item.pack) : null;
  return {
    stock,
    hasStock,
    arrivals,
    leadWeeks,
    reviewWeeks,
    calculatedSafetyWeeks,
    safetyWeeks,
    safetyUnits,
    weeks,
    riskWeek,
    orderIn,
    horizon,
    demand,
    arriving,
    raw,
    cases,
  };
}

export function getItemStatus(calculation: Calculation): ItemStatus {
  if (!calculation.hasStock) return "Needs DC stock";
  if (calculation.orderIn != null && calculation.orderIn < 0) return "Late order";
  if (calculation.orderIn != null && calculation.orderIn <= 1) return "Shortage risk";
  if (
    calculation.orderIn != null &&
    calculation.orderIn <= calculation.reviewWeeks
  ) {
    return "Order now";
  }
  if (
    calculation.orderIn != null &&
    calculation.orderIn <= 2 * calculation.reviewWeeks
  ) {
    return "Watch";
  }
  return "Healthy";
}

export function getOrderDate(calculation: Calculation) {
  if (!calculation.hasStock) return "–";
  if (calculation.orderIn == null) return "No risk soon";
  if (calculation.orderIn < 0) return `Overdue ${-calculation.orderIn} wk`;
  if (calculation.orderIn === 0) return "This week";
  return `In ${calculation.orderIn} wk`;
}

export function buildSupplierPlans(
  items: Item[],
  supplier: string,
  settings: PlanningSettings,
  stockData: Record<string, StockEntry>,
  arrivalsData: Record<string, Record<number, number>>,
  overrides: Record<string, Record<number, number>>,
  reviews: Record<string, number>,
) {
  const rows: SupplierOrderRow[] = items
    .filter((item) => item.supplier === supplier && item.rule)
    .map((item) => {
      const rule = item.rule!;
      const calculation = calculateItem(
        item,
        settings,
        stockData,
        arrivalsData,
        overrides,
        reviews,
      );
      const unit = rule.unit || 1;
      let cases =
        calculation.cases == null
          ? null
          : Math.ceil(calculation.cases / unit) * unit;
      if (cases && rule.moq) cases = Math.max(cases, Math.ceil(rule.moq / unit) * unit);
      return {
        item,
        calculation,
        rule,
        unit,
        needed: calculation.cases,
        cases,
      };
    });

  const fill = (
    candidates: SupplierOrderRow[],
    done: () => boolean,
    fits: (row: SupplierOrderRow) => boolean,
  ) => {
    for (let count = 0; count < 20_000 && !done(); count += 1) {
      let best: SupplierOrderRow | undefined;
      for (const row of candidates) {
        if (
          row.cases != null &&
          row.item.weekly > 0 &&
          fits(row) &&
          (!best ||
            (row.calculation.stock +
              row.calculation.arriving +
              row.cases * row.item.pack) /
              row.item.weekly <
              (best.calculation.stock +
                best.calculation.arriving +
                (best.cases ?? 0) * best.item.pack) /
                best.item.weekly)
        ) {
          best = row;
        }
      }
      if (!best || best.cases == null) break;
      best.cases += best.unit;
    }
  };

  const groups: ContainerGroup[] = [];
  const groupNames = [
    ...new Set(rows.filter((row) => row.rule.share).map((row) => row.rule.group ?? "")),
  ];
  for (const name of groupNames) {
    const groupRows = rows.filter(
      (row) => row.rule.share && (row.rule.group ?? "") === name,
    );
    const usage = () =>
      groupRows.reduce(
        (total, row) => total + (row.cases ?? 0) * (row.rule.share ?? 0),
        0,
      );
    const needed = usage();
    const containers = needed > 0 ? Math.ceil(needed - 1e-9) : 0;
    if (containers) {
      fill(
        groupRows,
        () => false,
        (row) => usage() + row.unit * (row.rule.share ?? 0) <= containers + 1e-9,
      );
    }
    groups.push({ name, needed, containers, rows: groupRows });
  }

  const brands = [
    ...new Set(
      rows
        .filter((row) => row.cases != null && (row.rule.bmoq || row.rule.bmov))
        .map((row) => row.item.brand),
    ),
  ];
  for (const brand of brands) {
    const brandRows = rows.filter(
      (row) =>
        row.item.brand === brand &&
        row.cases != null &&
        (row.rule.bmoq || row.rule.bmov),
    );
    if (!brandRows.some((row) => (row.cases ?? 0) > 0)) continue;
    const minimumCases = Math.max(...brandRows.map((row) => row.rule.bmoq ?? 0));
    const minimumValue = Math.max(...brandRows.map((row) => row.rule.bmov ?? 0));
    fill(
      brandRows,
      () =>
        brandRows.reduce((total, row) => total + (row.cases ?? 0), 0) >=
          minimumCases &&
        (!minimumValue ||
          brandRows.reduce(
            (total, row) =>
              total + (row.cases ?? 0) * (row.rule.wac ?? 0),
            0,
          ) >= minimumValue),
      () => true,
    );
  }

  return { rows, groups };
}

export function getDecisionStatus(decision: Decision | undefined) {
  if (!decision) return "Open";
  return decision.diff ? `Changed to ${formatNumber(decision.final)}` : "Accepted";
}
