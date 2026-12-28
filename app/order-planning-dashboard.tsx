"use client";

import {
  ArrowLeft,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChartNoAxesCombined,
  Check,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Package,
  RotateCcw,
  Settings,
  Truck,
  Upload,
} from "lucide-react";
import {
  useEffect,
  useMemo,
  useState,
  type ChangeEvent,
  type ReactNode,
} from "react";
import {
  buildSupplierPlans,
  calculateItem,
  DEFAULT_SETTINGS,
  formatMoney,
  formatNumber,
  formatPercent,
  getAccuracy,
  getDecisionStatus,
  getItemStatus,
  getOrderDate,
  ITEMS,
  ITEMS_WITH_MOQ_NO_SALES,
  ITEMS_WITHOUT_SALES,
  ITEM_BY_ID,
  RULE_SUPPLIERS,
  SUPPLIERS,
  type Calculation,
  type Decision,
  type Item,
  type ItemStatus,
  type PlanningSettings,
  type StockEntry,
} from "@/lib/order-planning";

type View = "queue" | "item" | "supplier" | "accuracy" | "settings";
type Filters = {
  status: string;
  supplier: string;
  dept: string;
  cls: string;
  query: string;
};
type QueueSortKey =
  | "item"
  | "supplier"
  | "moq"
  | "department"
  | "status"
  | "forecast"
  | "sales"
  | "wape"
  | "orderBy"
  | "quantity"
  | "decision";
type QueueSort = { key: QueueSortKey; direction: "asc" | "desc" };
type StoredData = {
  settings: PlanningSettings;
  decisions: Record<string, Decision>;
  log: Decision[];
  overrides: Record<string, Record<number, number>>;
  reviews: Record<string, number>;
  stock: Record<string, StockEntry>;
  arrivals: Record<string, Record<number, number>>;
};

const STORAGE_KEYS: Record<keyof StoredData, string> = {
  settings: "cfg",
  decisions: "dec",
  log: "log",
  overrides: "ovr",
  reviews: "rev",
  stock: "up",
  arrivals: "po",
};
const DEFAULT_FILTERS: Filters = {
  status: "All",
  supplier: "All",
  dept: "All",
  cls: "All",
  query: "",
};
const STATUS_OPTIONS: ItemStatus[] = [
  "Late order",
  "Shortage risk",
  "Order now",
  "Watch",
  "Healthy",
  "Needs DC stock",
];
const NAV_ITEMS: { id: View; label: string; icon: typeof ClipboardList }[] = [
  { id: "queue", label: "Item Manager", icon: ClipboardList },
  { id: "supplier", label: "Supplier order", icon: Truck },
  { id: "accuracy", label: "Forecast accuracy", icon: ChartNoAxesCombined },
  { id: "settings", label: "Settings and data", icon: Settings },
];

function readStored<T>(key: string, fallback: T): T {
  try {
    const stored = window.localStorage.getItem(`op2_${key}`);
    return stored ? (JSON.parse(stored) as T) : fallback;
  } catch (error) {
    console.error(`Could not read saved dashboard data (${key}).`, error);
    return fallback;
  }
}

function writeStored(key: string, value: unknown) {
  try {
    window.localStorage.setItem(`op2_${key}`, JSON.stringify(value));
    return true;
  } catch (error) {
    console.error(`Could not save dashboard data (${key}).`, error);
    return false;
  }
}

function compareQueueValues(
  left: string | number | null,
  right: string | number | null,
  direction: QueueSort["direction"],
) {
  if (left == null || right == null) {
    if (left == null && right == null) return 0;
    return left == null ? 1 : -1;
  }
  const comparison =
    typeof left === "number" && typeof right === "number"
      ? left - right
      : String(left).localeCompare(String(right), undefined, {
          numeric: true,
          sensitivity: "base",
        });
  return direction === "asc" ? comparison : -comparison;
}

function Badge({ status }: { status: ItemStatus | "Out of stock" | "Below limit" }) {
  const styles: Record<string, string> = {
    "Needs DC stock": "status-muted",
    "Late order": "status-bad",
    "Shortage risk": "status-bad",
    "Order now": "status-warn",
    Watch: "status-warn",
    Healthy: "status-good",
    "Out of stock": "status-bad",
    "Below limit": "status-bad",
  };
  const symbols: Record<string, string> = {
    "Needs DC stock": "?",
    "Late order": "◷",
    "Shortage risk": "▲",
    "Order now": "●",
    Watch: "○",
    Healthy: "✓",
    "Out of stock": "✕",
    "Below limit": "▲",
  };
  return (
    <span className={`status ${styles[status]}`}>
      {symbols[status]} {status}
    </span>
  );
}

function Card({
  title,
  children,
  className = "",
}: {
  title: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`dashboard-card ${className}`}>
      <h2>{title}</h2>
      {children}
    </section>
  );
}

function Table({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={`table-scroll ${className}`}>
      <table className="planning-table">{children}</table>
    </div>
  );
}

function MetricTile({
  value,
  label,
  active = false,
  onClick,
}: {
  value: ReactNode;
  label: ReactNode;
  active?: boolean;
  onClick?: () => void;
}) {
  const content = (
    <>
      <strong>{value}</strong>
      <span>{label}</span>
    </>
  );
  return onClick ? (
    <button
      type="button"
      className={`metric-tile${active ? " metric-tile-active" : ""}`}
      onClick={onClick}
    >
      {content}
    </button>
  ) : (
    <div className="metric-tile">{content}</div>
  );
}

function NumberField({
  value,
  onChange,
  label,
  min = 0,
  step = 1,
  className = "",
  disabled = false,
}: {
  value: number | string;
  onChange: (value: string) => void;
  label?: string;
  min?: number;
  step?: number;
  className?: string;
  disabled?: boolean;
}) {
  return (
    <input
      className={`number-field ${className}`}
      type="number"
      min={min}
      step={step}
      aria-label={label}
      value={value}
      disabled={disabled}
      onChange={(event) => onChange(event.target.value)}
    />
  );
}

