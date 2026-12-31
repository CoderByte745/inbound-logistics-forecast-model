from __future__ import annotations

import math
from dataclasses import dataclass, field


@dataclass
class ItemInput:
    code: str
    supplier: str
    department: str
    lead_days: float
    case_pack: int
    item_moq_cases: int
    avg_weekly: float
    demand_spread: float
    forecast_error: float
    min_weeks: float
    dc_stock: float | None
    arrivals: dict[int, float]
    forecast: list[float]
    status: str = "active"
    purchase_cost: float | None = None
    wac: float | None = None
    sales_52w: float = 0
    ai_wape: float | None = None
    current_wape: float | None = None
    ai_bias: float | None = None
    current_bias: float | None = None
    forecast_gap_weeks: int = 0


@dataclass
class SupplierInput:
    code: str
    mov_hkd: float | None = None
    moq_cases: int | None = None
    review_weeks: int | None = None


@dataclass
class ItemPlan:
    code: str
    supplier: str
    lead_weeks: int
    review_weeks: int
    ai_safety_units: int
    min_safety_units: int
    safety_units: int
    safety_weeks: float
    minimum_used: bool
    order_by_week: int
    late: bool
    due: bool
    status: str
    recommended_cases: int
    base_cases: int
    moq_cases: int
    top_up_cases: int
    units_needed: int
    projection: list[float] = field(default_factory=list)
    signs: list[str] = field(default_factory=list)
    explanation: str = ""


def lead_weeks(days: float) -> int:
    return max(1, math.ceil(days / 7))


def demand(item: ItemInput, week: int) -> float:
    if 1 <= week <= len(item.forecast):
        return item.forecast[week - 1]
    return item.avg_weekly or 0


def safety_units(item: ItemInput, review_weeks: int) -> tuple[int, int, int, bool]:
    length = lead_weeks(item.lead_days) + review_weeks
    spread = item.demand_spread or 0
    error = item.forecast_error or 0
    ai = round(1.65 * max(spread, error) * math.sqrt(length))
    avg = item.avg_weekly or 0
    minimum = math.ceil((item.min_weeks or 2) * avg - 1e-9) if avg else 0
    used = minimum > ai
    return ai, minimum, max(ai, minimum), used


def project(item: ItemInput, weeks: int, extra: dict[int, float] | None = None) -> list[float]:
    extra = extra or {}
    stock = item.dc_stock or 0
    out = []
    for week in range(1, weeks + 1):
        stock += item.arrivals.get(week, 0) + extra.get(week, 0) - demand(item, week)
        out.append(stock)
    return out


def units_needed(item: ItemInput, safety: int, cover_weeks: int) -> int:
    demand_sum = sum(demand(item, week) for week in range(1, cover_weeks + 1))
    arrivals = sum(qty for week, qty in item.arrivals.items() if 1 <= week <= cover_weeks)
    return math.ceil(demand_sum + safety - (item.dc_stock or 0) - arrivals - 1e-9)


def order_by(item: ItemInput, safety: int) -> int:
    path = project(item, 104)
    breach = next((i + 1 for i, qty in enumerate(path) if qty < safety), 104)
    return breach - lead_weeks(item.lead_days)


def cycle_is_safe(items: list[ItemInput], review_weeks: int) -> bool:
    for item in items:
        if item.status == "delisted" or item.dc_stock is None:
            continue
        length = lead_weeks(item.lead_days)
        safety = safety_units(item, review_weeks)[2]
        cover = length + review_weeks
        raw = max(0, units_needed(item, safety, cover))
        pack = max(1, item.case_pack)
        cases = math.ceil(raw / pack) if raw else 0
        path = project(item, cover, {length: cases * pack})
        if path and min(path[length - 1 :]) < 0:
            return False
    return True


def choose_cycle(items: list[ItemInput], supplier: SupplierInput, max_search: int = 26) -> tuple[int, bool, list[dict]]:
    options = []
    for weeks in range(1, max_search + 1):
        safe = cycle_is_safe(items, weeks)
        options.append({"weeks": weeks, "safe": safe})
        if safe:
            return weeks, True, options
    return max_search, False, options


