[Gap audit](#audit) [1. Flow and states](#flow) [2. Project structure](#structure) [3. Architecture](#architecture) [4. Database](#database) [5. API](#api) [6. Algorithms](#algorithms) [7. Frontend](#frontend) [8. Libraries](#libraries) [9. Testing](#tests)

# Indent planner: technical specification

How the AI-enabled indent and replenishment planner works and how to build it, checked against the working prototype on Dec 31, 2026.

## Gap and discrepancy audit

The initial document was checked line by line against the prototype code. **31 differences** were found. Each one is resolved below, so the rest of this document describes one consistent system.

### Document out of date 11

| No. | Area | Initial document | Prototype | This version |
| --- | --- | --- | --- | --- |
| 1 | Weekly run | A Sunday night job on GitHub Actions | The planner saves inputs, then presses Run AI suggestions, and can run again | The API queues a run and a worker executes it. Model training is a separate job. |
| 2 | Weekly inputs | One sales upload, `POST /imports/sales` | Five tables: Sales, DC stock, Open POs, Promotions, Safety minimums. Typed or CSV. | Generic `/inputs/{kind}` endpoints, one table per input |
| 3 | DC stock | A plain upload | Estimated from last week, then confirmed or replaced, with a gap warning at 10% | `stock_weekly.estimated_qty` and `source` |
| 4 | Pages | Orders due, PO history, Weekly update, reason dialogs, progress bar | Dashboard, Weekly inputs, Orders, Master Table, Purchase Orders, and one item view | Sections 1 and 7 follow the prototype |
| 5 | Item status | `timing` plus `stock_status` low or out | Late, Due, Hold, Needs DC stock. Weeks show Healthy, Watch or Warning. | One `status` value and a separate stock level per week |
| 6 | Approving an item | Two calls: save the quantity, then approve | One Approve button saves quantity, reason and approval together | One `PUT …/decision` |
| 7 | Override reason | Free text | Six fixed reasons. Required only when the quantity changes. Other has an optional note. | `reason_code` and `reason_note`, enforced by a database check |
| 8 | Sign-in | Supabase Auth, tokens and a queue per planner | None | Sign-in removed. The planner’s name arrives in a header for the audit log. |
| 9 | AI explanations | Qwen4 text in the item pop-up | Shows figures and fixed rule text, marked as mocked | Qwen4 is optional. Standard text always works without it. |
| 10 | Currency | $ | HK$ | Money fields end in `_hkd` |
| 11 | Column name | `inner`, a reserved word in Postgres | Uses its own names | Postgres rejects `inner`. Renamed `inner_qty`, with `split_qty` to match. |

### Missing from the document 6

| No. | Area | Initial document | Prototype | This version |
| --- | --- | --- | --- | --- |
| 12 | Planning constants | Not listed | 1.65 service factor, 25% holding cost, 8-week cycle limit, 2-week default minimum, ⅔ Watch line | `planning_settings`, linked to each run |
| 13 | Supplier MOV state | Only a `below_mov` error | Order value, gap to MOV, and met or below, per supplier | `MovState` in the API, worked out from live decisions |
| 14 | Accuracy per item | One WAPE per run | WAPE and bias per item, for both the AI and the current forecast | `item_accuracy` |
| 15 | Order calculation | Final cases only | Full cases, MOQ and MOV steps shown one by one | `base_cases`, `moq_cases`, `top_up_cases` |
| 16 | Lists and grouping | One `GET /plan/current` | KPI filter, flat list, supplier groups, upcoming, missing stock, past and future weeks | Separate summary, item, supplier and detail endpoints |
| 17 | Current forecast for future weeks | Not collected | Not collected either, yet it is the model’s second strongest input (36%) | `current_forecasts` table. Its input screen is still to be designed. |

### Missing from the prototype 8

| No. | Area | Initial document | Prototype | This version |
| --- | --- | --- | --- | --- |
| 18 | Forecast override | `PATCH …/forecast` | No way to change a forecast | Specified in Sections 5 to 7. Required by the blueprint. |
| 19 | Top up or delay | Both options | Always tops up, one item only | Solver supports both. The Python version already does. |
| 20 | Other order rules | Layers, brand MOQ | Only item MOQ and supplier MOV | `order_rules` types and solver steps for layers and brand MOQ. Item MOV, supplier MOQ and container rules still need confirmed rules. |
| 21 | Items without DC stock | Not covered | Listed, but they have no row in Weekly inputs, so they can never leave the list | Weekly inputs lists every active item |
| 22 | Delisted items | One test scenario | Not handled | `delisted` status, no new orders |
| 23 | Scale | 307 suppliers | 8 suppliers and 15 items | Paging and indexes, tested at 307 suppliers and 3,518 items |
| 24 | Saving | Database | Memory only. A page reload clears every input and approval. | All state saved through the API |
| 25 | Stock after ordering | Not covered | Weeks of cover and inventory value after the order are not shown | Can be worked out from the item detail response. Needs a place on screen. |

### Bugs in the prototype 6

| No. | Area | What the prototype does | This version |
| --- | --- | --- | --- |
| 26 | First projected week | Stock is counted at the start of week 52, but the first projected week is week 1. A week of sales is skipped. The Python engine does the same. | Projection starts in the run week. See decision 1. |
| 27 | PO after a rerun | If an item leaves the list on a rerun, its supplier’s PO stays approved | Publish step cancels the PO when any of its items changed |
| 28 | Zero-value PO | If every item is set to 0 and there is no MOV, an empty PO can be approved | `order_value > 0` check, and `nothing_to_order` error |
| 29 | Open PO line in the calculation | Subtracts every open PO, even ones arriving after the period. In a test, the steps gave 1,100 units but the total said 2,100. | Only POs arriving in time are subtracted, in both places |
| 30 | No safe review cycle | The page crashes when every cycle would run out of stock | Falls back to the safest option and marks the supplier for review |
| 31 | Arrivals this week | An open PO due in the current week can’t be entered. The first choice is next week. | Run week allowed as an arrival week |

### Decisions to confirm

The document uses the recommended option until you decide otherwise.

| No. | Question | Recommended | Effect |
| --- | --- | --- | --- |
| 1 | Is DC stock counted at the start or the end of the week? | Start of the week, so the run week’s sales are included | All 10 sample items must be ordered at least one week earlier. BAEFAA changes from Due to Late. |
| 2 | When an order is under the MOV and nothing is late yet, delay it? | Yes, until the first item must be ordered | Fewer top-ups. No item becomes late by waiting. |
| 3 | Must the model be retrained inside every run? | No. Run with the latest trained model and retrain afterwards. | Runs stay short. Last week’s sales still change the forecast straight away. |
| 4 | Who supplies PARKnSHOP’s own forecast for future weeks, and when is it fixed? | A weekly file with its issue week | Without it, the tested model accuracy can’t be reproduced. |
| 5 | Can a PO be undone after it is sent to the supplier? | No. Only while its status is Approved. | Later changes happen outside this tool. |

### Removed

The low-level design section and the Lovable prompt are gone. Module boundaries in Section 2 and tested code in Section 6 cover what developers need.

## 1. End-to-end flow and state lifecycle

One planning week has three levels: the weekly run, item review, and supplier POs. Orange steps are exceptions.

User flow

### Stage 1. Weekly inputs

| Input | Required | Checks before saving | If it fails |
| --- | --- | --- | --- |
| Sales | Yes | Whole number, 0 or more. Price above 0 when there are sales. Store count (POG) is a whole number. One row per item. File is for last week. | Rows are marked. Nothing is saved until every row is correct. |
| DC stock | Yes | Whole number, 0 or more. Store stock is not included. | Same. A gap of 10% or more from the estimate warns, but doesn’t block. |
| Open POs | Yes | PO number, known item, quantity of 1 or more, arrival week. No repeated PO, item and week. | Same |
| Promotions | No | Known item, start week not after end week, price above 0. Dates can’t overlap for one item. | Same |
| Safety minimums | No | 0 to 26 weeks | Same. Items without one use 2 weeks. |
| Current forecast | For the model | Quantity 0 or more, Normal or Promotion, issue week | The run uses the fallback in Section 6 |

**Estimated DC stock** = last week’s opening stock + POs that arrived − last week’s sales, never below 0. It is recalculated when sales are saved, and never replaces a figure the planner typed.

**Missing DC stock.** The item gets status `needs_stock`, appears in Missing DC Stock and is left out of the solver. It does not block the run for other items. Once stock is saved, the next run plans it.

### Stage 2. Weekly forecast

- The worker predicts units per item and week with the latest trained model. Promotion weeks use the planned promotion, other weeks are normal.
- Four figures stay separate: AI forecast, planner override, PARKnSHOP’s current forecast, and actual sales.
- **Final forecast** = planner override if there is one, otherwise the AI forecast. Overrides survive a rerun until the planner clears them.
- If the model fails or does worse than the 8-week average, that average is used and the run records it.

### Stage 3. Stock simulation

- Closing stock = opening stock + arrivals − final forecast, week by week, using DC stock only.
- Safety stock is the higher of the AI level and the planner’s minimum. There is no upper limit.
- Review cycles are whole weeks and set per supplier. The cheapest cycle that never runs out is chosen.
- A new item with no history uses the typical weekly sales of similar items by department, class and brand.

### Stage 4. Order solver

1. Round up to full cases.
2. Raise to the item MOQ, then to full layers.
3. Add cases to meet a brand MOQ, starting with the item that runs short soonest.
4. Compare the supplier’s order value, at WAC, with its MOV.
5. If it is short, delay when nothing would become late. Otherwise top up the item that runs short soonest.

**Late orders.** Weeks late = the run week minus the order-by week. The order is still recommended, with its arrival week. The gap between running out and arrival shows how long shelves may be empty.

### Stage 5. Planner review

| Status | Rule | Where it appears | What the planner can do |
| --- | --- | --- | --- |
| Late | Order-by week has passed | To-do this week, Orders | Review, change, approve |
| Due | Order-by week is before the supplier’s next review | To-do this week, Orders | Review, change, approve |
| Hold | Can wait for a later review | Upcoming Schedule | View |
| Needs DC stock | No stock figure for the run week | Missing DC Stock | Add stock in Weekly inputs |
| Delisted | Item master status | Master Table | View remaining and incoming stock |

### State transitions

Planning run states

Item decision states

Purchase order states

| Record | From | To | Trigger | Guard |
| --- | --- | --- | --- | --- |
| Run | queued | running | Worker picks it up | Only one active run at a time |
| Run | running | published | Plan saved | All in one transaction. The old run becomes superseded. |
| Run | running | failed | Error, or no heartbeat for 2 minutes | The last published plan stays live |
| Decision | to review | approved | Approve | Version matches. Reason given if the quantity changed. |
| Decision | approved | to review | Undo | Cancels the supplier’s PO if it is still Approved |
| Decision | approved | to review | Rerun changes the recommendation | Done in the publish transaction |
| PO | to approve | approved | Approve PO | All items approved, MOV met, value above 0 |
| PO | approved | cancelled | Undo, or a rerun changes an item | Status is still Approved |
| PO | approved | in transit, then received | Status update | Can’t go backwards |

“To approve” is not stored. It means the supplier has items to order and no live PO.

### Edge cases and failures

| Stage | What happens | System response |
| --- | --- | --- |
| Inputs | File has an unknown item, a wrong week or a missing column | File is rejected with up to 5 row messages. Existing rows stay. |
| Inputs | Inputs change after a run | Page says “Inputs have changed. Run again to update.” |
| Run | Nothing changed since the last run | Existing run is returned. No new run is created. |
| Run | Worker stops halfway | Run fails after 2 minutes without a heartbeat. The planner can start again. |
| Run | Qwen4 is unavailable | Standard text is used. Quantities are not affected. |
| Simulation | Every cycle from 1 to 8 weeks runs out of stock | The cycle with the smallest shortage is used, with `decision_reason` set to `no_safe_cycle` |
| Simulation | Forecast is 0 in every week | No order. Cover is shown as empty, not infinite. |
| Solver | WAC is missing or 0 | Item master import is rejected, because MOV can’t be checked |
| Review | Two planners approve the same item | Second save is refused with the current version |
| Review | All items for a supplier are set to 0 | Items count as reviewed. No PO is created. |
| Review | A new week starts with items not approved | They are planned again in the new run, usually as Late |
| PO | A changed quantity drops the order below the MOV | PO is blocked and shows the shortfall |

## 2. Project structure

```
indent-planner/
├── apps/
│   ├── web/                        React app. Shows state, never applies business rules
│   │   └── src/
│   │       ├── routes/             One file per page, URL holds the filters
│   │       │   ├── index.tsx           Dashboard
│   │       │   ├── inputs.$kind.tsx    Weekly inputs
│   │       │   ├── orders.tsx
│   │       │   ├── master.tsx          Item List and Supplier Master
│   │       │   └── purchase-orders.tsx
│   │       ├── features/           plan/ item/ inputs/ purchase-orders/ calendar/
│   │       ├── components/ui/      shadcn/ui source files
│   │       ├── lib/
│   │       │   ├── api.gen.ts          Generated from OpenAPI. Never edited by hand
│   │       │   ├── api.ts              Client, query keys, error handling
│   │       │   └── csv.ts              PO export
│   │       └── test/               MSW handlers and fixtures
│   └── api/                        FastAPI. HTTP, transactions, permissions
│       └── src/api/
│           ├── main.py
│           ├── schemas.py              Pydantic models, the contract
│           ├── routers/                plan, inputs, runs, master, purchase_orders
│           ├── services/               One function per use case, owns the transaction
│           └── queries/                SQL files, the only place with SQL for reads
├── packages/
│   └── planning/                   Pure rules. No database, HTTP, files or clock
│       ├── src/planning/
│       │   ├── simulate.py             Projection, order-by week, units needed
│       │   ├── safety_stock.py
│       │   ├── review_cycle.py
│       │   ├── solver.py               Case, MOQ, layer, brand MOQ, MOV, delay
│       │   └── engine.py               Runs the rules in order
│       └── tests/
├── pipeline/                       Worker and training
│   ├── src/pipeline/
│   │   ├── worker.py                   Takes queued runs, sends heartbeats
│   │   ├── plan_run.py                 Predict, plan, publish
│   │   ├── train.py                    Backtest, choose, save to MLflow
│   │   ├── clean.py  features.py  forecast.py
│   │   └── llm/                        Optional wording
│   └── tests/
├── db/
│   ├── migrations/                 Numbered SQL files, forward only
│   └── seed/                       Calendar weeks and demo data
├── tests/
│   ├── golden/                     Prototype inputs and expected results
│   ├── contract/                   OpenAPI against the running API
│   └── e2e/                        Playwright
├── openapi.json                    Exported in CI and committed
├── pyproject.toml  uv.lock         Python workspace
├── package.json  package-lock.json
└── .env.example
```

### Who owns what

| Module | Owns | Must not |
| --- | --- | --- |
| `packages/planning` | Every formula and rule. Same input always gives the same output. | Read the clock, database or environment |
| `pipeline` | Loading inputs, prediction, calling the rules, publishing, training | Repeat a planning formula |
| `apps/api` | Validation, transactions, versions, audit rows, error codes | Repeat a planning formula, or train models |
| `apps/web` | Layout, filters, unsaved edits, CSV export | Decide a status, safety stock or recommendation |
| `db/migrations` | Tables, keys, checks, indexes | Contain planning logic |

The web app does two small sums while the planner types: the difference from the recommendation, and cases × case pack × WAC. The API works out both again on save.

### Keeping contracts in sync

1. `apps/api/src/api/schemas.py` is the source of truth. FastAPI exports `openapi.json` from it.
2. `openapi-typescript` turns that file into `api.gen.ts`, so a renamed field breaks the web build.
3. CI regenerates both files and fails if they differ from the committed copies.
4. Contract tests load the same golden files as the Python tests, so the web mocks can’t drift from real results.
5. Database checks repeat the rules that must never break, such as a reason for every change.

```
uv run python -m api.export_openapi > openapi.json
npx openapi-typescript openapi.json -o apps/web/src/lib/api.gen.ts
git diff --exit-code openapi.json apps/web/src/lib/api.gen.ts
```

## 3. System design and architecture

Heavy work runs in a worker and is saved as a finished plan. Pages read that plan, so they load quickly. The planning rules live in one Python package that the worker and the API both use.

Architecture

| Part | Responsibility | Runs as |
| --- | --- | --- |
| Web app | Pages, filters, unsaved edits, CSV export | Static site with a server for the first page load |
| API | Contract, validation, saving, queueing runs, one-supplier recalculation | FastAPI service |
| Worker | Weekly planning runs, taken one at a time from `planning_runs` | Long-running container from the same image as the API |
| Training job | Backtest, choose the best model, save it | Scheduled, after the new sales are saved |
| Postgres | Inputs, plans, decisions, POs, audit | Supabase, only as a database |
| MLflow | Experiments, model versions, accuracy | Small private service with object storage |
| Qwen4 | Optional wording from finished numbers | External API, called by the worker only |

Weekly data is small, about 95,000 plan rows a run, so plain Postgres tables with a week key are enough. No time-series extension is needed.

### What runs when

| Action | Runs | Target | How |
| --- | --- | --- | --- |
| Typing a quantity | In the browser | Instant | Difference and order value only |
| Approving an item | API, one transaction | Under 200 ms | Version check, save, audit row |
| Previewing a forecast change | API, nothing saved | Under 300 ms | Recalculates one supplier in memory |
| Saving a forecast change | API, one transaction | Under 500 ms | Saves the override and replans that supplier |
| Run AI suggestions | Worker | Under 2 minutes | Predict and plan every item |
| Training | Separate job | Under 60 minutes | Backtests and final fit |

Targets are for 3,518 items and 307 suppliers, measured at the 95th percentile. Section 6 has the measurements behind them.

Weekly run, step by step

### Data consistency

- **Publishing is one transaction.** Pages see the old week or the new one, never a mix.
- **One active run.** A partial unique index allows only one queued or running row.
- **Inputs are frozen per run.** `input_snapshot` stores the import id used for each input, and `input_hash` detects a repeat run.
- **Weekly inputs are saved whole.** A save replaces all rows of that kind for that week, or none.

### Several planners, and reruns

- Every decision, supplier plan and PO has a `version`. A save with an old version gets a 409.
- Approving an item, changing a forecast and approving a PO all lock the supplier plan row first. A PO can’t be approved while one of its items is changing.
- The worker writes plan tables and never writes `item_decisions`, except to carry approvals over when it publishes.
- Publishing locks the old run, so an approval can’t land on a plan that is being replaced.

Two planners save the same item

### Audit trail

Every save writes one `audit_log` row in the same transaction: who, when, what changed, the old values and the new ones. A trigger blocks edits and deletes. The recommendation, the final quantity and the reason are also copied into `po_lines`, so an approved PO never changes when a later run does.

### Identity without sign-in

The prototype has no sign-in, so none is specified. The company network or gateway must control access and set the `X-Planner` header. The API refuses changes without it and stores the name in the audit log. It is a label, not proof of identity, so the API must not be open to the internet.

## 4. Database schema and data model

The initial schema had 20 tables. This version has **24 tables and 201 columns**. The full DDL below was run on PostgreSQL 16 and filled with 307 suppliers, 3,518 items and 52 weekly runs.

All 24 tables

Every week column points to `calendar_weeks`. Those links are left out of the picture to keep it readable. “?” means the column can be empty and “gen” means Postgres works it out.

### Check of every initial table

| Initial table | Result | Changes |
| --- | --- | --- |
| `calendar_weeks` | Kept | Check that the date is a Monday. Year and week label are unique together. |
| `departments`, `suppliers` | Kept | Order cost can’t be negative |
| `items` | Changed | `inner` renamed to `inner_qty`, `split` to `split_qty`. Checks on case pack, lead time and WAC. |
| `order_rules` | Changed | Fixed list of rule types, and each type must have the right scope: item, brand or supplier. No duplicate rules. |
| `planner_suppliers` | Removed | No sign-in and no queue per planner |
| `safety_minimums` | Changed | Key is now item and week. The “latest `set_at` wins” rule and the empty-item default are gone. The default moved to `planning_settings`. |
| `imports` | Changed | Added `source`, `file_name`, `row_count`. Failed files are not stored, so `status` and `errors` are gone. |
| `sales_weekly` | Changed | Sales only. PARKnSHOP’s forecast and its type moved to `current_forecasts`. |
| `stock_weekly` | Changed | Added `estimated_qty` and `source` |
| `open_po_lines` | Changed | Planning week added to the key, so last week’s list is not overwritten |
| `promotions` | Changed | Overlapping dates for one item are now impossible |
| `planning_runs` | Changed | Added settings, input hash, input snapshot, who started it, heartbeat and superseded status |
| `forecasts` | Replaced | `plan_weeks` holds forecast, arrivals and stock per week. Planner changes moved to `forecast_overrides`. |
| `supplier_plans` | Changed | Added cost of each cycle, MOV, value before top-up, deferral. Removed `horizon_weeks` and `change_reason`. |
| `item_plans` | Split | Recommendation stays here. The planner’s decision moved to `item_decisions`. |
| `explanations` | Kept | Optional |
| `purchase_orders` | Changed | Added version and cancel time. One live PO per supplier and week. |
| `po_lines` | Changed | Units are calculated by Postgres. Reason is a code and a note. |
| `audit_log` | Changed | Added `entity_id`, `run_id`, `request_id`. `before` and `after` renamed. Edits blocked by a trigger. |

### Added because the prototype needs them

| Need | Where | Note |
| --- | --- | --- |
| Weeks late | `item_plans.weeks_late` | Must be above 0 when, and only when, the status is Late |
| Status and missing stock | `item_plans.status` | Includes `needs_stock`, so those items are in every run |
| Order steps | `base_cases`, `moq_cases`, `top_up_cases` | `recommended_cases` is their total |
| Supplier MOV state | `supplier_plans.mov_hkd` + live query | The current total is calculated, never stored, because it changes with each approval |
| Review cycle details | `review_weeks`, `previous_review_weeks`, `next_review`, `cycle_options` | `cycle_options` keeps cost and safety of each cycle tried |
| Override audit | `item_decisions`, `forecast_overrides`, `audit_log` | Decision now, forecast change, full history |
| POG | `sales_weekly.pog_stores` | Number of stores carrying the item that week. Needed by the model. |
| Stock source | `stock_weekly.source` | Estimate or actual |
| Accuracy per item | `item_accuracy` | One row each for the AI and the current forecast |
| Constants | `planning_settings` | A change adds a row. Old runs keep the settings they used. |

### Removed or merged

| Field | Reason |
| --- | --- |
| `item_plans.id` | Run and item are already unique |
| `item_plans.stock_status` | Depends on the week, so it is worked out from closing stock |
| `item_plans.is_due` | Same meaning as status Late or Due |
| `item_plans.final_cases`, `override_reason`, `approved_by`, `approved_at`, `version` | Moved to `item_decisions`, so a run can’t overwrite a planner |
| `supplier_plans.horizon_weeks` | The planning horizon belongs to the item, because lead time does |
| `supplier_plans.change_reason` | Merged into `decision_reason` |
| `forecasts.planner_qty`, `changed_by` | Moved to `forecast_overrides`, so changes survive a rerun |
| `imports.status`, `imports.errors` | Rows with errors are never saved |

### Keys and uniqueness

| Rule | Enforced by |
| --- | --- |
| One row per item and week, for sales, stock and minimums | Primary key (`item_code`, `week_start`) |
| One plan row per item and run, and per item, run and week | Primary keys on `item_plans` and `plan_weeks` |
| An item belongs to one supplier, and its plan can’t name another | Composite foreign key (`item_code`, `supplier_code`) |
| Each issue of PARKnSHOP’s forecast is kept | Primary key includes `issued_week` |
| One published run per week, one active run overall | Partial unique indexes on `planning_runs` |
| One live PO per supplier and week | Partial unique index. Cancelled POs stay for history. |
| A changed quantity needs a reason | Check on `item_decisions` and `po_lines` |
| No overlapping promotions | Exclusion constraint on item and date range |

An item that changes supplier needs `items` updated first. Old plans keep the old pair, so the change must be a migration step that closes open runs, not a direct edit.

### DDL

Master data

```
create extension if not exists btree_gist;

create table calendar_weeks (
  week_start  date primary key check (extract(isodow from week_start) = 1),
  label_year  int  not null,
  label_week  int  not null check (label_week between 1 and 53),
  unique (label_year, label_week)
);
create table departments (
  dept_code text primary key,
  dept_name text not null,
  bu_code   text not null,
  bu_name   text not null
);
create table suppliers (
  supplier_code text primary key,
  order_cost    numeric(10,2) not null check (order_cost >= 0),
  active        boolean not null default true
);
create table items (
  item_code     text primary key,
  supplier_code text not null references suppliers,
  dept_code     text not null references departments,
  class_code    text not null,
  brand_code    text not null,
  split_qty     int  not null check (split_qty > 0),
  inner_qty     int  not null check (inner_qty > 0),
  case_pack     int  not null check (case_pack > 0),
  lead_days     int  not null check (lead_days between 1 and 365),
  coo           text,
  wac           numeric(12,4) not null check (wac > 0),
  status        text not null default 'active' check (status in ('active','delisted')),
  unique (item_code, supplier_code)
);
create index items_supplier_idx on items (supplier_code);
create index items_dept_idx     on items (dept_code);

create table order_rules (
  id            bigint generated always as identity primary key,
  supplier_code text not null references suppliers,
  item_code     text,
  brand_code    text,
  rule_type     text not null check (rule_type in
                ('item_moq_cases','item_mov_hkd','layer_cases','brand_moq_cases','brand_mov_hkd','supplier_moq_cases','supplier_mov_hkd')),
  value         numeric(14,2) not null check (value > 0),
  source_text   text,
  foreign key (item_code, supplier_code) references items (item_code, supplier_code),
  check (case
    when rule_type in ('item_moq_cases','item_mov_hkd','layer_cases') then item_code is not null and brand_code is null
    when rule_type like 'brand%' then brand_code is not null and item_code is null
    else item_code is null and brand_code is null end),
  unique nulls not distinct (supplier_code, item_code, brand_code, rule_type)
);
create table planning_settings (
  id                    int generated always as identity primary key,
  service_factor        numeric(5,3) not null default 1.65,
  default_min_weeks     numeric(5,2) not null default 2,
  holding_rate          numeric(5,4) not null default 0.25,
  max_review_weeks      int          not null default 8 check (max_review_weeks between 1 and 52),
  watch_ratio           numeric(6,5) not null default 0.66667,
  stock_gap_alert       numeric(5,4) not null default 0.10,
  created_by            text not null,
  created_at            timestamptz not null default now()
);
```

Weekly inputs

```
create table imports (
  id          uuid primary key default gen_random_uuid(),
  week_start  date not null references calendar_weeks,
  kind        text not null check (kind in ('sales','stock','open_po','promotions','minimums','current_forecast','item_master')),
  source      text not null check (source in ('csv','typed','estimate')),
  file_name   text,
  row_count   int  not null check (row_count >= 0),
  created_by  text not null,
  created_at  timestamptz not null default now()
);
create index imports_week_kind_idx on imports (week_start, kind, created_at desc);

create table sales_weekly (
  item_code  text not null references items,
  week_start date not null references calendar_weeks,
  sales_qty  numeric(14,2) not null check (sales_qty >= 0),
  asp        numeric(12,4) check (asp > 0),
  pog_stores int  not null check (pog_stores >= 0),
  import_id  uuid not null references imports,
  primary key (item_code, week_start)
);
create index sales_week_idx on sales_weekly (week_start);

create table current_forecasts (
  item_code     text not null references items,
  week_start    date not null references calendar_weeks,
  issued_week   date not null references calendar_weeks,
  forecast_type text not null check (forecast_type in ('normal','promotion')),
  qty           numeric(14,2) not null check (qty >= 0),
  import_id     uuid not null references imports,
  primary key (item_code, week_start, issued_week)
);
create table stock_weekly (
  item_code     text not null references items,
  week_start    date not null references calendar_weeks,
  dc_available  int  not null check (dc_available >= 0),
  estimated_qty int  check (estimated_qty >= 0),
  source        text not null check (source in ('estimate','actual')),
  import_id     uuid not null references imports,
  primary key (item_code, week_start),
  check (source = 'actual' or dc_available = estimated_qty)
);
create table open_po_lines (
  week_start   date not null references calendar_weeks,
  po_ref       text not null,
  item_code    text not null references items,
  arrival_week date not null references calendar_weeks,
  qty          int  not null check (qty > 0),
  kind         text not null default 'open_po' check (kind in ('open_po','in_transit')),
  import_id    uuid not null references imports,
  primary key (week_start, po_ref, item_code, arrival_week)
);
create index open_po_item_idx on open_po_lines (week_start, item_code, arrival_week) include (qty);

create table promotions (
  item_code   text not null references items,
  week_start  date not null references calendar_weeks,
  week_end    date not null references calendar_weeks,
  mechanic    text not null check (mechanic in ('price_cut','multi_buy','bundle')),
  promo_price numeric(12,4) not null check (promo_price > 0),
  import_id   uuid not null references imports,
  primary key (item_code, week_start),
  check (week_end >= week_start),
  constraint promotions_no_overlap exclude using gist
    (item_code with =, daterange(week_start, week_end, '[]') with &&)
);
create table safety_minimums (
  item_code  text not null references items,
  week_start date not null references calendar_weeks,
  min_weeks  numeric(5,2) not null check (min_weeks between 0 and 26),
  import_id  uuid not null references imports,
  primary key (item_code, week_start)
);
```

Weekly plan

```
create table planning_runs (
  id             uuid primary key default gen_random_uuid(),
  week_start     date not null references calendar_weeks,
  settings_id    int  not null references planning_settings,
  status         text not null default 'queued' check (status in
                 ('queued','running','published','superseded','failed')),
  step           text,
  input_hash     text not null,
  input_snapshot jsonb not null,
  model_version  text,
  wape           numeric(8,5),
  bias           numeric(8,5),
  error          text,
  started_by     text not null,
  created_at     timestamptz not null default now(),
  heartbeat_at   timestamptz,
  published_at   timestamptz,
  check ((status in ('published','superseded')) = (published_at is not null))
);
create unique index one_published_run_per_week on planning_runs (week_start) where status = 'published';
create unique index one_active_run             on planning_runs ((true))     where status in ('queued','running');
create index runs_latest_idx on planning_runs (published_at desc) where status = 'published';

create table forecast_overrides (
  item_code  text not null references items,
  week_start date not null references calendar_weeks,
  qty        numeric(14,2) not null check (qty >= 0),
  reason     text,
  changed_by text not null,
  changed_at timestamptz not null default now(),
  version    int  not null default 1,
  primary key (item_code, week_start)
);
create table supplier_plans (
  run_id                uuid not null references planning_runs,
  supplier_code         text not null references suppliers,
  review_weeks          int  not null check (review_weeks >= 1),
  previous_review_weeks int,
  next_review           date not null references calendar_weeks,
  cycle_options         jsonb not null,
  mov_hkd               numeric(14,2),
  value_before_mov      numeric(14,2) not null check (value_before_mov >= 0),
  action                text not null check (action in ('none','order','top_up','delay')),
  deferred_until        date references calendar_weeks,
  decision_reason       text,
  version               int  not null default 1,
  primary key (run_id, supplier_code),
  check ((action = 'delay') = (deferred_until is not null))
);
create table item_plans (
  run_id           uuid not null references planning_runs,
  item_code        text not null,
  supplier_code    text not null,
  status           text not null check (status in ('late','due','hold','needs_stock','delisted')),
  order_by         date references calendar_weeks,
  weeks_late       int  not null default 0 check (weeks_late >= 0),
  arrival_week     date references calendar_weeks,
  dc_stock         int,
  open_po_units    int,
  weekly_forecast  numeric(14,2),
  demand_std       numeric(14,2),
  forecast_error   numeric(14,2),
  ai_safety_units  int,
  min_safety_units int,
  safety_units     int generated always as (greatest(ai_safety_units, min_safety_units)) stored,
  horizon_weeks    numeric(6,2),
  cover_weeks      numeric(8,2),
  raw_units        int,
  base_cases       int not null default 0 check (base_cases >= 0),
  moq_cases        int not null default 0 check (moq_cases >= base_cases),
  top_up_cases     int not null default 0 check (top_up_cases >= 0),
  recommended_cases int generated always as (moq_cases + top_up_cases) stored,
  case_pack        int not null,
  wac              numeric(12,4) not null,
  primary key (run_id, item_code),
  foreign key (run_id, supplier_code)    references supplier_plans (run_id, supplier_code),
  foreign key (item_code, supplier_code) references items (item_code, supplier_code),
  check (status in ('needs_stock','delisted') or (order_by is not null and dc_stock is not null
         and safety_units is not null and raw_units is not null)),
  check ((status = 'late') = (weeks_late > 0)),
  check (status in ('late','due') or moq_cases + top_up_cases = 0)
);
create index item_plans_queue_idx    on item_plans (run_id, status, order_by, item_code);
create index item_plans_supplier_idx on item_plans (run_id, supplier_code);

create table plan_weeks (
  run_id       uuid not null,
  item_code    text not null,
  week_start   date not null references calendar_weeks,
  ai_qty       numeric(14,2) not null check (ai_qty >= 0),
  final_qty    numeric(14,2) not null check (final_qty >= 0),
  is_promotion boolean not null default false,
  arriving_qty int not null default 0,
  closing_base numeric(14,2),
  primary key (run_id, item_code, week_start),
  foreign key (run_id, item_code) references item_plans
);
create table item_accuracy (
  run_id    uuid not null,
  item_code text not null,
  model     text not null check (model in ('ai','current')),
  weeks     int  not null check (weeks > 0),
  wape      numeric(8,5),
  bias      numeric(8,5),
  primary key (run_id, item_code, model),
  foreign key (run_id, item_code) references item_plans
);
create table item_decisions (
  run_id      uuid not null,
  item_code   text not null,
  plan_cases  int  not null,
  final_cases int  not null check (final_cases >= 0),
  reason_code text check (reason_code in
              ('promo','meet_mov','festive_demand','stock_count','space_limit','other')),
  reason_note text check (length(reason_note) <= 120),
  approved_by text,
  approved_at timestamptz,
  version     int not null default 1,
  primary key (run_id, item_code),
  foreign key (run_id, item_code) references item_plans,
  check (final_cases = plan_cases or reason_code is not null),
  check (reason_note is null or reason_code = 'other'),
  check ((approved_by is null) = (approved_at is null))
);
create table explanations (
  run_id         uuid not null references planning_runs,
  subject        text not null,
  topic          text not null check (topic in ('safety_stock','review_cycle')),
  body           text not null,
  facts          jsonb not null,
  source         text not null check (source in ('qwen','standard')),
  prompt_version int  not null,
  primary key (run_id, subject, topic)
);
```

Orders and audit

```
create table purchase_orders (
  id            uuid primary key default gen_random_uuid(),
  po_no         text not null,
  run_id        uuid,
  supplier_code text not null references suppliers,
  order_week    date not null references calendar_weeks,
  status        text not null default 'approved' check (status in
                ('approved','in_transit','received','cancelled')),
  order_value   numeric(14,2) not null check (order_value > 0),
  approved_by   text not null,
  approved_at   timestamptz not null default now(),
  cancelled_at  timestamptz,
  version       int not null default 1,
  foreign key (run_id, supplier_code) references supplier_plans (run_id, supplier_code),
  check ((status = 'cancelled') = (cancelled_at is not null))
);
create unique index one_live_po_per_supplier_week on purchase_orders (order_week, supplier_code) where status <> 'cancelled';
create unique index live_po_no                    on purchase_orders (po_no) where status <> 'cancelled';
create index po_supplier_idx on purchase_orders (supplier_code, order_week desc);

create table po_lines (
  po_id        uuid not null references purchase_orders,
  item_code    text not null references items,
  arrival_week date not null references calendar_weeks,
  case_pack    int  not null check (case_pack > 0),
  wac          numeric(12,4) not null check (wac > 0),
  ai_cases     int  not null check (ai_cases >= 0),
  final_cases  int  not null check (final_cases > 0),
  ai_qty       int  generated always as (ai_cases * case_pack) stored,
  final_qty    int  generated always as (final_cases * case_pack) stored,
  reason_code  text,
  reason_note  text,
  primary key (po_id, item_code),
  check (final_cases = ai_cases or reason_code is not null)
);
create index po_lines_item_idx on po_lines (item_code, arrival_week);

create table audit_log (
  id         bigint generated always as identity primary key,
  at         timestamptz not null default now(),
  actor      text not null,
  action     text not null,
  entity     text not null,
  entity_id  text not null,
  run_id     uuid references planning_runs,
  old_values jsonb,
  new_values jsonb,
  request_id text not null
);
create index audit_entity_idx on audit_log (entity, entity_id, at desc);
create function audit_is_append_only() returns trigger language plpgsql as
$$ begin raise exception 'audit_log is append only'; end $$;
create trigger audit_no_change before update or delete on audit_log
  for each row execute function audit_is_append_only();
```

### Reading weekly data quickly

Every read starts from one `run_id`, so the database never scans other weeks. Timings are from the filled test database, with 1.2 million `plan_weeks` rows.

| Read | Index used | Time |
| --- | --- | --- |
| Items to order, first 50 of 879 | `item_plans_queue_idx` (run, status, order-by, item) | 2.1 ms |
| Supplier groups with MOV totals, 307 suppliers | `item_plans_queue_idx` + `supplier_plans` key | 3.0 ms |
| 27 projected weeks for one item | `plan_weeks` primary key | 0.2 ms |

```
-- Supplier view: totals use the planner's quantity if there is one, otherwise the recommendation
select p.supplier_code, s.mov_hkd,
       count(*)             as items_due,
       count(d.approved_at) as items_reviewed,
       sum(coalesce(d.final_cases, p.recommended_cases) * p.case_pack * p.wac) as order_value_hkd
from item_plans p
join supplier_plans s using (run_id, supplier_code)
left join item_decisions d using (run_id, item_code)
where p.run_id = 
$1
 and p.status in ('late', 'due')
group by p.supplier_code, s.mov_hkd;

-- Item view: stock with this order added from its arrival week
select w.week_start, w.final_qty, w.arriving_qty,
       w.closing_base + case when w.week_start >= p.arrival_week
         then coalesce(d.final_cases, p.recommended_cases) * p.case_pack else 0 end as closing_units
from plan_weeks w
join item_plans p using (run_id, item_code)
left join item_decisions d using (run_id, item_code)
where w.run_id = 
$1
 and w.item_code = 
$2
order by w.week_start;
```

`plan_weeks` grows by about 95,000 rows a run, or 4.9 million rows and roughly 650 MB a year. No partitions are needed at first. Superseded runs can drop their `plan_weeks` rows after 8 weeks. Published runs are kept.

### Publishing a run

Tested with one changed item and one item that left the list. 349 of 351 approvals carried over, the two affected POs were cancelled and the third stayed approved.

```
begin;
-- 1. Block approvals on the live plan while it is replaced
select id from planning_runs where id = 
:'old'
 and status = 'published' for update;

-- 2. Carry an approval over only if the recommendation did not change
insert into item_decisions (run_id, item_code, plan_cases, final_cases, reason_code, reason_note,
                            approved_by, approved_at, version)
select n.run_id, d.item_code, d.plan_cases, d.final_cases, d.reason_code, d.reason_note,
       d.approved_by, d.approved_at, d.version + 1
from item_decisions d
join item_plans n on n.run_id = 
:'new'
 and n.item_code = d.item_code
where d.run_id = 
:'old'
 and d.approved_at is not null
  and n.status in ('late', 'due') and n.recommended_cases = d.plan_cases;

-- 3. Cancel an approved PO if any of its items changed, left the list or joined it
update purchase_orders po
set status = 'cancelled', cancelled_at = now(), version = version + 1
where po.run_id = 
:'old'
 and po.status = 'approved' and exists (
  select 1
  from (select * from item_plans where run_id = 
:'old'
 and supplier_code = po.supplier_code) o
  full join (select * from item_plans where run_id = 
:'new'
 and supplier_code = po.supplier_code) n
    using (item_code)
  where coalesce(o.recommended_cases, 0) <> coalesce(n.recommended_cases, 0));
update purchase_orders set run_id = 
:'new'
 where run_id = 
:'old'
 and status = 'approved';

-- 4. Switch
update planning_runs set status = 'superseded' where id = 
:'old'
;
update planning_runs set status = 'published', step = null, published_at = now() where id = 
:'new'
;
commit;
```

## 5. API design and data contracts

REST and JSON under `/api/v1`. **19 endpoints.** The schemas below were loaded into FastAPI, exported as OpenAPI and turned into TypeScript types without errors.

- `week` is a Monday date. Without it, the latest published week is used.
- Quantities are cases or units, as the field name says. Money is HK$ as a decimal string, to avoid rounding errors.
- Changes need the `X-Planner` header. Errors always use the `Problem` shape.

#### Plan

| Method | Path | Send | Success | Errors | Change |
| --- | --- | --- | --- | --- | --- |
| **GET** | `/plan/summary` | `week` | `PlanSummary` | 404 | New |
| **GET** | `/plan/items` | `week`, `status`, `review`, `supplier`, `dept`, `order_by`, `q`, `sort`, `cursor`, `limit` | `Page[ItemRow]` | 404 422 | Changed |
| **GET** | `/plan/suppliers` | `week`, `status`, `dept`, `q` | `SupplierGroup[]` | 404 422 | New |
| **GET** | `/plan/items/{item_code}` | `week` | `ItemDetail` | 404 | Changed |
| **POST** | `/plan/items/{item_code}/preview` | `PreviewIn` | `ItemDetail`, nothing saved | 404 422 | New |
| **PUT** | `/plan/items/{item_code}/decision` | `DecisionIn` | `DecisionOut` | 400 404 409 422 | Changed |
| **DELETE** | `/plan/items/{item_code}/decision` | `version` | `DecisionOut` | 400 404 409 | Changed |
| **PUT** | `/plan/items/{item_code}/forecast` | `ForecastIn` | `ItemDetail` | 400 404 409 422 | Changed |

#### Weekly inputs

| Method | Path | Send | Success | Errors | Change |
| --- | --- | --- | --- | --- | --- |
| **GET** | `/inputs/{kind}` | `week` | `InputTable` | 404 | New |
| **POST** | `/inputs/{kind}/parse` | `week`, CSV file up to 5 MB | `ParseResult`, nothing saved | 400 413 422 | New |
| **PUT** | `/inputs/{kind}` | `week`, `InputRowsIn` | `InputTable` | 400 409 422 | Changed |

#### Runs

| Method | Path | Send | Success | Errors | Change |
| --- | --- | --- | --- | --- | --- |
| **POST** | `/runs` | `RunIn` | 202 `RunOut`, or 200 if nothing changed | 400 409 422 | Changed |
| **GET** | `/runs/{run_id}` |  | `RunOut` | 404 | Changed |

#### Master data

| Method | Path | Send | Success | Errors | Change |
| --- | --- | --- | --- | --- | --- |
| **GET** | `/master/items` | `q`, `sort`, `cursor`, `limit` | `Page[MasterItem]` | 422 | Changed |
| **GET** | `/master/suppliers` | `q`, `cursor`, `limit` | `Page[MasterSupplier]` | 422 | Changed |

#### Purchase orders

| Method | Path | Send | Success | Errors | Change |
| --- | --- | --- | --- | --- | --- |
| **GET** | `/purchase-orders` | `week`, `supplier`, `status`, `q`, `sort`, `cursor`, `limit` | `Page[PurchaseOrder]` | 422 | Changed |
| **POST** | `/purchase-orders` | `PoIn` | 201 `PurchaseOrder` | 400 404 409 | Changed |
| **DELETE** | `/purchase-orders/{po_no}` | `version` | 204 | 400 404 409 | Changed |
| **PATCH** | `/purchase-orders/{po_no}` | `PoStatusIn` | `PurchaseOrder` | 400 404 409 | New |

### Where each screen gets its data

| Screen | Endpoints | In the initial document? |
| --- | --- | --- |
| KPI cards, inputs still needed | `GET /plan/summary` | Only as part of one large response |
| To-do, flat list | `GET /plan/items?status=late&status=due&review=to_review` | Partly |
| To-do, by supplier | `GET /plan/suppliers` | No |
| Upcoming Schedule | `GET /plan/items?status=hold` | No |
| Missing DC Stock | `GET /plan/items?status=needs_stock` | No |
| A future week in the calendar | `GET /plan/items?order_by=2027-01-04` | No |
| A past week in the calendar | `GET /purchase-orders?week=2026-12-14` | No |
| Item view | `GET /plan/items/{item_code}` | Partly. No calculation steps or cycle costs. |
| Weekly inputs | `/inputs/{kind}` | Sales only |
| Run AI suggestions | `POST /runs`, `GET /runs/{run_id}` | Yes |
| PO status after approval | `PATCH /purchase-orders/{po_no}` | No. The prototype shows the status but has no control for it. |

### Schemas

Shared types

```
from datetime import date, datetime
from decimal import Decimal
from typing import Annotated, Generic, Literal, Self, TypeVar
from uuid import UUID
from pydantic import BaseModel, ConfigDict, Field, model_validator

class Model(BaseModel):
    model_config = ConfigDict(extra="forbid", from_attributes=True)

T = TypeVar("T")
Status      = Literal["late", "due", "hold", "needs_stock", "delisted"]
StockLevel  = Literal["healthy", "watch", "warning"]
ReasonCode  = Literal["promo", "meet_mov", "festive_demand", "stock_count", "space_limit", "other"]
InputKind   = Literal["sales", "stock", "open_po", "promotions", "minimums", "current_forecast"]
PoStatus    = Literal["to_approve", "approved", "in_transit", "received"]
Cases       = Annotated[int, Field(ge=0, le=1_000_000)]
Units       = Annotated[int, Field(ge=0)]

class Week(Model):
    week_start: date                       # always a Monday
    label: str                             # "Wk 52"

class Page(Model, Generic[T]):
    rows: list[T]
    total: int
    next_cursor: str | None
```

Dashboard and Orders

```
class InputState(Model):
    kind: InputKind
    required: bool
    state: Literal["needed", "estimated", "saved", "optional"]
    saved_at: datetime | None

class PlanSummary(Model):
    week: Week
    run_id: UUID
    published_at: datetime
    is_previous_week: bool                 # true while the new week has no published run
    late_items: int                        # late and not yet approved
    due_items: int                         # due and not yet approved
    items_to_review: int
    order_value_hkd: Decimal               # every late or due item, approved ones included
    inputs: list[InputState]
    inputs_changed: bool                   # saved inputs differ from the published run

class ItemRow(Model):
    item_code: str
    supplier_code: str
    dept_code: str
    dept_name: str
    status: Status
    weeks_late: int
    order_by: Week | None
    arrival: Week | None
    dc_stock: int | None
    open_po_units: int | None
    safety_units: int | None
    weekly_forecast: Decimal | None
    cover_weeks: Decimal | None
    sales_52w: Decimal
    current_wape: Decimal | None
    recommended_cases: Cases
    previous_recommended_cases: int | None # shown as "was 185"
    final_cases: Cases
    order_value_hkd: Decimal
    reason_code: ReasonCode | None
    approved: bool
    version: int                           # 0 = no decision saved yet

class MovState(Model):
    mov_hkd: Decimal | None                # null = supplier has no MOV
    order_value_hkd: Decimal
    shortfall_hkd: Decimal
    met: bool

class SupplierGroup(Model):
    supplier_code: str
    review_weeks: int
    action: Literal["none", "order", "top_up", "delay"]
    deferred_until: Week | None
    items_due: int
    items_reviewed: int
    order_cases: int
    mov: MovState
    po_no: str | None                      # set once the PO is approved
    items: list[ItemRow]
```

Item view

```
class HistoryWeek(Model):
    week: Week
    sales_qty: Decimal | None
    current_forecast_qty: Decimal | None
    ai_forecast_qty: Decimal | None
    is_promotion: bool

class ProjectionWeek(Model):
    week: Week
    opening_units: int
    open_po_units: int
    this_order_units: int
    ai_qty: Decimal
    override_qty: Decimal | None
    final_qty: Decimal                     # override if set, otherwise AI
    is_promotion: bool
    closing_units: int
    level: StockLevel

class Accuracy(Model):
    weeks: int
    wape: Decimal | None                   # null when actual sales add up to 0
    bias: Decimal | None

class SafetyFacts(Model):
    demand_std_pct: Decimal
    forecast_error_pct: Decimal
    lead_days: int
    average_weekly_sales: Decimal
    ai_units: Units
    min_weeks: Decimal
    minimum_units: Units
    units: Units

class CycleOption(Model):
    weeks: int
    yearly_cost_hkd: Decimal
    safe: bool

class CalcStep(Model):
    code: Literal["forecast", "safety", "dc_stock", "open_po", "units_needed",
                  "full_cases", "after_moq", "mov_top_up", "final"]
    quantity: int
    unit: Literal["units", "cases"]

class ItemDetail(Model):
    row: ItemRow
    lead_weeks: int
    review_weeks: int
    case_pack: int
    moq_cases: int
    wac_hkd: Decimal
    history: list[HistoryWeek]
    projection: list[ProjectionWeek]
    ai_accuracy: Accuracy
    current_accuracy: Accuracy
    safety: SafetyFacts
    cycle_options: list[CycleOption]
    calculation: list[CalcStep]
    explanations: dict[Literal["safety_stock", "review_cycle"], str]
    overrides_version: int

class DecisionIn(Model):
    final_cases: Cases
    reason_code: ReasonCode | None = None
    reason_note: Annotated[str, Field(max_length=120)] | None = None
    version: Annotated[int, Field(ge=0)]

    @model_validator(mode="after")
    def note_needs_other(self) -> Self:
        if self.reason_note and self.reason_code != "other":
            raise ValueError("reason_note is only allowed with reason_code 'other'")
        return self

class DecisionOut(Model):
    item: ItemRow
    supplier: SupplierGroup
    cancelled_po: str | None = None        # filled when an undo reopens a PO

class ForecastWeekIn(Model):
    week_start: date
    qty: Annotated[Decimal, Field(ge=0)] | None   # null = go back to the AI forecast

class ForecastIn(Model):
    weeks: Annotated[list[ForecastWeekIn], Field(min_length=1, max_length=60)]
    reason: Annotated[str, Field(max_length=120)] | None = None
    version: int

class PreviewIn(Model):
    final_cases: Cases | None = None
    weeks: list[ForecastWeekIn] = []
```

Weekly inputs

```
class RowError(Model):
    row: int                               # 1 = first data row
    field: str
    message: str

class SalesRow(Model):
    item_code: str
    sales_qty: Annotated[Decimal, Field(ge=0)]
    asp: Annotated[Decimal, Field(gt=0)] | None
    pog_stores: Units

class StockRow(Model):
    item_code: str
    dc_available: Units
    source: Literal["estimate", "actual"]

class OpenPoRow(Model):
    po_ref: Annotated[str, Field(min_length=1)]
    item_code: str
    qty: Annotated[int, Field(gt=0)]
    arrival_week: date

class PromotionRow(Model):
    item_code: str
    week_start: date
    week_end: date
    mechanic: Literal["price_cut", "multi_buy", "bundle"]
    promo_price: Annotated[Decimal, Field(gt=0)]

class MinimumRow(Model):
    item_code: str
    min_weeks: Annotated[Decimal, Field(ge=0, le=26)]

class ForecastRow(Model):
    item_code: str
    week_start: date
    forecast_type: Literal["normal", "promotion"]
    qty: Annotated[Decimal, Field(ge=0)]

InputRow = SalesRow | StockRow | OpenPoRow | PromotionRow | MinimumRow | ForecastRow

class StockEstimate(Model):
    item_code: str
    opening_units: int                     # last week
    arrived_units: int
    sold_units: int
    estimated_units: int

class InputTable(Model):
    kind: InputKind
    week: Week
    saved: bool
    rows: list[InputRow]
    estimates: list[StockEstimate] = []    # stock only

class ParseResult(Model):
    rows: list[InputRow]
    errors: list[RowError]

class InputRowsIn(Model):
    rows: list[InputRow]
    source: Literal["csv", "typed", "estimate"]
    file_name: str | None = None
```

Runs, master data, purchase orders

```
class RunIn(Model):
    week_start: date

class RunOut(Model):
    id: UUID
    week: Week
    status: Literal["queued", "running", "published", "superseded", "failed"]
    step: Literal["checking_inputs", "forecast", "safety_and_cycle", "timing", "quantity"] | None
    items_changed: int | None
    items_added: int | None
    error: str | None

class MasterItem(Model):
    item_code: str
    supplier_code: str
    coo: str | None
    split_qty: int
    inner_qty: int
    case_pack: int
    lead_days: int
    review_weeks: int | None
    safety_weeks: Decimal | None
    horizon_weeks: Decimal | None
    cover_weeks: Decimal | None
    order_by: Week | None
    current_accuracy: Accuracy
    status: Status

class MasterSupplier(Model):
    supplier_code: str
    item_codes: list[str]
    review_weeks: int | None
    previous_review_weeks: int | None
    next_review: Week | None
    following_review: Week | None
    lead_days_min: int | None
    lead_days_max: int | None
    mov_hkd: Decimal | None
    order_this_week_hkd: Decimal
    last_po_week: Week | None

class PoLine(Model):
    item_code: str
    case_pack: int
    ai_cases: Cases
    ai_qty: Units
    final_cases: Cases
    final_qty: Units
    reason_code: ReasonCode | None
    reason_note: str | None
    arrival: Week
    wac_hkd: Decimal
    value_hkd: Decimal

class PurchaseOrder(Model):
    po_no: str
    supplier_code: str
    order_week: Week
    status: PoStatus
    order_value_hkd: Decimal
    items_reviewed: int
    lines: list[PoLine]
    version: int

class PoIn(Model):
    supplier_code: str
    week_start: date

class PoStatusIn(Model):
    status: Literal["in_transit", "received"]
    version: int

class Problem(Model):
    code: str
    message: str                           # safe to show to the planner
    details: dict[str, object] = {}
    request_id: str
```

Matching TypeScript, generated

```
import type { components } from "./api.gen";

export type ItemRow    = components["schemas"]["ItemRow"];
export type DecisionIn = components["schemas"]["DecisionIn"];
export type Problem    = components["schemas"]["Problem"];

export class ApiError extends Error {
  constructor(readonly status: number, readonly problem: Problem) {
    super(problem.message);
  }
}
```

### Rules the schemas can’t show

- **Decision.** A save sets quantity, reason and approval together. `version` is 0 the first time. The quantity must be 0 or at least the item MOQ. A different quantity from the recommendation needs a `reason_code`.
- **Preview.** Unsent weeks keep their current forecast. The response has the same shape as the item detail, so the screen can swap it in.
- **Forecast.** A `qty` of null removes the override. The supplier is replanned, and approvals whose recommendation changed go back to review.
- **Inputs.** `PUT` replaces every row of that kind for the week. It is refused while a run is active.
- **Runs.** Sales, DC stock and open POs must be saved first. The same inputs return the last run with status 200.
- **PO.** The server takes quantities from saved decisions. The client only sends the supplier and week. Items with 0 cases are left out.

### Examples

#### GET /plan/summary

```
{
  "week": {
    "week_start": "2026-12-28",
    "label": "Wk 52"
  },
  "run_id": "25ee3328-65ea-44b9-b2fa-d21fe663ce04",
  "published_at": "2026-12-28T01:12:09Z",
  "is_previous_week": false,
  "late_items": 4,
  "due_items": 3,
  "items_to_review": 7,
  "order_value_hkd": "56247.80",
  "inputs": [
    {
      "kind": "sales",
      "required": true,
      "state": "saved",
      "saved_at": "2026-12-28T01:05:00Z"
    },
    {
      "kind": "stock",
      "required": true,
      "state": "saved",
      "saved_at": "2026-12-28T01:08:00Z"
    }
  ],
  "inputs_changed": false
}
```

#### PUT /plan/items/BAAJBI/decision

```
{
  "final_cases": 18,
  "reason_code": "promo",
  "reason_note": null,
  "version": 0
}
```

#### 409, someone else saved first

```
{
  "code": "version_conflict",
  "message": "Another planner changed BAAJBI. Reload to see the latest quantity.",
  "details": {
    "current_version": 2,
    "changed_by": "planner.b"
  },
  "request_id": "req_8f2c"
}
```

#### 409, order under the MOV

```
{
  "code": "below_mov",
  "message": "The IAB order is HK$4,140 below its HK$30,000 minimum.",
  "details": {
    "mov_hkd": 30000,
    "order_value_hkd": 25860,
    "shortfall_hkd": 4140
  },
  "request_id": "req_90aa"
}
```

#### One ItemRow

```
{
  "item_code": "BAAJBI",
  "supplier_code": "BBEE",
  "dept_code": "1510",
  "dept_name": "NOODLE",
  "status": "late",
  "weeks_late": 1,
  "order_by": {
    "week_start": "2026-12-21",
    "label": "Wk 51"
  },
  "arrival": {
    "week_start": "2027-03-01",
    "label": "Wk 9"
  },
  "dc_stock": 850,
  "open_po_units": 0,
  "safety_units": 180,
  "weekly_forecast": "85.91",
  "cover_weeks": "9.9",
  "sales_52w": "4980",
  "current_wape": "0.391",
  "recommended_cases": 16,
  "previous_recommended_cases": 14,
  "final_cases": 18,
  "order_value_hkd": "1296.00",
  "reason_code": "promo",
  "approved": true,
  "version": 1
}
```

#### POST /inputs/sales/parse, one bad row

```
{
  "rows": [],
  "errors": [
    {
      "row": 3,
      "field": "sales_qty",
      "message": "Sales must be a whole number, 0 or more"
    }
  ]
}
```

#### GET /runs/{run_id}

```
{
  "id": "bcb54a09-6ce3-46b4-abd3-649f95462073",
  "week": {
    "week_start": "2026-12-28",
    "label": "Wk 52"
  },
  "status": "running",
  "step": "safety_and_cycle",
  "items_changed": null,
  "items_added": null,
  "error": null
}
```

### Errors

| HTTP | Code | When |
| --- | --- | --- |
| 400 | `planner_required` | A change was sent without `X-Planner` |
| 400 | `not_csv` | The file can’t be read as CSV, or columns are missing |
| 404 | `no_published_plan` | No run has been published yet |
| 404 | `not_found` | Unknown item, run or PO. Also a supplier with nothing to order. |
| 409 | `version_conflict` | Someone else saved first. `details` has the current version. |
| 409 | `plan_replaced` | A newer run was published while the page was open |
| 409 | `items_not_approved` | PO requested before every item is approved. `details` lists them. |
| 409 | `below_mov` | Order value is under the MOV. `details` has the gap. |
| 409 | `nothing_to_order` | Every item was set to 0 |
| 409 | `po_already_live` | The supplier already has a PO this week |
| 409 | `po_sent` | PO is in transit or received, so it can’t be undone |
| 409 | `run_active` | A run is queued or running |
| 413 | `file_too_large` | CSV is over 5 MB |
| 422 | `reason_required` | Quantity changed without a reason |
| 422 | `below_moq` | Above 0 but under the item MOQ |
| 422 | `inputs_missing` | A run was requested before the required inputs were saved |
| 422 | `invalid_rows` | Input rows failed a check. `details.errors` lists them. |
| 422 | `invalid_request` | Any other field that doesn’t match the schema |

## 6. Data processing and algorithms

### Pipeline

| Step | Input | Work | Output |
| --- | --- | --- | --- |
| 1. Load | Import ids frozen for the run | Read the week’s inputs with Polars. Join on item code and check that row counts don’t change. | Typed tables |
| 2. Clean | Sales history | Remove duplicates, fill missing weeks as empty, leave out weeks with almost no sales, because they may be stock-outs | Clean weekly sales |
| 3. Features | Clean sales, promotions, item master | Recent sales, averages, trend, stores, price, promotion, category. Only facts known on the forecast date. | One row per item and week ahead |
| 4. Predict | Features, trained model | LightGBM, never below 0 | `plan_weeks.ai_qty` |
| 5. Final forecast | AI forecast, overrides | Override if there is one | `plan_weeks.final_qty` |
| 6. Safety and cycle | Final forecast, error, lead time | Formulas below, for cycles of 1 to 8 weeks | `supplier_plans`, safety stock |
| 7. Solve | Stock, arrivals, order rules | Order-by week, units needed, cases | `item_plans` |
| 8. Publish | Finished rows | Bulk load with `COPY`, then the publish transaction | Live plan |

### Forecasting model

**LightGBM makes the forecast. Qwen4 never does.** The results come from your ParkNShop notebook, run on one year of real sales and scored on weeks 41 to 52.

How a forecast becomes an order

**32.7%**  
LightGBM WAPE

**40.5%**  
Current forecast WAPE

**+4.1%**  
LightGBM bias

**+15.9%**  
Current forecast bias

Forecast error (WAPE) by weeks ahead, all tested items

Results at each item’s own lead time

| Lead time | LightGBM | Current forecast | Current, bias corrected |
| --- | --- | --- | --- |
| 1 week | 18.6% | 20.9% | 22.9% |
| 2 weeks | 25.6% | 31.2% | 28.0% |
| 3 weeks | 32.1% | 42.0% | 43.0% |
| 4 weeks | 34.9% | 44.8% | 39.3% |
| 5 weeks | 26.9% | 37.6% | 35.2% |
| 6 weeks | 35.3% | 38.2% | 36.0% |
| 7 weeks | 45.0% | 42.3% | 42.0% |
| 8 weeks | 29.9% | 46.4% | 31.3% |
| 9 weeks | 28.1% | 33.9% | 35.8% |
| 10 weeks | 33.7% | 43.6% | 38.6% |
| 11 weeks | 47.1% | 52.5% | 47.1% |
| 12 weeks | 32.7% | 36.9% | 33.6% |
| 13 weeks | 39.1% | 48.0% | 42.8% |
| 14 weeks | 42.0% | 61.0% | 52.8% |
| 15 weeks | 37.6% | 36.8% | 39.8% |
| 16 weeks | 38.1% | 37.5% | 37.0% |
| 17 weeks | 38.5% | 44.0% | 32.7% |
| 18 weeks | 71.7% | 98.6% | 81.8% |
| 19 weeks | 50.4% | 51.5% | 51.3% |

| Input | What the model sees | Share of learning |
| --- | --- | --- |
| Recent sales | Last 4 weeks, averages over 4, 8 and 13 weeks, trend and spread | 60% |
| Current forecast | PARKnSHOP’s own forecast for the target week | 36% |
| Item details | Brand, department, class, supplier, country | About 2% |
| Stores, price and promotion | Store count, last price, planned promotion, past promotion lift | About 1% |

Test calendar for a 10-week lead time. The gap keeps unseen weeks unseen.

- **Two versions exist.** The notebook trains one model per week ahead, 1 to 19, and was tested on real sales. The pipeline code uses one model for all weeks and has only run on made-up sales. The notebook’s method should replace it.
- **Longest horizon.** Lead time plus an 8-week cycle can pass 19 weeks. Later weeks use the last model’s level until more history exists.
- **Fallbacks.** 448 of 3,518 items lack 52 valid weeks. They use the typical sales of similar items. If a model does worse than the 8-week average, the average is used.
- **One year of data** can’t teach yearly seasons. Lunar New Year needs planner checks.
- **Safety stock** uses each item’s own back-test error, so better forecasts lower stock.

### Formulas

| Name | Formula | Notes |
| --- | --- | --- |
| Lead weeks, L | ⌈lead days ÷ 7⌉ | 61 days becomes 9 weeks. The displayed horizon uses the exact 8.7. |
| Closing stock, week t | opening + Σ arrivals − Σ final forecast, from week 0 to t | Week 0 is the run week |
| AI safety stock | 1.65 × max(demand spread, forecast error) × √(L + T) | T = review cycle in weeks. 1.65 gives about 95% service. |
| Safety stock | max(AI level, ⌈minimum weeks × average weekly forecast⌉) | The planner sets the minimum only |
| Yearly cycle cost | order cost × 52 ÷ T + weekly value × T ÷ 2 × 25% | Weekly value at WAC. A cycle that runs out of stock is not allowed. |
| Order-by week | first week closing below safety stock − L | 0 = this week. Negative = weeks late. |
| Due | order-by week \< T | Waiting for the next review would be too late |
| Units needed | ⌈forecast over L + T weeks + safety stock − stock − arrivals in those weeks⌉ | 0 or less means no order |
| Planning horizon | lead days ÷ 7 + T + safety stock ÷ average weekly forecast | Safety stock is already in units needed, so it is not added twice |
| Order value | Σ cases × case pack × WAC | Never the selling price |
| WAPE, bias | Σ\|forecast − actual\| ÷ Σ actual, and Σ(forecast − actual) ÷ Σ actual | Empty when actual sales add up to 0 |

**Stock level by week.** Healthy is at or above safety stock. Watch is from two thirds of it. Warning is below that.

### Simulation code

Plain arrays, one row per item and one column per week. It gives the same units needed and order-by weeks as the prototype for all 20 sample plans, when week 0 is set to the prototype’s first week.

```
import numpy as np

def project(stock, arrivals, demand):
    """Closing stock by item and week. Column 0 is the run week."""
    return stock[:, None] + np.cumsum(arrivals - demand, axis=1)

def order_by_week(closing, safety, lead_weeks):
    """Week offset to order by. 0 = run week, negative = weeks late."""
    below = closing < safety[:, None]
    breach = np.where(below.any(axis=1), below.argmax(axis=1), closing.shape[1])
    return breach - lead_weeks

def units_needed(stock, arrivals, demand, safety, lead_weeks, review_weeks):
    """Demand over lead time + review cycle, plus safety stock, less stock and arrivals in time."""
    weeks = np.arange(demand.shape[1])[None, :]
    covered = weeks < (lead_weeks + review_weeks)[:, None]
    net = ((demand - arrivals) * covered).sum(axis=1)
    return np.ceil(net + safety - stock - 1e-9).astype(int)
```

### Solver code

Gives the same cases as the prototype for all 8 sample supplier orders. It also covers layers, brand MOQ and delay.

```
from dataclasses import dataclass
from math import ceil

EPS = 1e-9

@dataclass
class Line:
    item_code: str
    order_by: int              # weeks from the run week
    raw_units: int
    case_pack: int
    wac: float
    moq_cases: int = 0
    layer_cases: int = 1
    brand: str = ""
    cases: int = 0
    top_up: int = 0

    @property
    def total(self) -> int:
        return self.cases + self.top_up

    @property
    def case_value(self) -> float:
        return self.case_pack * self.wac

    def add(self, cases: int) -> None:
        """Adds cases, then rounds the line up to full layers."""
        self.top_up += cases
        self.top_up += -self.total % self.layer_cases

def solve(lines: list[Line], review_weeks: int, mov: float = 0,
          brand_moq: dict[str, int] | None = None) -> tuple[str, int | None]:
    """Fills cases and top_up. Returns the action and, for a delay, the week to review again."""
    due = [x for x in lines if x.order_by < review_weeks and x.raw_units > 0]
    if not due:
        return "none", None
    for x in due:                                             # 1. case, 2. item MOQ, 3. layer
        x.cases = max(ceil(x.raw_units / x.case_pack), x.moq_cases)
        x.cases += -x.cases % x.layer_cases
    soonest = sorted(due, key=lambda x: (x.order_by, x.item_code))
    for brand, minimum in (brand_moq or {}).items():          # 4. brand MOQ
        group = [x for x in soonest if x.brand == brand]
        if group and (gap := minimum - sum(x.total for x in group)) > 0:
            group[0].add(gap)
    short = mov - sum(x.total * x.case_value for x in due)    # 5. supplier MOV
    if short <= EPS:
        return "order", None
    if soonest[0].order_by > 0:                               # waiting makes nothing late
        for x in due:
            x.cases = x.top_up = 0
        return "delay", soonest[0].order_by
    soonest[0].add(ceil(short / soonest[0].case_value - EPS))
    return "top_up", None
```

### MOQ and MOV rules

| Case | Example | Result |
| --- | --- | --- |
| Item MOQ | BDGJAB needs 92 cases, MOQ 150 | 150 cases |
| Full layers | 25 cases, 20 per layer | 40 cases |
| Brand MOQ | Three items need 30 cases each, brand MOQ 110 | 20 cases added to the item running short soonest |
| MOV met | BBEE is HK$6,312 against HK$5,000 | No change |
| MOV short, an item is due now or late | IAB is HK$25,860 against HK$30,000 | 25 cases of BDGJAB added, HK$30,035 |
| MOV short, first item is due in 2 weeks | HK$200 against HK$5,000 | Delayed 2 weeks |
| Top-up breaks a layer | 250 cases needed, 20 per layer | Rounded up to 260 |

Container rules, such as “20ft container only” for BAEFAA, are stored as text in `source_text` and shown to the planner. They can’t be solved without carton sizes.

### Performance

| Work | Measured | Size |
| --- | --- | --- |
| Whole planning step, current Python version | 0.25 s | 3,518 items, 307 suppliers |
| Projection, timing and units for 8 cycles, array version | 16 ms | 3,518 items × 60 weeks |
| Replan one supplier | 0.8 ms median, 0.9 ms at 95% | About 11 items |
| Replan one very large supplier | 13 ms | 200 items |
| Train, backtest 3 recipes, forecast and plan | 74 s | 240 made-up items |

- Planning is fast enough to replan a supplier while the planner waits. Loading and saving take longer than the rules.
- Training is the slow part. If time grows in line with items, 3,518 items need about 18 minutes, so it must not run behind the Run button.
- `COPY` loads the 95,000 `plan_weeks` rows. Indexes stay in place because the volume is small.
- Fixed seeds, sorted input and one LightGBM thread setting per environment keep reruns identical.

## 7. Frontend implementation

The prototype is one HTML file with plain JavaScript. The production app keeps its layout and rebuilds it as React components.

### Component tree

```
AppShell                            brand, nav with counts, calendar, week strip
├── TopBar                          run status, Weekly inputs, Run AI suggestions
├── CalendarPanel / WeekStrip       full sidebar / small sidebar
├── DashboardPage
│   ├── KpiCards                    Late, Due, Est. order value. The first two filter the list
│   ├── TodoToolbar                 Flat List | By Supplier, search, supplier, department
│   ├── TodoTable                   ItemTableRow, SupplierGroupRow with MOV state
│   ├── UpcomingSection             collapsible, status = hold
│   ├── MissingStockSection         collapsible, status = needs_stock
│   └── WeekPanel                   replaces the list for a past or future week
├── InputsPage
│   ├── InputTabs                   five kinds with their state
│   ├── InputTable                  editable rows, row errors
│   └── CsvUpload, TemplateButton
├── OrdersPage                      OrderFilters, OrdersTable
├── MasterPage                      Item List | Supplier Master
├── PurchaseOrdersPage              PoFilters, WeekGroup > PoGroup > PoLines, ExportButton
└── ItemDialog                      opened by ?item=DGEHID, on any page
    ├── ItemHeader                  status, previous, next, close
    ├── ForecastChart, AccuracyFigures
    ├── ProjectionTable             week by week, forecast override cells
    ├── SafetyStockPanel, ReviewCyclePanel
    ├── CalculationTable, TimingPanel
    └── ActionBar                   always at the bottom, Approve at the far right
```

### From prototype code to components

| Prototype | Production | Change |
| --- | --- | --- |
| `plan()`, `planSupplier()`, `safety()`, `need()` | `packages/planning` | Removed from the browser |
| `S.it`, `S.po`, `S.in` | `item_decisions`, `purchase_orders`, input tables | Saved on the server |
| `drawDash()`, `todoRow()`, `supRow()` | `DashboardPage`, `TodoTable` | Data from the plan endpoints |
| `drawItem()`, `chart()`, `calc()` | `ItemDialog` and its parts | Adds forecast override and preview |
| `drawIn()`, `checkIn()`, `readCsv()` | `InputsPage` | Checks run on the server, simple ones also in the browser |
| `drawHist()`, `csv()` | `PurchaseOrdersPage`, `lib/csv.ts` | Export stays in the browser |
| `runAI()` | `useStartRun()`, `useRun()` | Real steps instead of timed messages |

### Where state lives

| State | Lives in | Example |
| --- | --- | --- |
| Server data | TanStack Query cache | Plan, item detail, inputs, POs |
| Filters, grouping, week, tab, open item | URL | `/?status=late&group=supplier&item=DGEHID` |
| Unsaved edits | The component | Order quantity, reason, typed input rows |
| Small preferences | Browser storage | Sidebar size, open sections |

There is no global store. Keeping filters in the URL means Back works and a planner can share a view.

### Cache and refresh

```
export const keys = {
  summary:   (week: string) => ["plan", week, "summary"] as const,
  items:     (week: string, f: ItemFilters) => ["plan", week, "items", f] as const,
  suppliers: (week: string, f: ItemFilters) => ["plan", week, "suppliers", f] as const,
  item:      (week: string, code: string) => ["plan", week, "item", code] as const,
  inputs:    (week: string, kind: InputKind) => ["inputs", week, kind] as const,
  orders:    (f: PoFilters) => ["purchase-orders", f] as const,
};

export function useApprove(week: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ code, body }: { code: string; body: DecisionIn }) => api.saveDecision(code, body),
    onSettled: () => Promise.all([
      qc.invalidateQueries({ queryKey: ["plan", week] }),
      qc.invalidateQueries({ queryKey: ["purchase-orders"] }),
    ]),
  });
}
```

| After | Refresh |
| --- | --- |
| Approve, undo or change a forecast | Everything under `["plan", week]`, and purchase orders |
| Approve or undo a PO | Purchase orders, summary and supplier groups |
| Save an input | That input, the DC stock estimate and the summary |
| Run published | Everything. The screen keeps the old plan until the new one has loaded. |

Approval waits for the server instead of showing success early, because it can be refused by the version, MOQ or a new run. The next item is loaded in advance, so moving on feels instant.

### Interactions

| Flow | Behaviour |
| --- | --- |
| KPI card | Late and Due switch a filter on and off. Est. order value clears it. The value always covers every item to order, filtered or not. |
| Flat List or By Supplier | Same rows and filters. Supplier rows show item count, reviewed count, cases, value and MOV state. Totals cover the whole supplier, even when a filter hides some items. |
| Opening an item | Keeps the order of the list it came from for Previous, Next and the arrow keys. Focus moves into the dialog and returns to the row on close. |
| Changing the quantity | Difference, final quantity and value update as the planner types. Reason becomes required when the difference is not 0. |
| Approving | Saves, then opens the next item to review. When none are left, the dialog closes with a message. |
| Changing a forecast | Edit a week’s Forecast Sales. After a 300 ms pause, a preview updates stock, order-by week and quantity. Save keeps it, Reset returns to the AI figure. |
| Conflict | The dialog stays open, shows who saved and offers Reload. The planner’s typed quantity is kept until then. |
| Running the AI | Button shows the real step and polls every 2 seconds. Approvals stay possible until the new plan is published. |

### Item view layout

| Width | Layout |
| --- | --- |
| Over 1140 px | Three columns: forecast graph and weekly stock, reasoning, calculation. Fits without scrolling from 1280 × 680. |
| 761 to 1140 px | Forecast on top, two columns below, page scrolls |
| 760 px or less | One column. The weekly table scrolls sideways. |

The action bar stays at the bottom at every width. The chart is drawn as SVG with a text label for each week, and the table below holds the same numbers for screen readers.

## 8. Libraries, dependencies and tooling

Python versions come from the engine’s `uv.lock`, plus the current release for packages not used there yet. Web versions are the current npm releases on Dec 31, 2026. The prototype itself uses no libraries.

### Web app

| Library | Version | Role | Why |
| --- | --- | --- | --- |
| Node.js | 22.24 | Build and server | Long-term support. TanStack Start needs 22.12 or later. |
| React | 19.3.1 | UI | Works with every library below |
| TanStack Start, Router | 1.170.3, 1.172.1 | Routing, first page load | Typed URL filters, which hold most of this app’s state |
| TanStack Query | 5.109.0 | Server data | Caching, polling and refresh after a save |
| TanStack Table | 9.3.8 | Table logic | Sorting and grouping without imposed styling |
| Tailwind CSS | 4.3.5 | Styling | Design values in one place |
| shadcn/ui, Radix | CLI 4.24.1, 1.10.1 | Dialog, select, tooltip | Accessible parts, copied into the project and restyled flat |
| TypeScript | 5.9.3 | Types | **Not 7.x.** `openapi-typescript` 7.13 only supports version 5. |
| openapi-typescript, openapi-fetch | 7.13.0, 0.17.0 | API types and client | Breaks the build when the contract changes |
| Vite | 8.4.6 | Build tool | Required by TanStack Start |

### Backend, planning and worker

| Library | Version | Role | Why |
| --- | --- | --- | --- |
| Python | 3.13 | Runtime | Engine tests pass on it. 3.12 is the minimum. |
| uv | 0.11.32 | Workspace and lock file | One lock file for the API, rules and worker |
| FastAPI, Uvicorn | 0.169.1, 0.58.0 | API | OpenAPI comes from the same models that check requests |
| Pydantic | 2.14.4 | Contracts | Clear errors and strict fields |
| psycopg | 3.3.11 | Postgres driver | `COPY` for bulk loads and plain SQL for locks. An ORM would hide both. |
| Polars | 2.2.0 | Data preparation | Fast joins and window functions with strict types |
| NumPy | 2.5.5 | Stock simulation | Item by week arrays |
| LightGBM | 4.7.0 | Forecast | Good on tables with categories. Trains on a normal CPU. |
| MLflow | 3.19.0 | Experiments and model versions | Shows which model made which plan |
| openai | 3.76.1 | Client for Qwen4 | Qwen4 offers a compatible API. Optional. |
| python-multipart, PyYAML | 0.0.37, 6.0.5 | CSV upload, prompts | Needed by FastAPI uploads and the prompt file |

### Database

| Part | Version | Role | Why |
| --- | --- | --- | --- |
| PostgreSQL | 15 or later | Storage | `unique nulls not distinct` needs 15. The DDL was tested on 16. |
| btree_gist | Included | Stops overlapping promotions | Lets one constraint combine item and date range |

Not used, on purpose: TimescaleDB (too little data), a message queue (Postgres row locks are enough for one run at a time), Redis, Airflow, a chart library and a global state store.

### Tests and quality

| Tool | Version | Used for |
| --- | --- | --- |
| pytest, Hypothesis | 9.2.0, 6.179.0 | Rules, data checks, random edge cases |
| Schemathesis | 4.36.5 | API against its own OpenAPI file |
| Testcontainers | 4.16.0 | Real Postgres in tests |
| Vitest, Testing Library, MSW | 5.1.2, 16.3.3, 3.0.13 | Components with mocked API |
| Playwright | 1.66.1 | Full flows in a browser |
| Ruff, Pyright | 0.17.8, 1.1.414 | Python style and types |

### Setup

```
# Python 3.13, Node 22, PostgreSQL 15+
uv sync --all-packages
npm ci
createdb indent && for f in db/migrations/*.sql; do psql indent -v 
ON_ERROR_STOP
=1 -f "
$f
"; done
uv run --package api      uvicorn api.main:app --reload
uv run --package pipeline python -m pipeline.worker
npm run dev -w apps/web

# .env, server only
DATABASE_URL
=             # app role: no DDL, no update or delete on audit_log
MLFLOW_TRACKING_URI
=
QWEN_API_KEY
=             # optional
QWEN_BASE_URL
=
QWEN_MODEL
=qwen4-max
```

- Commit both lock files. CI installs with `uv sync --locked` and `npm ci`.
- LightGBM needs the OpenMP system library, `libgomp1`, in slim Linux images.
- MLflow brings in FastAPI and Pydantic too, so upgrade them together and rerun the contract tests.
- Turn off MLflow’s usage reporting with `MLFLOW_DISABLE_TELEMETRY=true`.

## 9. Testing strategy and verification plan

### Business requirements and their tests

Requirements come from the project blueprint. AT tests are the business scenarios at the end of this section.

| No. | Requirement | Blueprint | In prototype | Business tests | Technical tests |
| --- | --- | --- | --- | --- | --- |
| R1 | AI forecast for each item and week | 2, 9 | *Yes* | AT-01, AT-07, AT-09 | D-04, D-05, D-11 |
| R2 | Planner can override the forecast | 5.1 | *No* | AT-06, AT-10 | A-06, E-10 |
| R3 | AI, override and actual sales stay separate | 9 | *No* | AT-06 | A-06 |
| R4 | Weekly DC stock projection, DC stock only | 5.2, 6 | *Has a bug* | AT-13, AT-14, AT-44 | U-16, U-19 |
| R5 | Forecast error, WAPE and bias | 5.3 to 5.5 | *Yes* | AT-04, AT-05 | D-11, A-12 |
| R6 | Safety stock never below the planner’s minimum | 5.6 | *Yes* | AT-15, AT-16 | U-01, U-10 |
| R7 | Planning horizon | 5.7 | *Yes* | AT-38 | U-17, U-19 |
| R8 | Units needed and case rounding | 5.8, 5.9 | *Yes* | AT-22, AT-32 | U-01, U-15, U-20 |
| R9 | Item MOQ first, then supplier MOV | 6 | *Yes* | AT-23, AT-24, AT-27 | U-03, U-07 |
| R10 | Layer and brand rules | 3, 6 | *No* | AT-25, AT-26 | U-04, U-08, U-09 |
| R11 | Compare top-up with delay | 5.10, 6 | *No* | AT-28, AT-29 | U-05, U-06 |
| R12 | MOV uses WAC, not selling price | 6 | *Yes* | AT-31 | U-07, A-12 |
| R13 | Whole-week review cycle per supplier | 6 | *Yes* | AT-39, AT-40, AT-45 | U-14, U-19 |
| R14 | Order-by week and late warning | 6, 8 | *Yes* | AT-33, AT-18, AT-35 | U-01, U-18 |
| R15 | No planned stock-outs | 2, 6 | *Has a bug* | AT-43, AT-45 | U-14, U-20 |
| R16 | Missing DC stock is handled | 4 | *Yes* | AT-20, AT-21 | U-12 |
| R17 | Delisted items: no new order | 6 | *No* | AT-19 | U-02 |
| R18 | Planner reviews, changes and gives a reason | 2, 8 | *Yes* | AT-48, AT-49, AT-50 | A-02, A-04, E-03, E-04 |
| R19 | AI and final quantity, difference and reason kept | 8 | *Yes* | AT-62, AT-65 | A-13, E-05 |
| R20 | No PO without planner review | 11 | *Yes* | AT-51, AT-58 | A-05, E-05 |
| R21 | Learns from new sales | 9 | *No* | AT-53, AT-41 | D-05, D-07, A-07 |
| R22 | Weeks of cover and stock value after the order | 8 | *No* | To add when the screen is designed | A-12 |

Partly built requirements are marked No. For example, top-up works, but delay does not.

### Where tests run

| Layer | Runs | Must pass before |
| --- | --- | --- |
| Unit and data tests | Every push, under 1 minute | Merge |
| API tests on real Postgres | Every push, under 5 minutes | Merge |
| Browser tests | Every pull request | Merge |
| Load, model accuracy | Every night, on a full-size copy | Release |
| Business scenarios | Before release, with a planner | Go live |

### Unit tests: planning rules

16 engine tests exist today and all pass. They cover the rows marked Exists here and in the next table.

| ID | Test | Input | Expected | State |
| --- | --- | --- | --- | --- |
| U-01 | Late item uses the minimum and full cases | DGEHID: AI 480, minimum 600 | 600 units, order-by −4, 175 cases | Exists |
| U-02 | Enough stock is not ordered | DGEHID with 9,000 in stock | Not due, 0 cases | Exists |
| U-03 | MOQ boundary | 149, 150 and 151 cases against 150. Also 0. | 150, 150, 151. 0 stays 0. | Partly |
| U-04 | Layer rounding | 25 cases, 20 per layer | 40 | Exists |
| U-05 | MOV top-up when late | DGEHID alone, MOV 5,000 | `top_up`, value at least 5,000 | Exists |
| U-06 | MOV delay when safe | First item due in 1 week, MOV 50,000 | `delay`, review in 1 week, 0 cases | Exists |
| U-07 | MOV boundary | Value of 4,999.99, 5,000.00 and 5,000.01 | Only the first is topped up | To write |
| U-08 | Top-up keeps full layers | 250 cases to reach the MOV, 20 per layer | 260 | To write |
| U-09 | Brand MOQ | Three items at 30 cases, MOQ 110 | 20 added to the soonest | To write |
| U-10 | Safety stock floor | Minimum of 0, 2 and 26 weeks, for each AI level | Never below either value | To write |
| U-11 | No history | New item, similar items sell 100 a week | Forecast 100, safety stock above 0 | To write |
| U-12 | Missing DC stock | Stock is empty | `needs_stock`, no quantity, no error | To write |
| U-13 | Forecast is 0 | Every week 0 | Not due. Cover is empty. | To write |
| U-14 | No safe cycle | Large PO arrives after stock runs out | Safest cycle, `no_safe_cycle`, no crash | To write |
| U-15 | Late open PO | PO arrives after L + T weeks | Not in units needed, and steps add up | To write |
| U-16 | Run week is week 0 | Stock at start of week 52 | Week 52 demand is subtracted | To write |
| U-17 | Lead time per item | One supplier, 89 and 28 days | Order-by weeks differ by 9 | Exists |
| U-18 | Higher forecast | DGEHID up 20% | Order-by week is earlier | Exists |
| U-19 | Prototype agreement | 20 sample plans | Same safety stock, order-by week, units and cases | Run by hand, passed |
| U-20 | Random inputs, always true | 1,000 generated suppliers | Cases × pack covers units needed. MOQ and layers hold. Value is at least the MOV, or the action is `delay`. | To write |

### Data and pipeline tests

| ID | Test | Check | State |
| --- | --- | --- | --- |
| D-01 | Row counts survive joins | Items × weeks before and after every join are equal. No repeated keys. | To write |
| D-02 | Brackets and signs | “( 1,056)” reads as 1,056 | Exists |
| D-03 | Bad rows stop the save | Negative sales, unknown item, repeated item | Exists |
| D-04 | Missing weeks | Stay empty, not 0. Near-zero weeks are left out of training. | Exists |
| D-05 | No look-ahead | Changing future sales does not change past features | Exists |
| D-06 | Promotion weeks | First to last week, both included | Exists |
| D-07 | Same input, same result | Two runs with one input hash give identical plan rows | To write |
| D-08 | Database rules | Each check and unique index rejects one bad row | 10 checks run by hand, passed |
| D-09 | Migrations | Apply to an empty database and to last release’s copy | To write |
| D-10 | Year change | Week 52 to week 1, and Dec 28 as week 52 instead of ISO week 53 | To write |
| D-11 | Model better than average | Falls back when WAPE is above the 8-week average | To write |
| D-12 | Qwen4 numbers | A reply with an invented number is replaced | Exists |

### API and integration tests

| ID | Test | Check |
| --- | --- | --- |
| A-01 | Contract | Every response matches `openapi.json`. Unknown fields are refused. |
| A-02 | Save a decision | Row, version and audit entry are written together. A failure writes none. |
| A-03 | Version conflict | Two saves with version 1. One 200, one 409. |
| A-04 | Reason rules | Changed without a reason gives 422. Unchanged without a reason gives 200. |
| A-05 | PO rules | 409 for items not approved, below MOV, nothing to order and PO already live |
| A-06 | Forecast override | Survives a rerun. Clearing it returns to the AI forecast. |
| A-07 | Publish | Unchanged approvals carry over. Changed ones reset and their PO is cancelled. |
| A-08 | Reader during publish | Sees the old plan or the new one, never both |
| A-09 | Failed run | Worker is stopped halfway. The old plan stays, and a new run can start. |
| A-10 | Two run requests | One 202 and one 409. Same inputs later give 200. |
| A-11 | Input save | One bad row in 100 saves nothing and returns that row number |
| A-12 | Screen agrees with batch | Summary counts and values equal sums over the item list |
| A-13 | Audit log | Update and delete are refused |
| A-14 | Load | 3,518 items: lists under 300 ms and approval under 200 ms at the 95th percentile |

### Frontend and browser tests

| ID | Test | Check | Level |
| --- | --- | --- | --- |
| E-01 | KPI filter | Late shows only late items. Pressing again clears it. The URL changes. | Component |
| E-02 | Supplier grouping | Cases and value equal the sum of rows. MOV shows met at exactly HK$5,000. | Component |
| E-03 | Action bar | Difference, value and required label update while typing | Component |
| E-04 | Approve with a change | Blocked without a reason, then saved, then next item opens | Browser |
| E-05 | Approve all and create the PO | To-do empties, PO appears, CSV matches it | Browser |
| E-06 | Undo | Item returns to review and its PO is cancelled | Browser |
| E-07 | Conflict | Two browser windows. The second sees who saved and can reload. | Browser |
| E-08 | CSV upload | Wrong column, wrong week and unknown item each show a clear message | Browser |
| E-09 | Run and refresh | Progress shows, then changed quantities show “was …” | Browser |
| E-10 | Forecast change | Preview updates stock and quantity. Reset undoes it. | Browser |
| E-11 | Layout | 1280 × 680, 1440, 1100, 768 and 390 px. Approve is always visible at the bottom right. | Browser |
| E-12 | Keyboard and screen reader | Every flow without a mouse. Automatic accessibility check has no serious issue. | Browser |

### Sample results to test against

From the prototype after Fill with sample data and Run AI suggestions. The last column applies decision 1. The other figures are the prototype’s own and will change slightly with it.

| Item | Supplier | Safety stock | Units needed | Cases | Order by, prototype | Order by, with run week |
| --- | --- | --- | --- | --- | --- | --- |
| DGEHID | BBEE | 600 | 2,100 | 175 | Wk 48, Late | Wk 45, Late |
| BAAJBI | BBEE | 180 | 275 | 16 | Wk 51, Late | Wk 50, Late |
| BABGFH | BBEE | 120 | 120 | 20 | Wk 1, Due | Wk 52, Due |
| BABAAJ | BBEE | 60 | −190 | 0 | Wk 9, Hold | Wk 8, Hold |
| BAAGHI | BBBH | 2,100 | 4,842 | 202 | Wk 50, Late | Wk 49, Late |
| BABIEB | BBBH | 168 | −552 | 0 | Wk 12, Hold | Wk 11, Hold |
| BDGJAB | IAB | 400 | 1,100 | 175 | Wk 49, Late | Wk 48, Late |
| EIIHAI | IAB | 240 | 160 | 27 | Wk 1, Due | Wk 52, Due |
| BAEFAA | IIB | 1,800 | 3,200 | 900 | Wk 52, Due | Wk 51, Late |
| BABJGJ | IIB | 450 | −500 | 0 | Wk 7, Hold | Wk 6, Hold |

### Business scenarios

65 scenarios. 41 work in the prototype, 19 are not built yet and 5 fail because of the bugs in the audit.

● All 65 ○ Works in prototype 41 ○ Not built yet 19 ○ Fails in prototype 5

#### Weekly data and forecast

| ID | Scenario | Example | Expected result | Prototype |
| --- | --- | --- | --- | --- |
| AT-01 | Valid sales file | 10 items, all with week 51 sales | All 10 rows are accepted. With DC stock and open POs saved too, the AI can run. | *Works in prototype* Weekly inputs |
| AT-02 | Bad sales file | One missing item, one negative quantity, one unknown item code | The rows are flagged with the reason and nothing is saved. | *Works in prototype* Weekly inputs |
| AT-03 | Sales not in by Monday | No week 51 sales are entered | Week 51 suggestions stay on screen, and the top bar says which inputs are missing. | *Works in prototype* Top bar |
| AT-04 | Weekly forecast error | DGEHID week 1: forecast 30,360, actual 45,362.9 | Error is −15,002.9 units, shown as under-forecast. | *Not built yet* |
| AT-05 | Yearly accuracy | DGEHID, 52 weeks | WAPE shows 17.2% and bias shows +7.0%, over-forecast overall. | *Not built yet* |
| AT-06 | Planner changes the forecast | AI forecast 30,360, planner enters 32,000 | Orders use 32,000. The AI figure is still kept separately. | *Not built yet* |
| AT-07 | Promotion week | An item has a promotion with week 4 as first and last week | The forecast rises in week 4 and returns to normal in week 5. | *Works in prototype* Weekly inputs |
| AT-08 | Sales lost to an empty shelf | Sales are close to 0 in one week | The week is treated as a possible stock-out and left out of training. | *Not built yet* |
| AT-09 | New item with no history | First week on sale | The forecast uses similar items by department, class and brand. | *Not built yet* |
| AT-10 | Clear a forecast change | Planner removes the 32,000 entry | The order goes back to using 30,360. | *Not built yet* |
| AT-11 | DC stock estimate | BAAGHI: actual stock is 10% or more away from the estimate | A Large gap warning shows. Saving is still allowed. | *Works in prototype* Weekly inputs |
| AT-12 | Overlapping promotions | Two promotions for BAAJBI share week 6 | The second row is rejected. | *Works in prototype* Weekly inputs |

#### Stock and safety stock

| ID | Scenario | Example | Expected result | Prototype |
| --- | --- | --- | --- | --- |
| AT-13 | Weekly stock projection | DGEHID week 1: 1,200 + 0 − 280 | Stock left is 920, and week 2 opens at 920. | *Works in prototype* DGEHID |
| AT-14 | Open PO on its arrival week | BAAGHI: 4,008 units due in week 5 | Stock rises in week 5 only, not before. | *Works in prototype* BAAGHI |
| AT-15 | AI safety stock above minimum | BAAJBI: AI 180, 2-week minimum 172 | 180 is used. | *Works in prototype* BAAJBI |
| AT-16 | AI safety stock below minimum | DGEHID: AI 480, 2-week minimum 600 | 600 is used, and the item view marks the minimum as used. | *Works in prototype* DGEHID |
| AT-17 | Below safety stock | BAAJBI: 165 left in week 8, safety stock 180 | Week 8 is marked Watch. | *Works in prototype* BAAJBI |
| AT-18 | Late order | DGEHID runs out in week 7, order arrives in week 9 | Status is Late, 4 weeks overdue, and 175 cases are still recommended. | *Works in prototype* DGEHID |
| AT-19 | Delisted item | Item is delisted with 300 units left and 100 arriving | No new order. Remaining and incoming stock are flagged. | *Not built yet* |
| AT-20 | No DC stock | DFACII has no stock figure | Listed under Missing DC Stock with no quantity. Other items are planned. | *Works in prototype* Dashboard |
| AT-21 | DC stock arrives later | Stock for DFACII is saved and the AI runs again | DFACII leaves Missing DC Stock and gets a status. | *Not built yet* |

#### Order quantity rules

| ID | Scenario | Example | Expected result | Prototype |
| --- | --- | --- | --- | --- |
| AT-22 | Round up to full cases | BAAJBI needs 275 units, 18 per case | 16 cases, which is 288 units. | *Works in prototype* BAAJBI |
| AT-23 | Raise to item MOQ | BDGJAB needs 92 cases, MOQ 150 | Raised to 150 cases, before any MOV top-up. | *Works in prototype* BDGJAB |
| AT-24 | Very large MOQ | BAEFAA needs 267 cases, MOQ 900 | AI recommends 900 cases. The table shows stock reaching 12,100 units in week 8. | *Works in prototype* BAEFAA |
| AT-25 | Order by layer | 25 cases needed, 20 cases per layer | Rounded up to 40 cases, or 2 full layers. | *Not built yet* |
| AT-26 | MOQ shared across a brand | Three IAB items total 90 cases, brand MOQ 110 | 20 cases are added, starting with the item running short soonest. | *Not built yet* |
| AT-27 | Supplier MOV met | BBEE order is HK$6,312, minimum HK$5,000 | Shows MOV met, and the PO can be approved. | *Works in prototype* Dashboard, by supplier |
| AT-28 | MOV short, top up | IAB is HK$25,860 against HK$30,000, and BDGJAB runs out soon | 25 cases of BDGJAB are added. The order becomes HK$30,035. | *Works in prototype* IAB |
| AT-29 | MOV short, safe to delay | Order is HK$4,000 against HK$5,000. The first item must be ordered in 2 weeks | No order now. The supplier is reviewed again in 2 weeks. | *Not built yet* |
| AT-30 | Supplier with no MOV | BBBH | Shows No MOV, and nothing blocks approval. | *Works in prototype* BBBH |
| AT-31 | Order value uses cost | DGEHID: 2,100 units at HK$1.80 WAC | HK$3,780. The selling price is never used. | *Works in prototype* DGEHID |
| AT-32 | Late open PO | An open PO arrives after the period being covered | It is not subtracted, and the steps add up to the total. | *Fails in prototype* Item view |

#### When to order and review cycle

| ID | Scenario | Example | Expected result | Prototype |
| --- | --- | --- | --- | --- |
| AT-33 | Item becomes due | BAEFAA: stock falls short in week 8, lead time 8 weeks | Order-by week is 52, so it appears in this week’s list on its own. | *Works in prototype* BAEFAA |
| AT-34 | Item not due yet | BABAAJ has 17.3 weeks of cover | Status is Hold. Upcoming Schedule shows order by week 9. | *Works in prototype* Dashboard |
| AT-35 | Item joins an order early | BABGFH is due in week 1, and BBEE’s next review is week 2 | It joins this week’s BBEE order, because week 2 would be too late. | *Works in prototype* BABGFH |
| AT-36 | Supplier not due this week | Every item of a supplier is on Hold | No items in the to-do list. Supplier Master shows its next review. | *Not built yet* |
| AT-37 | Find one of 307 suppliers | Search for one supplier code | Shows that supplier’s cycle, next review and items. The prototype has only 8 suppliers. | *Not built yet* |
| AT-38 | Planning horizon | DGEHID: 8.7 lead + 2 review + 2.0 safety | 12.7 weeks. | *Works in prototype* Master Table |
| AT-39 | Cheapest review cycle | BBEE: 1 to 8 weeks | 2 weeks is chosen, at HK$663 a year. | *Works in prototype* Item view |
| AT-40 | Review cycle changes | BBEE moves from 3 to 2 weeks | Supplier Master shows “was 3”. | *Works in prototype* Supplier Master |
| AT-41 | Demand jumps | DGEHID forecast rises 20% | Stock cover drops from 6.0 to 5.0 weeks, so the order-by week moves earlier. | *Not built yet* |
| AT-42 | Lead time gets longer | DGEHID goes from 61 to 75 days | Its planning horizon grows by at least 2 weeks and it must be ordered earlier. Other BBEE items don’t change. | *Not built yet* |
| AT-43 | Cheapest cycle is unsafe | 4 weeks costs least but causes a stock-out | 4 weeks is rejected, and the cheapest safe cycle is used. | *Not built yet* |
| AT-44 | Run week counts | DC stock is for the start of week 52 | The first projected week is week 52. BAEFAA becomes Late. | *Fails in prototype* Dashboard |
| AT-45 | No cycle is safe | Every cycle from 1 to 8 weeks runs out | The safest cycle is used and the supplier is flagged. | *Fails in prototype* |

#### Planner review and approval

| ID | Scenario | Example | Expected result | Prototype |
| --- | --- | --- | --- | --- |
| AT-46 | Open one item | Open DGEHID | The item view shows only that item’s graph, stock, reasoning and calculation. | *Works in prototype* Item view |
| AT-47 | See the approved week | Open week 52 in Purchase Orders | All approved items are listed together by supplier. | *Works in prototype* Purchase Orders |
| AT-48 | Accept the AI quantity | DGEHID, 175 cases | Review changes to Completed and the next item opens. | *Works in prototype* DGEHID |
| AT-49 | Change the quantity | BAAJBI from 16 to 18 cases, reason Promo | Difference shows +2 cases with the reason. | *Works in prototype* Item view |
| AT-50 | Change without a reason | Quantity changed, reason left blank | Approval is blocked until a reason is chosen. | *Works in prototype* Item view |
| AT-51 | PO before items are done | BBEE has 2 items left | Shows how many items are reviewed. The PO can’t be approved yet. | *Works in prototype* Purchase Orders |
| AT-52 | Undo after PO approval | Undo BAEFAA after the IIB PO is approved | The PO is no longer approved and must be approved again. | *Works in prototype* Item view |
| AT-53 | New sales arrive | Run AI suggestions in week 52 | Changed figures are marked, and changed orders must be approved again. | *Works in prototype* Run AI suggestions |
| AT-54 | Filter items | Supplier IAB with department 1602 Cookies | Shows 0 items and a message to clear the filters. | *Works in prototype* Orders |
| AT-55 | Week ends with work left | 4 items not reviewed by Sunday | They are planned again next week, usually as Late. | *Not built yet* |
| AT-56 | Filter by KPI card | Press Late | Only late items show. Pressing again shows all. | *Works in prototype* Dashboard |
| AT-57 | Group by supplier | Press By Supplier | Each supplier shows cases, value and MOV state. | *Works in prototype* Dashboard |
| AT-58 | Set an item to 0 | All BBBH items are set to 0 with a reason | Items are reviewed. No PO can be created. | *Fails in prototype* Purchase Orders |
| AT-59 | Item leaves the list | PO is approved, then a rerun no longer needs the item | The PO is cancelled and must be approved again. | *Fails in prototype* Purchase Orders |
| AT-60 | Two planners | Both open BAAJBI and approve it | The second gets a message and the first save is kept. | *Not built yet* |
| AT-61 | Return after closing | Close the browser halfway through the review | Inputs and approvals are still there. | *Not built yet* |

#### History and export

| ID | Scenario | Example | Expected result | Prototype |
| --- | --- | --- | --- | --- |
| AT-62 | Approved PO in history | Approve the BBEE PO | W52-BBEE appears at the top with AI and final quantities. | *Works in prototype* Purchase Orders |
| AT-63 | Past week | Choose week 51 in the calendar | Week 51 shows the POs placed then, with AI and final quantities. | *Works in prototype* Dashboard |
| AT-64 | Export part-way through | Only the IIB PO is approved | The CSV has the 1 IIB item only. With no PO approved, the button is off. | *Works in prototype* Purchase Orders |
| AT-65 | Export final values | All 4 POs approved | CSV has 7 items with final quantities, such as 18 cases for BAAJBI after a Promo change. | *Works in prototype* Purchase Orders |