function Chart({
  item,
  calculation,
  hasOverrides,
}: {
  item: Item;
  calculation: Calculation;
  hasOverrides: boolean;
}) {
  const width = 900;
  const height = 360;
  const left = 52;
  const right = 8;
  const top = 10;
  const bottom = 24;
  const actual = item.actual;
  const forecasts = item.forecast;
  const future = calculation.weeks.slice(0, 13).map((week) => week.demand);
  const aiForecast = Array<number>(13).fill(0);
  const safetyStock = Array<number>(13).fill(calculation.safetyUnits);
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const chartSeries: { label: string; color: string; values: (number | null)[] }[] = [
    { label: "Actual sales", color: "#17a777", values: actual },
    { label: "Current forecast", color: "#2874c9", values: forecasts },
    {
      label: "AI Forecast Qty",
      color: "#8250df",
      values: [...Array<number | null>(52).fill(null), ...aiForecast],
    },
    {
      label: "Safety stock level",
      color: "#b45309",
      values: [...Array<number | null>(52).fill(null), ...safetyStock],
    },
  ];
  if (hasOverrides) {
    chartSeries.push({
      label: "Your forecast",
      color: "#182033",
      values: [...Array<number | null>(52).fill(null), ...future],
    });
  }
  const max =
    Math.max(
      1,
      ...actual.map((value) => value ?? 0),
      ...forecasts.map((value) => value ?? 0),
      calculation.safetyUnits,
      ...future,
    ) * 1.08;
  const x = (index: number) =>
    left + (index * (width - left - right)) / 64;
  const weekWidth = (width - left - right) / 64;
  const y = (value: number) =>
    top + (height - top - bottom) * (1 - Math.max(0, value) / max);
  const path = (values: (number | null)[], startAt = 0) =>
    values.reduce((result, value, index) => {
      if (value == null) return result;
      const previous = values[index - 1];
      return `${result}${result && previous != null ? "L" : "M"}${x(index + startAt).toFixed(1)} ${y(value).toFixed(1)}`;
    }, "");
  const levels = [0, 0.25, 0.5, 0.75, 1];
  const labels = [0, 12, 25, 38, 51, 64];
  const tooltipWidth = 184;
  const tooltipHeight = 28 + chartSeries.length * 17;
  const hoveredX = hoveredIndex == null ? null : x(hoveredIndex);
  const tooltipX =
    hoveredX == null
      ? 0
      : hoveredX + tooltipWidth > width - right
        ? hoveredX - tooltipWidth - 12
        : hoveredX + 12;
  const tooltipY = top + 8;
  const hoveredWeek = hoveredIndex == null
    ? ""
    : hoveredIndex < 52
      ? `Week ${hoveredIndex + 1}`
      : `Future week ${hoveredIndex - 51}`;

  return (
    <>
      <div className="chart-legend">
        <span><i className="legend-actual" />Actual sales</span>
        <span><i className="legend-current" />Current forecast</span>
        <span><i className="legend-ai-forecast" />AI Forecast Qty</span>
        <span><i className="legend-safety-stock" />Safety stock level</span>
        {hasOverrides && <span><i className="legend-override" />Your forecast</span>}
        <span><i className="legend-promo" />Promotion week</span>
      </div>
        <svg
          className="forecast-chart"
          viewBox={`0 0 ${width} ${height}`}
          role="img"
          aria-label="Weekly sales and forecasts"
        >
          <rect
            x={x(51.5)}
            y={top}
            width={width - right - x(51.5)}
            height={height - top - bottom}
            className="chart-future"
          />
          {levels.map((level) => (
            <g key={level}>
              <line x1={left} x2={width - right} y1={y(max * level)} y2={y(max * level)} className="chart-grid" />
              <text
                x={left - 6}
                y={y(max * level) + 4}
                textAnchor="end"
                className="chart-label"
              >
                {formatNumber(max > 5000 ? (max * level) / 1000 : max * level)}
                {max > 5000 ? "k" : ""}
              </text>
            </g>
          ))}
          {[...item.promotion.slice(0, 52)].map((promoted, index) =>
            promoted === "1" ? (
              <rect
                key={index}
                x={Math.max(left, x(index) - weekWidth / 2)}
                y={top}
                width={
                  Math.min(width - right, x(index) + weekWidth / 2) -
                  Math.max(left, x(index) - weekWidth / 2)
                }
                height={height - top - bottom}
                className="chart-promo"
              />
            ) : null,
          )}
          {labels.map((index) => (
            <text
              key={index}
              x={x(index)}
              y={height - 6}
              textAnchor="middle"
              className="chart-label"
            >
              {index < 52 ? `W${index + 1}` : `+${index - 51}`}
            </text>
          ))}
          <path d={path(actual)} className="chart-line chart-line-actual" />
          <path d={path(forecasts)} className="chart-line chart-line-current" />
          <path d={path(aiForecast, 52)} className="chart-line chart-line-ai-forecast" />
          <path d={path(safetyStock, 52)} className="chart-line chart-line-safety-stock" />
          {hasOverrides && (
            <path d={path(future, 52)} className="chart-line chart-line-override" />
          )}
          {hoveredIndex != null && hoveredX != null && (
            <>
              <line
                x1={hoveredX}
                x2={hoveredX}
                y1={top}
                y2={height - bottom}
                className="chart-crosshair"
              />
              {chartSeries.map((series) => {
                const value = series.values[hoveredIndex];
                return value == null ? null : (
                  <circle
                    key={series.label}
                    cx={hoveredX}
                    cy={y(value)}
                    r="3.5"
                    fill={series.color}
                    className="chart-hover-point"
                  />
                );
              })}
            </>
          )}
          <rect
            x={left}
            y={top}
            width={width - left - right}
            height={height - top - bottom}
            className="chart-hover-target"
            onPointerMove={(event) => {
              const svg = event.currentTarget.ownerSVGElement;
              if (!svg) return;
              const bounds = svg.getBoundingClientRect();
              const chartX = ((event.clientX - bounds.left) / bounds.width) * width;
              const index = Math.round(((chartX - left) / (width - left - right)) * 64);
              setHoveredIndex(Math.max(0, Math.min(64, index)));
            }}
            onPointerLeave={() => setHoveredIndex(null)}
          />
          {hoveredIndex != null && (
            <g
              className="chart-hover-tooltip"
              role="tooltip"
              aria-label={`${hoveredWeek}: ${chartSeries
                .map((series) => `${series.label} ${formatNumber(series.values[hoveredIndex] ?? null)}`)
                .join(", ")}`}
            >
            <rect
              x={tooltipX}
              y={tooltipY}
              width={tooltipWidth}
              height={tooltipHeight}
              rx="5"
            />
            <text x={tooltipX + 9} y={tooltipY + 16} className="chart-tooltip-title">
              {hoveredWeek}
            </text>
            {chartSeries.map((series, index) => (
              <g key={series.label}>
                <circle
                  cx={tooltipX + 12}
                  cy={tooltipY + 29 + index * 17}
                  r="3"
                  fill={series.color}
                />
                <text
                  x={tooltipX + 20}
                  y={tooltipY + 33 + index * 17}
                  className="chart-tooltip-label"
                >
                  {series.label}
                </text>
                <text
                  x={tooltipX + tooltipWidth - 9}
                  y={tooltipY + 33 + index * 17}
                  textAnchor="end"
                  className="chart-tooltip-value"
                >
                  {formatNumber(series.values[hoveredIndex] ?? null)}
                </text>
              </g>
            ))}
            </g>
          )}
        </svg>
    </>
  );
}