def round_cases(item: ItemInput, units: int) -> tuple[int, int]:
    pack = max(1, item.case_pack)
    if units <= 0:
        return 0, 0
    cases = math.ceil(units / pack)
    if item.item_moq_cases:
        raised = max(cases, item.item_moq_cases)
    else:
        raised = cases
    return cases, raised


def plan_supplier(supplier: SupplierInput, items: list[ItemInput]) -> tuple[dict, list[ItemPlan]]:
    active = [item for item in items if item.status != "delisted"]
    if supplier.review_weeks:
        review, safe, options = supplier.review_weeks, cycle_is_safe(active, supplier.review_weeks), []
    else:
        review, safe, options = choose_cycle(active, supplier)
    plans: list[ItemPlan] = []
    for item in items:
        signs = []
        if item.purchase_cost is None and item.wac is None:
            signs.append("Needs purchase cost")
        if item.dc_stock is None:
            signs.append("Needs DC stock")
        if not item.arrivals:
            signs.append("Needs open POs")
        length = lead_weeks(item.lead_days)
        ai, minimum, safety, used = safety_units(item, review)
        avg = item.avg_weekly or 1
        if item.status == "delisted":
            plans.append(
                ItemPlan(
                    item.code, item.supplier, length, review, ai, minimum, safety, safety / avg, used,
                    0, False, False, "Delisted", 0, 0, 0, 0, 0,
                    project(item, length + review) if item.dc_stock is not None else [],
                    signs + ["Delisted"],
                )
            )
            continue
        due_week = order_by(item, safety) if item.dc_stock is not None else 0
        late = due_week < 0
        due = due_week < review
        raw = units_needed(item, safety, length + review) if item.dc_stock is not None else 0
        base, moq = (0, 0) if not due else round_cases(item, max(0, raw))
        if late:
            signs.append("Late order")
        plans.append(
            ItemPlan(
                item.code, item.supplier, length, review, ai, minimum, safety, safety / avg, used,
                due_week, late, due, "Late" if late else ("Due" if due else "Hold"),
                moq, base, moq, 0, max(0, raw),
                project(item, length + review) if item.dc_stock is not None else [],
                signs,
            )
        )
    value = 0.0
    for plan, item in zip(plans, items):
        cost = item.purchase_cost if item.purchase_cost is not None else item.wac
        if cost is not None:
            value += plan.moq_cases * max(1, item.case_pack) * cost
    mov = supplier.mov_hkd or 0
    if mov and value and value < mov:
        candidates = [plan for plan in plans if plan.due and plan.status != "Delisted"]
        candidates.sort(key=lambda plan: plan.order_by_week)
        if candidates and (items[0].purchase_cost or items[0].wac):
            target = candidates[0]
            item = next(row for row in items if row.code == target.code)
            cost = item.purchase_cost or item.wac or 0
            gap = mov - value
            extra = math.ceil(gap / (max(1, item.case_pack) * cost) - 1e-9) if cost else 0
            delayed_safe = all(plan.order_by_week >= review for plan in candidates)
            if delayed_safe:
                for plan in candidates:
                    plan.signs.append("Delay keeps availability")
            else:
                target.top_up_cases = extra
                target.recommended_cases = target.moq_cases + extra
                target.signs.append("Increased for MOV")
        else:
            for plan in plans:
                if "Needs purchase cost" not in plan.signs:
                    plan.signs.append("Needs purchase cost")
    else:
        for plan in plans:
            plan.recommended_cases = plan.moq_cases + plan.top_up_cases
    for plan in plans:
        if plan.recommended_cases == 0:
            plan.recommended_cases = plan.moq_cases + plan.top_up_cases
    summary = {
        "supplier": supplier.code,
        "review_weeks": review,
        "safe": safe,
        "options": options,
        "needs_purchase_cost": all(item.purchase_cost is None and item.wac is None for item in items),
        "item_count": len(items),
        "mov_hkd": supplier.mov_hkd,
    }
    return summary, plans