export default function OrderPlanningDashboard() {
  const [view, setView] = useState<View>("queue");
  const [currentId, setCurrentId] = useState("DGEHID");
  const [filters, setFilters] = useState<Filters>(DEFAULT_FILTERS);
  const [queueSort, setQueueSort] = useState<QueueSort | null>(null);
  const [page, setPage] = useState(0);
  const [supplier, setSupplier] = useState(RULE_SUPPLIERS[0] ?? "");
  const [selectedOrigins, setSelectedOrigins] = useState<string[] | null>(null);
  const [settings, setSettings] = useState<PlanningSettings>(DEFAULT_SETTINGS);
  const [decisions, setDecisions] = useState<Record<string, Decision>>({});
  const [log, setLog] = useState<Decision[]>([]);
  const [overrides, setOverrides] = useState<Record<string, Record<number, number>>>({});
  const [reviews, setReviews] = useState<Record<string, number>>({});
  const [stock, setStock] = useState<Record<string, StockEntry>>({});
  const [arrivals, setArrivals] = useState<Record<string, Record<number, number>>>({});
  const [supplierEdits, setSupplierEdits] = useState<Record<string, number>>({});
  const [containerCounts, setContainerCounts] = useState<Record<string, number>>({});
  const [finalQuantity, setFinalQuantity] = useState<string | null>(null);
  const [decisionReason, setDecisionReason] = useState("");
  const [notice, setNotice] = useState("");
  const [booted, setBooted] = useState(false);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      setSettings(readStored(STORAGE_KEYS.settings, DEFAULT_SETTINGS));
      setDecisions(readStored(STORAGE_KEYS.decisions, {}));
      setLog(readStored(STORAGE_KEYS.log, []));
      setOverrides(readStored(STORAGE_KEYS.overrides, {}));
      setReviews(readStored(STORAGE_KEYS.reviews, {}));
      setStock(readStored(STORAGE_KEYS.stock, {}));
      setArrivals(readStored(STORAGE_KEYS.arrivals, {}));
      setBooted(true);
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  const calculations = useMemo(
    () =>
      new Map(
        ITEMS.map((item) => [
          item.id,
          calculateItem(item, settings, stock, arrivals, overrides, reviews),
        ]),
      ),
    [settings, stock, arrivals, overrides, reviews],
  );
  const supplierPlans = useMemo(
    () =>
      new Map(
        RULE_SUPPLIERS.map((name) => [
          name,
          buildSupplierPlans(
            ITEMS,
            name,
            settings,
            stock,
            arrivals,
            overrides,
            reviews,
          ),
        ]),
      ),
    [settings, stock, arrivals, overrides, reviews],
  );
  const plannedCases = useMemo(() => {
    const cases = new Map<string, number | null>();
    supplierPlans.forEach((plan) =>
      plan.rows.forEach((row) => cases.set(row.item.id, row.cases)),
    );
    return cases;
  }, [supplierPlans]);
  const getAiQuantity = (item: Item) =>
    plannedCases.get(item.id) ?? calculations.get(item.id)?.cases ?? null;

  const persist = (key: keyof StoredData, value: StoredData[keyof StoredData]) => {
    if (!writeStored(STORAGE_KEYS[key], value)) {
      setNotice("This change is visible now but could not be saved in this browser.");
    }
  };
  const setSettingsAndSave = (next: PlanningSettings) => {
    setSettings(next);
    persist("settings", next);
    setDecisions({});
    persist("decisions", {});
  };
  const navigate = (next: View) => {
    setView(next);
    setNotice("");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const openItem = (id: string) => {
    if (!ITEM_BY_ID.has(id)) return;
    setCurrentId(id);
    setFinalQuantity(null);
    setDecisionReason("");
    navigate("item");
  };
  const addDecision = (item: Item, ai: number, final: number, reason: string) => {
    const decision: Decision = {
      time: new Date().toLocaleString(),
      item: item.id,
      ai,
      final,
      diff: final - ai,
      reason,
    };
    const nextDecisions = { ...decisions, [item.id]: decision };
    const nextLog = [decision, ...log];
    setDecisions(nextDecisions);
    setLog(nextLog);
    persist("decisions", nextDecisions);
    persist("log", nextLog);
    setNotice("Saved to the decision log in this browser. Nothing was sent to an ERP.");
  };

  const queueRows = useMemo(() => {
    const query = filters.query.trim().toLowerCase();
    const rows = ITEMS.map((item) => {
      const calculation = calculations.get(item.id)!;
      return {
        item,
        calculation,
        status: getItemStatus(calculation),
        wape: getAccuracy(item.forecast, item.actual).wape,
      };
    })
      .filter(
        ({ item, status }) =>
          (filters.status === "All" || status === filters.status) &&
          (filters.supplier === "All" || item.supplier === filters.supplier) &&
          (filters.dept === "All" || item.dept === filters.dept) &&
          (filters.cls === "All" || item.cls === filters.cls) &&
          (!query ||
            `${item.id} ${item.supplier}`.toLowerCase().includes(query)),
      );
    if (queueSort) {
      const { key, direction } = queueSort;
      rows.sort((a, b) => {
        let left: string | number | null;
        let right: string | number | null;
        switch (key) {
          case "item":
            left = a.item.id;
            right = b.item.id;
            break;
          case "supplier":
            left = a.item.supplier;
            right = b.item.supplier;
            break;
          case "moq":
            left = a.item.rule?.moq ?? a.item.rule?.bmoq ?? null;
            right = b.item.rule?.moq ?? b.item.rule?.bmoq ?? null;
            break;
          case "department":
            left = a.item.dept;
            right = b.item.dept;
            break;
          case "status":
            left = STATUS_OPTIONS.indexOf(a.status);
            right = STATUS_OPTIONS.indexOf(b.status);
            break;
          case "forecast":
            left = a.item.weekly;
            right = b.item.weekly;
            break;
          case "sales":
            left = a.item.annualSales;
            right = b.item.annualSales;
            break;
          case "wape":
            left = a.wape;
            right = b.wape;
            break;
          case "orderBy":
            left = a.calculation.orderIn;
            right = b.calculation.orderIn;
            break;
          case "quantity":
            left = plannedCases.get(a.item.id) ?? a.calculation.cases ?? null;
            right = plannedCases.get(b.item.id) ?? b.calculation.cases ?? null;
            break;
          case "decision":
            left = getDecisionStatus(decisions[a.item.id]);
            right = getDecisionStatus(decisions[b.item.id]);
            break;
        }
        return compareQueueValues(left, right, direction);
      });
    } else {
      rows.sort(
        (a, b) =>
          STATUS_OPTIONS.indexOf(a.status) - STATUS_OPTIONS.indexOf(b.status) ||
          (a.calculation.orderIn ?? 999) - (b.calculation.orderIn ?? 999) ||
          b.item.annualSales - a.item.annualSales,
      );
    }
    return rows;
  }, [filters, calculations, queueSort, plannedCases, decisions]);

  const currentItem = ITEM_BY_ID.get(currentId) ?? ITEMS[0];
  const currentCalculation = calculations.get(currentItem.id)!;
  const currentStatus = getItemStatus(currentCalculation);
  const currentQuantity = getAiQuantity(currentItem);
  const pages = Math.max(1, Math.ceil(queueRows.length / 50));
  const visibleRows = queueRows.slice(page * 50, page * 50 + 50);
  const currentSupplierPlan = supplierPlans.get(supplier) ?? { rows: [], groups: [] };
  const toggleQueueSort = (key: QueueSortKey) => {
    setQueueSort((current) =>
      current?.key === key
        ? { key, direction: current.direction === "asc" ? "desc" : "asc" }
        : { key, direction: "asc" },
    );
    setPage(0);
  };
  const queueSortHeader = (key: QueueSortKey, label: string, alignLeft = false) => {
    const direction = queueSort?.key === key ? queueSort.direction : null;
    const SortIcon =
      direction === "asc" ? ArrowUp : direction === "desc" ? ArrowDown : ArrowUpDown;
    return (
      <th
        key={key}
        className={alignLeft ? "align-left" : undefined}
        aria-sort={
          direction === "asc"
            ? "ascending"
            : direction === "desc"
              ? "descending"
              : "none"
        }
      >
        <button
          type="button"
          className="table-sort-button"
          onClick={() => toggleQueueSort(key)}
          aria-label={`Sort by ${label}${direction === "asc" ? " descending" : " ascending"}`}
        >
          {label}
          <SortIcon size={12} aria-hidden="true" />
        </button>
      </th>
    );
  };
  const itemCountByStatus = useMemo(
    () =>
      ITEMS.reduce<Record<string, number>>((counts, item) => {
        const status = getItemStatus(calculations.get(item.id)!);
        counts[status] = (counts[status] ?? 0) + 1;
        return counts;
      }, {}),
    [calculations],
  );
  const accuracy = useMemo(() => {
    const total = {
      current: { actual: 0, error: 0, bias: 0 },
      standIn: { actual: 0, error: 0, bias: 0 },
    };
    const byDepartment = new Map<
      string,
      { current: typeof total.current; standIn: typeof total.standIn }
    >();
    const rows = ITEMS.map((item) => {
      const currentForecast = item.forecast.map((value, index) =>
        item.standIn[index] == null ? null : value,
      );
      const current = getAccuracy(currentForecast, item.actual);
      const standIn = getAccuracy(
        item.standIn,
        item.actual.map((value, index) =>
          currentForecast[index] == null ? null : value,
        ),
      );
      const department = byDepartment.get(item.dept) ?? {
        current: { actual: 0, error: 0, bias: 0 },
        standIn: { actual: 0, error: 0, bias: 0 },
      };
      for (const [result, aggregate] of [
        [current, department.current],
        [standIn, department.standIn],
      ] as const) {
        aggregate.actual += result.total;
        aggregate.error += result.absoluteError;
        aggregate.bias += result.bias;
      }
      byDepartment.set(item.dept, department);
      for (const [result, aggregate] of [
        [current, total.current],
        [standIn, total.standIn],
      ] as const) {
        aggregate.actual += result.total;
        aggregate.error += result.absoluteError;
        aggregate.bias += result.bias;
      }
      return { item, current, standIn, absoluteError: current.absoluteError };
    }).sort((a, b) => b.absoluteError - a.absoluteError);
    const summary = (value: typeof total.current) => ({
      wape: value.actual ? (value.error / value.actual) * 100 : null,
      bias: value.actual ? (value.bias / value.actual) * 100 : null,
    });
    return {
      current: summary(total.current),
      standIn: summary(total.standIn),
      departments: [...byDepartment.entries()].sort(([a], [b]) => a.localeCompare(b)),
      worstItems: rows.slice(0, 25).map((row) => ({
        ...row,
        currentWape: row.current.wape,
        standInWape: row.standIn.wape,
        currentBias: row.current.biasPercent,
      })),
    };
  }, []);

  const updateStock = (field: "stock" | "wac", value: string) => {
    const previous = stock[currentItem.id] ?? {
      stock: currentCalculation.stock,
      wac: currentItem.rule?.wac ?? null,
    };
    if (field === "stock" && value === "") {
      const next = { ...stock };
      delete next[currentItem.id];
      setStock(next);
      persist("stock", next);
      const updated = { ...decisions };
      delete updated[currentItem.id];
      setDecisions(updated);
      persist("decisions", updated);
      return;
    }
    const parsed = Number(value);
    if (!Number.isFinite(parsed) || parsed < 0) return;
    const nextEntry: StockEntry = previous
      ? {
          stock: field === "stock" ? parsed : previous.stock,
          wac: field === "wac" ? (value === "" ? null : parsed) : previous.wac,
        }
      : { stock: field === "stock" ? parsed : 0, wac: field === "wac" ? parsed : null };
    const next = { ...stock, [currentItem.id]: nextEntry };
    setStock(next);
    persist("stock", next);
    const updated = { ...decisions };
    delete updated[currentItem.id];
    setDecisions(updated);
    persist("decisions", updated);
  };

  const changeArrival = (week: number, value: string) => {
    const itemArrivals = {
      ...(arrivals[currentItem.id] ?? currentCalculation.arrivals),
    };
    if (value === "") delete itemArrivals[week];
    else {
      const parsed = Number(value);
      if (!Number.isFinite(parsed) || parsed < 0) return;
      itemArrivals[week] = parsed;
    }
    const next = { ...arrivals, [currentItem.id]: itemArrivals };
    setArrivals(next);
    persist("arrivals", next);
    const updated = { ...decisions };
    delete updated[currentItem.id];
    setDecisions(updated);
    persist("decisions", updated);
  };

  const changeOverride = (week: number, value: string) => {
    const itemOverrides = { ...(overrides[currentItem.id] ?? {}) };
    if (value === "") delete itemOverrides[week];
    else {
      const parsed = Number(value);
      if (!Number.isFinite(parsed) || parsed < 0) return;
      itemOverrides[week] = parsed;
    }
    const next = { ...overrides, [currentItem.id]: itemOverrides };
    setOverrides(next);
    persist("overrides", next);
    setDecisions((current) => {
      const updated = { ...current };
      delete updated[currentItem.id];
      persist("decisions", updated);
      return updated;
    });
  };

  const saveItemDecision = (acceptAi: boolean) => {
    const ai = currentQuantity;
    if (ai == null) {
      setNotice("Enter the DC stock level before saving a decision.");
      return;
    }
    const final = acceptAi
      ? ai
      : Number(finalQuantity ?? decisions[currentItem.id]?.final ?? ai);
    const reason = decisionReason.trim();
    if (!Number.isInteger(final) || final < 0) {
      setNotice("Enter a whole number of cases, 0 or more.");
      return;
    }
    if (final !== ai && !reason) {
      setNotice("Add a reason for changing the AI quantity.");
      return;
    }
    if (final !== ai && currentItem.rule) {
      setNotice("This item has supplier rules. Change its quantity on the Supplier order screen.");
      setSupplier(currentItem.supplier);
      return;
    }
    addDecision(currentItem, ai, final, final === ai ? "" : reason);
  };

  const updateSupplierEdit = (itemId: string, value: string) => {
    if (value === "") {
      const next = { ...supplierEdits };
      delete next[itemId];
      setSupplierEdits(next);
      return;
    }
    const parsed = Number(value);
    if (!Number.isFinite(parsed) || parsed < 0) return;
    setSupplierEdits({ ...supplierEdits, [itemId]: Math.round(parsed) });
  };

  const acceptSupplierOrder = () => {
    const rows = currentSupplierPlan.rows.filter((row) => row.cases != null);
    const planned = new Map(
      rows.map((row) => [
        row.item.id,
        supplierEdits[row.item.id] ?? row.cases ?? 0,
      ]),
    );
    for (const row of rows) {
      const quantity = planned.get(row.item.id) ?? 0;
      if (quantity % row.unit !== 0) {
        setNotice(`${row.item.id}: quantity must follow its order multiple of ${row.unit}.`);
        return;
      }
      if (row.rule.moq && quantity > 0 && quantity < row.rule.moq) {
        setNotice(`${row.item.id}: quantity is below its MOQ of ${row.rule.moq}.`);
        return;
      }
    }
    for (const group of currentSupplierPlan.groups) {
      const groupKey = `${supplier}|${group.name}`;
      const containers = containerCounts[groupKey] ?? group.containers;
      const used = group.rows.reduce(
        (total, row) =>
          total +
          (planned.get(row.item.id) ?? 0) * (row.rule.share ?? 0),
        0,
      );
      if (used > containers + 1e-9) {
        setNotice(`${group.name || "Container group"} is over capacity. Add a container or reduce planned cases.`);
        return;
      }
    }
    const reason = window.prompt("Reason for changing quantities (leave blank if unchanged)") ?? "";
    const changed = rows.some(
      (row) => (planned.get(row.item.id) ?? 0) !== row.cases,
    );
    if (changed && !reason.trim()) {
      setNotice("Add a reason for the supplier order quantity changes.");
      return;
    }
    const decisionsToAdd = rows.map((row): Decision => {
      const final = planned.get(row.item.id) ?? 0;
      return {
        time: new Date().toLocaleString(),
        item: row.item.id,
        ai: row.cases ?? 0,
        final,
        diff: final - (row.cases ?? 0),
        reason: final === row.cases ? "" : reason.trim(),
      };
    });
    const nextDecisions = { ...decisions };
    decisionsToAdd.forEach((decision) => {
      nextDecisions[decision.item] = decision;
    });
    const nextLog = [...decisionsToAdd, ...log];
    setDecisions(nextDecisions);
    setLog(nextLog);
    persist("decisions", nextDecisions);
    persist("log", nextLog);
    setNotice("Supplier order saved to the decision log in this browser.");
    setSupplierEdits({});
  };

  const uploadCsv = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const kind = event.target.dataset.upload;
    const expected = kind === "stock" ? "item,dc_stock,wac" : "item,week,qty";
    try {
      const text = await file.text();
      const lines = text.trim().split(/\r?\n/);
      const header = lines[0]?.replace(/[\s\uFEFF]/g, "").toLowerCase();
      if (header !== expected) {
        setNotice(`CSV header must be: ${expected}`);
        return;
      }
      const nextStock = { ...stock };
      const nextArrivals = { ...arrivals };
      let accepted = 0;
      let skipped = 0;
      for (const line of lines.slice(1)) {
        const [rawId, first, second] = line.split(",").map((part) => part.trim());
        const id = rawId.toUpperCase();
        if (!ITEM_BY_ID.has(id)) {
          skipped += 1;
          continue;
        }
        if (kind === "stock") {
          const value = Number(first);
          const wac = second === "" ? null : Number(second);
          if (first === "" || !Number.isFinite(value) || value < 0 || (wac != null && (!Number.isFinite(wac) || wac < 0))) {
            skipped += 1;
            continue;
          }
          nextStock[id] = { stock: value, wac };
        } else {
          const week = Number(first);
          const quantity = Number(second);
          if (!Number.isInteger(week) || week < 1 || !Number.isFinite(quantity) || quantity < 0) {
            skipped += 1;
            continue;
          }
          nextArrivals[id] = { ...(nextArrivals[id] ?? {}), [week]: quantity };
        }
        accepted += 1;
      }
      if (kind === "stock") {
        setStock(nextStock);
        persist("stock", nextStock);
      } else {
        setArrivals(nextArrivals);
        persist("arrivals", nextArrivals);
      }
      setNotice(`${accepted} row(s) loaded, ${skipped} skipped.`);
    } catch (error) {
      console.error("Could not read the selected CSV file.", error);
      setNotice("Could not read that CSV file. Check its encoding and try again.");
    } finally {
      event.target.value = "";
    }
  };

  const resetEverything = () => {
    const nextSettings = { ...DEFAULT_SETTINGS };
    setSettings(nextSettings);
    setDecisions({});
    setLog([]);
    setOverrides({});
    setReviews({});
    setStock({});
    setArrivals({});
    setSupplierEdits({});
    setContainerCounts({});
    for (const key of Object.values(STORAGE_KEYS)) {
      try {
        window.localStorage.removeItem(`op2_${key}`);
      } catch (error) {
        console.error(`Could not clear saved dashboard data (${key}).`, error);
      }
    }
    setNotice("Dashboard settings and saved data have been reset.");
  };

  const itemHeader = (title: string, description: string) => (
    <>
      <header className="view-heading">
        <div>
          <h1>{title}</h1>
          <p>{description}</p>
        </div>
      </header>
      <div className="source-note">
        Sales, forecasts, item details and supplier rules come from your workbook. It has <b>no DC stock or incoming orders</b>.{" "}
        {settings.sample ? (
          <b className="text-bad">Sample stock is ON: statuses and order quantities are not real.</b>
        ) : (
          "Enter or upload stock to get order quantities."
        )}{" "}
        <button
          className="button button-small"
          type="button"
          onClick={() => setSettingsAndSave({ ...settings, sample: !settings.sample })}
        >
          {settings.sample ? "Turn sample stock off" : "Try with sample stock"}
        </button>
      </div>
    </>
  );

  const moqRowsWithoutSales = ITEMS_WITH_MOQ_NO_SALES.filter(
    ({ id, supplier }) =>
      (filters.supplier === "All" || supplier === filters.supplier) &&
      (!filters.query.trim() ||
        `${id} ${supplier}`.toLowerCase().includes(filters.query.trim().toLowerCase())),
  );

  const renderQueue = () => (
    <>
      {itemHeader("Item Manager", "Most urgent first, then largest sellers. Select a row for item details.")}
      <div className="metric-grid queue-metrics">
        {STATUS_OPTIONS.map((status) => (
          <MetricTile
            key={status}
            value={formatNumber(itemCountByStatus[status] ?? 0)}
            label={status}
            active={filters.status === status}
            onClick={() => {
              setFilters({
                ...filters,
                status: filters.status === status ? "All" : status,
              });
              setPage(0);
            }}
          />
        ))}
      </div>
      <Card title="Items">
        <div className="filter-row">
          <label className="search-field">
            <span className="sr-only">Search item or supplier</span>
            <input
              value={filters.query}
              onChange={(event) => {
                setFilters({ ...filters, query: event.target.value });
                setPage(0);
              }}
              placeholder="Item or supplier code"
            />
          </label>
          <label>Status
            <select value={filters.status} onChange={(event) => { setFilters({ ...filters, status: event.target.value }); setPage(0); }}>
              <option>All</option>
              {STATUS_OPTIONS.map((status) => <option key={status}>{status}</option>)}
            </select>
          </label>
          <label>Supplier
            <select value={filters.supplier} onChange={(event) => { setFilters({ ...filters, supplier: event.target.value }); setPage(0); }}>
              <option>All</option>
              {SUPPLIERS.map((value) => <option key={value}>{value}</option>)}
            </select>
          </label>
          <label>Department
            <select value={filters.dept} onChange={(event) => { setFilters({ ...filters, dept: event.target.value, cls: "All" }); setPage(0); }}>
              <option>All</option>
              {[...new Set(ITEMS.map((item) => item.dept))].sort().map((value) => <option key={value}>{value}</option>)}
            </select>
          </label>
          <label>Class
            <select value={filters.cls} onChange={(event) => { setFilters({ ...filters, cls: event.target.value }); setPage(0); }}>
              <option>All</option>
              {[...new Set(ITEMS.filter((item) => filters.dept === "All" || item.dept === filters.dept).map((item) => item.cls))].sort().map((value) => <option key={value}>{value}</option>)}
            </select>
          </label>
          <button type="button" className="button" onClick={() => { setFilters(DEFAULT_FILTERS); setPage(0); }}>Clear filters</button>
        </div>
        <Table>
          <thead>
            <tr>
              {queueSortHeader("item", "Item", true)}
              {queueSortHeader("supplier", "Supplier", true)}
              {queueSortHeader("moq", "MOQ (cases)")}
              {queueSortHeader("department", "Department", true)}
              {queueSortHeader("status", "Status", true)}
              {queueSortHeader("forecast", "Forecast / week")}
              {queueSortHeader("sales", "52-week sales")}
              {queueSortHeader("wape", "WAPE (current)")}
              {queueSortHeader("orderBy", "Order by")}
              {queueSortHeader("quantity", "AI Qty (cases)")}
              {queueSortHeader("decision", "Decision", true)}
            </tr>
          </thead>
          <tbody>
            {visibleRows.length ? visibleRows.map(({ item, calculation, status, wape }) => (
              <tr
                key={item.id}
                className="clickable-row"
                onClick={() => openItem(item.id)}
                onKeyDown={(event) => { if (event.key === "Enter") openItem(item.id); }}
                tabIndex={0}
              >
                <td className="align-left"><b>{item.id}</b></td>
                <td className="align-left">{item.supplier}</td>
                <td
                  title={
                    item.rule?.moq == null && item.rule?.bmoq != null
                      ? "Brand MOQ applies across the shared mix"
                      : undefined
                  }
                >
                  {formatNumber(item.rule?.moq ?? item.rule?.bmoq ?? null)}
                  {item.rule?.moq == null && item.rule?.bmoq != null && (
                    <span className="small muted"></span>
                  )}
                </td>
                <td className="align-left">{item.dept}</td>
                <td className="align-left"><Badge status={status} /></td>
                <td>{formatNumber(item.weekly)}</td>
                <td>{formatNumber(item.annualSales)}</td>
                <td>{formatPercent(wape)}</td>
                <td>{getOrderDate(calculation)}</td>
                <td>{formatNumber(getAiQuantity(item))}</td>
                <td className="align-left">{getDecisionStatus(decisions[item.id])}</td>
              </tr>
            )) : (
              <tr><td className="align-left empty-state" colSpan={11}>No items match these filters.</td></tr>
            )}
          </tbody>
        </Table>
        <div className="pagination">
          <button type="button" className="button" disabled={page === 0} onClick={() => setPage((value) => Math.max(0, value - 1))}>
            <ChevronLeft size={15} /> Previous
          </button>
          <span>Page {page + 1} of {pages} · {formatNumber(queueRows.length)} items</span>
          <button type="button" className="button" disabled={page >= pages - 1} onClick={() => setPage((value) => Math.min(pages - 1, value + 1))}>
            Next <ChevronRight size={15} />
          </button>
        </div>
      </Card>
      {ITEMS_WITH_MOQ_NO_SALES.length > 0 && (
        <Card title="MOQ items without sales data">
          <p className="small muted">
            These items have a supplier MOQ in the workbook but no forecast or sales data, so an AI order quantity cannot be calculated.
          </p>
          <Table>
            <thead>
              <tr>
                <th className="align-left">Item</th>
                <th className="align-left">Supplier</th>
                <th>MOQ (cases)</th>
              </tr>
            </thead>
            <tbody>
              {moqRowsWithoutSales.length ? (
                moqRowsWithoutSales.map(({ id, supplier, moq }) => (
                  <tr key={id}>
                    <td className="align-left">{id}</td>
                    <td className="align-left">{supplier}</td>
                    <td>{formatNumber(moq)}</td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td className="align-left empty-state" colSpan={3}>
                    No MOQ items match these filters.
                  </td>
                </tr>
              )}
            </tbody>
          </Table>
        </Card>
      )}
    </>
  );

  const renderItem = () => {
    const error = getAccuracy(currentItem.forecast, currentItem.actual);
    const wac = stock[currentItem.id]?.wac ?? currentItem.rule?.wac ?? null;
    const orderPieces =
      currentQuantity == null ? null : currentQuantity * currentItem.pack;
    let projectedStock = currentCalculation.stock;
    const projectionWeeks = currentCalculation.weeks.slice(0, 16).map((week, index) => {
      const demand = overrides[currentItem.id]?.[index] ?? 0;
      const open = projectedStock;
      const close = open + week.arrival - demand;
      projectedStock = close;
      return { ...week, open, demand, close };
    });
    const supplierConditions: { label: string; value: string }[] = [];
    const rule = currentItem.rule;
    if (rule) {
      supplierConditions.push({ label: "Supplier condition", value: rule.text });
      if (rule.unit != null && rule.unit > 1) {
        supplierConditions.push({
          label: "Order multiple",
          value: `${formatNumber(rule.unit)} cases`,
        });
      }
      if (rule.moq != null) {
        supplierConditions.push({
          label: "Item MOQ",
          value: `${formatNumber(rule.moq)} cases`,
        });
      }
      if (rule.bmoq != null) {
        supplierConditions.push({
          label: "Brand MOQ (shared mix)",
          value: `${formatNumber(rule.bmoq)} cases`,
        });
      }
      if (rule.bmov != null) {
        supplierConditions.push({
          label: "Brand MOV (shared mix)",
          value: formatMoney(rule.bmov),
        });
      }
      if (rule.group) {
        supplierConditions.push({
          label: "Country of origin group",
          value: rule.group,
        });
      }
      if (rule.share != null) {
        supplierConditions.push({
          label: "Container capacity per case",
          value: `${(rule.share * 100).toFixed(3)}%`,
        });
      }
    }
    return (
      <>
        {itemHeader(
          currentItem.id + (currentItem.id === "DGEHID" ? " · Deluxe Milk" : ""),
          `${currentItem.dept} · ${currentItem.cls} · Brand ${currentItem.brand} · Supplier ${currentItem.supplier} · ${currentItem.country} · Lead time ${currentItem.lead} days · ${currentItem.pack} pieces per case · ASP ${currentItem.asp ?? "–"} · ${currentItem.pog ?? "–"} POG stores`,
        )}
        <div className="item-toolbar">
          <button className="button" type="button" onClick={() => navigate("queue")}><ArrowLeft size={15} /> Item Manager</button>
          <label>
            <span className="sr-only">Go to item code</span>
            <input
              list="item-codes"
              placeholder="Go to item code"
              onChange={(event) => {
                const match = event.target.value.toUpperCase();
                if (ITEM_BY_ID.has(match)) openItem(match);
              }}
            />
            <datalist id="item-codes">{ITEMS.map((item) => <option key={item.id} value={item.id} />)}</datalist>
          </label>
          <Badge status={currentStatus} />
        </div>
        <Card title="Stock on hand">
          <div className="form-row">
            <label>DC Stock Level (pieces)
              <NumberField
                label="DC Stock Level in pieces"
                  value={stock[currentItem.id]?.stock ?? (settings.sample ? currentCalculation.stock : "")}
                onChange={(value) => updateStock("stock", value)}
              />
            </label>
            <label>WAC per case (HK$)
              <NumberField
                label="WAC per case in Hong Kong dollars"
                value={wac ?? ""}
                onChange={(value) => updateStock("wac", value)}
                disabled={!stock[currentItem.id] && !settings.sample}
              />
            </label>
            <span className="muted small">
              {settings.sample && !stock[currentItem.id]
                ? "Sample value"
                : stock[currentItem.id]
                  ? "Entered by you"
                  : "Not in the workbook"}
            </span>
          </div>
        </Card>
        {currentStatus === "Late order" && (
          <div className="source-note warning-note">
            <b>Late order.</b> Stock is projected below the limit in week {currentCalculation.riskWeek}; a new order arrives in week {Math.ceil(currentCalculation.leadWeeks) + 1}. Expedite incoming stock if possible.
          </div>
        )}
        <div className="metric-grid item-metrics">
          <MetricTile value={currentQuantity == null ? "–" : `${formatNumber(currentQuantity)} cases`} label={`AI order (${formatNumber(orderPieces)} pieces)`} />
          <MetricTile value={getOrderDate(currentCalculation)} label="Order by" />
          <MetricTile value={currentCalculation.riskWeek ? `Week ${currentCalculation.riskWeek}` : "–"} label="First risk week" />
          <MetricTile value={`${currentCalculation.safetyWeeks} weeks`} label={<>Safety stock ({formatNumber(currentCalculation.safetyUnits)} pcs)<small>Calculated {currentCalculation.calculatedSafetyWeeks}, minimum {settings.min}</small></>} />
          <MetricTile value={formatPercent(error.wape)} label={`WAPE · bias ${error.biasPercent == null ? "–" : `${error.biasPercent > 0 ? "+" : ""}${error.biasPercent.toFixed(1)}%`}`} />
        </div>
        <Card title="Supplier conditions">
          {supplierConditions.length ? (
            <Table>
              <tbody>
                {supplierConditions.map(({ label, value }) => (
                  <tr key={label}>
                    <td className="align-left">{label}</td>
                    <td className="align-left">{value}</td>
                  </tr>
                ))}
              </tbody>
            </Table>
          ) : (
            <p className="small muted">No supplier-specific conditions are listed for this item.</p>
          )}
        </Card>
        <Card title="Your decision">
          {currentQuantity == null ? (
            <p className="muted">Enter the DC Stock Level above to get a recommended quantity.</p>
          ) : (
            <div className="form-row decision-row">
              <label>Final Qty (cases)
                <NumberField
                  label="Final quantity in cases"
                  value={finalQuantity ?? decisions[currentItem.id]?.final ?? currentQuantity}
                  onChange={setFinalQuantity}
                />
              </label>
              <label className="reason-field">Reason (needed if changed)
                <input value={decisionReason} onChange={(event) => setDecisionReason(event.target.value)} placeholder="Add a reason for changes" />
              </label>
              <button type="button" className="button button-primary" onClick={() => saveItemDecision(true)}><Check size={15} /> Accept AI Qty</button>
              <button type="button" className="button" onClick={() => saveItemDecision(false)}>Save changed qty</button>
            </div>
          )}
          <p className="small muted decision-message">
            {decisions[currentItem.id]
              ? `Saved ${decisions[currentItem.id].time}: AI ${formatNumber(decisions[currentItem.id].ai)}, Final ${formatNumber(decisions[currentItem.id].final)}, Difference ${formatNumber(decisions[currentItem.id].diff)}`
              : "Saved in this browser only. Nothing is sent to the ERP."}
          </p>
        </Card>
        <Card title="Forecast and sales by week">
          <Chart
            item={currentItem}
            calculation={currentCalculation}
            hasOverrides={Object.keys(overrides[currentItem.id] ?? {}).length > 0}
          />
          <p className="small muted">52 weeks from your workbook, then 13 future weeks.</p>
        </Card>
        <div className="two-column">
          <Card title="Why this quantity (pieces)">
            <Table>
              <tbody>
                <tr><td className="align-left">Demand over {currentCalculation.horizon.toFixed(1)} weeks<br /><span className="small muted">Lead {currentCalculation.leadWeeks} + review {currentCalculation.reviewWeeks}{settings.once ? "" : ` + safety ${currentCalculation.safetyWeeks}`}</span></td><td>{formatNumber(currentCalculation.demand)}</td></tr>
                <tr><td className="align-left">+ Safety stock</td><td>{formatNumber(currentCalculation.safetyUnits)}</td></tr>
                <tr><td className="align-left">− DC Stock Level</td><td>{formatNumber(currentCalculation.stock)}</td></tr>
                <tr><td className="align-left">− PO / GIT arriving in time</td><td>{formatNumber(currentCalculation.arriving)}</td></tr>
                <tr><td className="align-left"><b>Raw quantity</b></td><td><b>{formatNumber(currentCalculation.raw)}</b></td></tr>
                <tr><td className="align-left">Rounded up to full cases</td><td>{formatNumber(currentCalculation.cases)}</td></tr>
                <tr><td className="align-left">Supplier condition adjustment</td><td>{currentQuantity == null || currentCalculation.cases == null ? "–" : `+${formatNumber(currentQuantity - currentCalculation.cases)}`}</td></tr>
                <tr><td className="align-left"><b>AI order (cases)</b></td><td><b>{formatNumber(currentQuantity)}</b></td></tr>
              </tbody>
            </Table>
          </Card>
          <Card title="After this order">
            <Table>
              <tbody>
                <tr><td className="align-left">Weeks of cover</td><td>{currentQuantity == null || !currentItem.weekly ? "–" : ((currentCalculation.stock + currentCalculation.arriving + orderPieces!) / currentItem.weekly).toFixed(1)}</td></tr>
                <tr><td className="align-left">Inventory value at WAC</td><td>{formatMoney(currentQuantity == null || wac == null ? null : (currentCalculation.stock / currentItem.pack + currentQuantity) * wac)}</td></tr>
                <tr><td className="align-left">Order value at WAC</td><td>{formatMoney(currentQuantity == null || wac == null ? null : currentQuantity * wac)}</td></tr>
                <tr><td className="align-left">WAC per case</td><td>{wac ?? "Not supplied"}</td></tr>
              </tbody>
            </Table>
          </Card>
        </div>
        <Card title="Weekly stock projection">
          <p className="small muted">Forecast demand defaults to 0. Enter values under Your forecast to project demand. The new order is not included.</p>
          <Table>
            <thead><tr><th className="align-left">Week</th><th>DC Stock at start</th><th>PO / GIT</th><th>AI Forecast Qty</th><th>Your forecast</th><th>Stock left</th><th className="align-left">Status</th></tr></thead>
            <tbody>{projectionWeeks.map((week, index) => {
              const status = !currentCalculation.hasStock
                ? null
                : week.close < 0
                  ? "Out of stock"
                  : settings.rule === "fixed"
                    ? week.close < 20_000 ? "Below limit" : week.close < 30_000 ? "Watch" : "Healthy"
                    : week.close < currentCalculation.safetyUnits ? "Below limit" : week.close < currentCalculation.safetyUnits + currentCalculation.reviewWeeks * currentItem.weekly ? "Watch" : "Healthy";
              return (
                <tr key={week.week}>
                  <td className="align-left">+{week.week}</td>
                  <td>{currentCalculation.hasStock ? formatNumber(week.open) : "–"}</td>
                  <td><NumberField label={`Arrivals week ${week.week}`} value={arrivals[currentItem.id]?.[week.week] ?? ""} onChange={(value) => changeArrival(week.week, value)} /></td>
                  <td>{formatNumber(0)}</td>
                  <td><NumberField label={`Your forecast week ${week.week}`} value={overrides[currentItem.id]?.[index] ?? 0} onChange={(value) => changeOverride(index, value)} /></td>
                  <td>{currentCalculation.hasStock ? formatNumber(week.close) : "–"}</td>
                  <td className="align-left">{status ? <Badge status={status} /> : "–"}</td>
                </tr>
              );
            })}</tbody>
          </Table>
        </Card>
      </>
    );
  };

  const renderSupplier = () => {
    const review = reviews[supplier] ?? 3;
    const rows = currentSupplierPlan.rows;
    const orderDates = rows
      .filter((row) => (row.cases ?? 0) > 0)
      .map((row) => row.calculation.orderIn ?? 999);
    const earliest = orderDates.length ? Math.min(...orderDates) : 999;
    return (
      <>
        {itemHeader("Supplier order", "Supplier rules and order quantities from the workbook.")}
        <Card title="Supplier planning">
          <div className="form-row">
            <label>Supplier
              <select value={supplier} onChange={(event) => { setSupplier(event.target.value); setSupplierEdits({}); setSelectedOrigins(null); }}>
                {RULE_SUPPLIERS.map((name) => <option key={name}>{name}</option>)}
              </select>
            </label>
            <label>Review cycle (weeks)
              <NumberField
                label="Review cycle in weeks"
                min={1}
                value={review}
                onChange={(value) => {
                  const parsed = Math.max(1, Math.round(Number(value) || 1));
                  const next = { ...reviews, [supplier]: parsed };
                  setReviews(next);
                  persist("reviews", next);
                }}
              />
            </label>
            <button type="button" className="button" onClick={() => setSupplierEdits({})}><RotateCcw size={15} /> Reset to AI quantities</button>
          </div>
          <p className="small muted">{[...new Set(rows.map((row) => row.rule.text))].join(" · ") || "No supplier rules for this supplier."}</p>
          {ITEMS_WITHOUT_SALES.filter((id) => ITEM_BY_ID.get(id)?.supplier === supplier).length > 0 && (
            <p className="small muted">In the rules but with no sales data: {ITEMS_WITHOUT_SALES.filter((id) => ITEM_BY_ID.get(id)?.supplier === supplier).join(", ")}</p>
          )}
        </Card>
        {currentSupplierPlan.groups.length > 0 && (
          <Card title="Container mix">
            <div className="origin-selector" role="group" aria-label="Filter by country of origin">
              <span className="origin-selector-label">Country of origin</span>
              <button
                type="button"
                className={`origin-option${selectedOrigins === null ? " origin-option-active" : ""}`}
                aria-pressed={selectedOrigins === null}
                onClick={() => setSelectedOrigins(null)}
              >
                All origins
              </button>
              {currentSupplierPlan.groups.map((group) => {
                const name = group.name || "Unspecified";
                const selected = selectedOrigins?.includes(group.name) ?? false;
                return (
                  <button
                    key={group.name}
                    type="button"
                    className={`origin-option${selected ? " origin-option-active" : ""}`}
                    aria-pressed={selected}
                    onClick={() => {
                      setSelectedOrigins((current) => {
                        if (current === null) return [group.name];
                        return current.includes(group.name)
                          ? current.filter((origin) => origin !== group.name)
                          : [...current, group.name];
                      });
                    }}
                  >
                    {name}
                  </button>
                );
              })}
            </div>
            <div className="origin-container-list">
              {currentSupplierPlan.groups
                .filter((group) => selectedOrigins === null || selectedOrigins.includes(group.name))
                .map((group) => {
                  const key = `${supplier}|${group.name}`;
                  const containers = containerCounts[key] ?? group.containers;
                  const used = group.rows.reduce(
                    (total, row) =>
                      total +
                      (supplierEdits[row.item.id] ?? row.cases ?? 0) *
                        (row.rule.share ?? 0),
                    0,
                  );
                  return (
                    <div className="origin-container-item" key={group.name}>
                      <b>{group.name || "Unspecified"}</b>
                      <span>Needed before top-up: {group.needed.toFixed(2)} container(s)</span>
                      <label>Containers
                        <NumberField
                          label={`Containers for ${group.name || "unspecified origin"}`}
                          value={containers}
                          onChange={(value) => {
                            const parsed = Math.max(0, Math.round(Number(value) || 0));
                            setContainerCounts({ ...containerCounts, [key]: parsed });
                          }}
                        />
                      </label>
                      {used > containers + 1e-9 && (
                        <span className="text-bad">Over capacity. Increase containers or reduce cases.</span>
                      )}
                    </div>
                  );
                })}
            </div>
            {(() => {
              const visibleGroups = currentSupplierPlan.groups.filter(
                (group) => selectedOrigins === null || selectedOrigins.includes(group.name),
              );
              const rows = visibleGroups.flatMap((group) => group.rows);
              const origins = Object.fromEntries(
                visibleGroups.flatMap((group) =>
                  group.rows.map((row) => [row.item.id, group.name || "Unspecified"]),
                ),
              );
              return rows.length ? (
                <SupplierTable
                  rows={rows}
                  supplierEdits={supplierEdits}
                  onEdit={updateSupplierEdit}
                  onOpenItem={openItem}
                  origins={origins}
                  container
                />
              ) : (
                <p className="muted small">Select at least one country of origin to see its items.</p>
              );
            })()}
          </Card>
        )}
        {rows.some((row) => !row.rule.share) && (
          <Card title="Layer and brand rules">
            <SupplierTable rows={rows.filter((row) => !row.rule.share)} supplierEdits={supplierEdits} onEdit={updateSupplierEdit} onOpenItem={openItem} />
          </Card>
        )}
        <Card title="Accept supplier order">
          <div className="form-row">
            <button type="button" className="button button-primary" disabled={!rows.some((row) => row.cases != null)} onClick={acceptSupplierOrder}>
              <Check size={15} /> Accept supplier order
            </button>
            <span className="small muted">Changed quantities require a reason and are saved to the decision log.</span>
          </div>
          <p className={`small ${earliest <= 0 ? "text-bad" : earliest >= review ? "text-good" : "text-warn"}`}>
            <b>Top up or delay:</b>{" "}
            {earliest === 999
              ? "Nothing to order yet."
              : earliest <= 0
                ? "Delay is not safe: an item is due now or overdue."
                : earliest >= review
                  ? `Delay is safe: the earliest order date is ${earliest} weeks away.`
                  : `Wait at most ${earliest} week(s).`}
          </p>
        </Card>
      </>
    );
  };

  const renderAccuracy = () => (
    <>
      {itemHeader("Forecast accuracy", "Real results from your workbook. Lower WAPE is better; positive bias means over-forecast.")}
      <div className="metric-grid">
        <MetricTile value={formatPercent(accuracy.current.wape)} label="WAPE, current forecast" />
        <MetricTile value={`${accuracy.current.bias == null ? "–" : `${accuracy.current.bias > 0 ? "+" : ""}${accuracy.current.bias.toFixed(1)}%`} `} label="Bias, current forecast" />
        <MetricTile value={formatPercent(accuracy.standIn.wape)} label="WAPE, stand-in" />
        <MetricTile value={`${accuracy.standIn.bias == null ? "–" : `${accuracy.standIn.bias > 0 ? "+" : ""}${accuracy.standIn.bias.toFixed(1)}%`} `} label="Bias, stand-in" />
      </div>
      <div className="source-note">The stand-in is simple exponential smoothing, not an AI model. It only uses past sales, not promotion plans. Both are compared on the same weeks.</div>
      <Card title="By department">
        <Table>
          <thead><tr><th className="align-left">Department</th><th>Current WAPE</th><th>Stand-in WAPE</th><th>Current bias</th><th>Stand-in bias</th></tr></thead>
          <tbody>{accuracy.departments.map(([name, value]) => {
            const percent = (metric: typeof value.current, key: "error" | "bias") => metric.actual ? (metric[key] / metric.actual) * 100 : null;
            return <tr key={name}><td className="align-left">{name}</td><td>{formatPercent(percent(value.current, "error"))}</td><td>{formatPercent(percent(value.standIn, "error"))}</td><td>{formatPercent(percent(value.current, "bias"))}</td><td>{formatPercent(percent(value.standIn, "bias"))}</td></tr>;
          })}</tbody>
        </Table>
      </Card>
      <Card title="25 items with the largest forecast error (units)">
        <Table>
          <thead><tr><th className="align-left">Item</th><th>Error units</th><th>Current WAPE</th><th>Stand-in WAPE</th><th>Current bias</th></tr></thead>
          <tbody>{accuracy.worstItems.map((row) => (
            <tr key={row.item.id} className="clickable-row" onClick={() => openItem(row.item.id)} tabIndex={0} onKeyDown={(event) => { if (event.key === "Enter") openItem(row.item.id); }}>
              <td className="align-left"><b>{row.item.id}</b></td><td>{formatNumber(row.absoluteError)}</td><td>{formatPercent(row.currentWape)}</td><td>{formatPercent(row.standInWape)}</td><td>{row.currentBias == null ? "–" : `${row.currentBias > 0 ? "+" : ""}${row.currentBias.toFixed(1)}%`}</td>
            </tr>
          ))}</tbody>
        </Table>
      </Card>
    </>
  );

  const renderSettings = () => (
    <>
      {itemHeader("Settings and data", "Rules used in the planning calculations.")}
      <Card title="Rules">
        <div className="settings-fields">
          <label>Safety stock
            <select value={settings.once ? "once" : "blueprint"} onChange={(event) => setSettingsAndSave({ ...settings, once: event.target.value === "once" })}>
              <option value="blueprint">As written in the Blueprint (in horizon and added again)</option>
              <option value="once">Counted once</option>
            </select>
          </label>
          <label>Status limits
            <select value={settings.rule} onChange={(event) => setSettingsAndSave({ ...settings, rule: event.target.value as PlanningSettings["rule"] })}>
              <option value="cover">Safety stock in weeks of cover</option>
              <option value="fixed">Deck example units (20,000 / 30,000)</option>
            </select>
          </label>
          <label>Minimum safety stock (weeks)
            <NumberField label="Minimum safety stock in weeks" value={settings.min} onChange={(value) => {
              const parsed = Math.max(0, Math.round(Number(value) || 0));
              setSettingsAndSave({ ...settings, min: parsed });
            }} />
          </label>
        </div>
        <p className="small muted">Calculated safety stock = 1.65 × weekly forecast error × √(lead + review weeks). Review cycle starts at 3 weeks. Both are assumptions.</p>
      </Card>
      <Card title="Upload stock data">
        <div className="upload-row">
          <label><Upload size={15} /> DC stock CSV
            <span className="small muted">Header: <code>item,dc_stock,wac</code> (WAC per case, may be blank)</span>
            <input type="file" accept=".csv,text/csv" data-upload="stock" onChange={uploadCsv} />
          </label>
          <label><Upload size={15} /> Purchase orders / goods in transit
            <span className="small muted">Header: <code>item,week,qty</code> (week 1 = first future week)</span>
            <input type="file" accept=".csv,text/csv" data-upload="arrivals" onChange={uploadCsv} />
          </label>
        </div>
        <p className="small muted">{Object.keys(stock).length} item(s) with stock, {Object.keys(arrivals).length} with arrivals</p>
      </Card>
      <Card title="Data sources">
        <Table><tbody>
          {[
            ["Weekly forecast, sales, promotion, ASP, POG stores", "Workbook"],
            ["Item master: department, supplier, lead time, pack", "Workbook"],
            ["Supplier MOQ, MOV, container and pallet rules; some WAC", "Workbook (MOQ Sample)"],
            ["DC stock, PO / GIT", "Not in workbook"],
            ["Future forecast", "Stand-in calculated from sales"],
            ["AI model, item status", "Not available"],
          ].map(([label, sourceName]) => <tr key={label}><td className="align-left">{label}</td><td className="align-left">{sourceName}</td></tr>)}
        </tbody></Table>
      </Card>
      <Card title="Decision log">
        {log.length ? (
          <Table>
            <thead><tr><th className="align-left">Time</th><th className="align-left">Item</th><th>AI Qty</th><th>Final Qty</th><th>Difference</th><th className="align-left">Reason</th></tr></thead>
            <tbody>{log.map((entry, index) => <tr key={`${entry.item}-${entry.time}-${index}`}><td className="align-left">{entry.time}</td><td className="align-left">{entry.item}</td><td>{formatNumber(entry.ai)}</td><td>{formatNumber(entry.final)}</td><td>{formatNumber(entry.diff)}</td><td className="align-left">{entry.reason || "–"}</td></tr>)}</tbody>
          </Table>
        ) : <p className="muted">No decisions yet.</p>}
        <button type="button" className="button danger-button" onClick={resetEverything}><RotateCcw size={15} /> Reset everything</button>
      </Card>
    </>
  );

  const viewTitle = view === "item" ? "Item detail" : NAV_ITEMS.find((item) => item.id === view)?.label ?? "Order planning";

  return (
    <div className="dashboard-shell">
      <aside className="dashboard-sidebar">
        <div className="brand-lockup">
          <div className="brand-icon"><Package size={18} /></div>
          <div><strong>Order planning</strong><span>Inventory workspace</span></div>
        </div>
        <span className="sidebar-caption">WORKSPACE</span>
        <nav aria-label="Dashboard navigation">
          {NAV_ITEMS.map(({ id, label, icon: Icon }) => (
            <button key={id} type="button" className={`nav-link${view === id ? " nav-link-active" : ""}`} onClick={() => navigate(id)}>
              <Icon size={17} strokeWidth={1.8} /><span>{label}</span>
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="sidebar-status-dot" />
          <span>{settings.sample ? "Sample stock enabled" : "Workbook connected"}</span>
        </div>
      </aside>
      <main className="dashboard-main">
        <div className="mobile-brand"><Package size={18} /> Order planning</div>
        <div className="topbar">
          <div className="breadcrumbs">Planning <span>/</span> <b>{viewTitle}</b></div>
          <div className="topbar-actions"><span className="live-dot" /> Local workspace <span className="avatar">OP</span></div>
        </div>
        <div className="dashboard-content">
          {view === "queue" && renderQueue()}
          {view === "item" && renderItem()}
          {view === "supplier" && renderSupplier()}
          {view === "accuracy" && renderAccuracy()}
          {view === "settings" && renderSettings()}
          {notice && <div className="notice-toast" role="status">{notice}<button type="button" aria-label="Dismiss message" onClick={() => setNotice("")}>×</button></div>}
          {!booted && <span className="sr-only">Loading saved dashboard data</span>}
        </div>
      </main>
    </div>
  );
}

function SupplierTable({
  rows,
  supplierEdits,
  onEdit,
  onOpenItem,
  origins = {},
  container = false,
}: {
  rows: ReturnType<typeof buildSupplierPlans>["rows"];
  supplierEdits: Record<string, number>;
  onEdit: (itemId: string, value: string) => void;
  onOpenItem: (id: string) => void;
  origins?: Record<string, string>;
  container?: boolean;
}) {
  return (
    <Table>
      <thead>
        <tr>
          <th className="align-left">Item</th><th>Order multiple</th><th>MOQ (cases)</th><th>Cases needed</th><th>Rule top-up</th><th>Planned cases</th>
          {container ? <th className="align-left">Country of origin</th> : <><th>Brand</th><th>Brand MOQ</th><th>Brand MOV</th><th>Value at WAC</th></>}
          <th>Order by</th>
        </tr>
      </thead>
      <tbody>{rows.map((row) => {
        const quantity = supplierEdits[row.item.id] ?? row.cases;
        return (
          <tr key={row.item.id}>
            <td className="align-left"><button className="table-link" type="button" onClick={() => onOpenItem(row.item.id)}>{row.item.id}</button></td>
            <td>{row.unit}</td><td>{formatNumber(row.rule.moq ?? null)}</td><td>{formatNumber(row.needed)}</td><td>{row.cases == null || row.needed == null ? "–" : `+${formatNumber(row.cases - row.needed)}`}</td>
            <td><NumberField label={`Planned cases for ${row.item.id}`} value={quantity ?? ""} onChange={(value) => onEdit(row.item.id, value)} disabled={row.cases == null} /></td>
            {container ? (
              <td className="align-left">{origins[row.item.id] ?? "Unspecified"}</td>
            ) : (
              <>
                <td>{row.item.brand}</td><td>{row.rule.bmoq ?? "–"}</td><td>{row.rule.bmov ? formatMoney(row.rule.bmov) : "–"}</td><td>{formatMoney(row.rule.wac && quantity != null ? quantity * row.rule.wac : null)}</td>
              </>
            )}
            <td>{getOrderDate(row.calculation)}</td>
          </tr>
        );
      })}</tbody>
    </Table>
  );
}
