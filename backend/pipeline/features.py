from __future__ import annotations

import numpy as np
import polars as pl

N_WEEKS = 52
MIN_HISTORY = 4
ORIGIN_FEATS = [
    "lag0",
    "lag1",
    "lag2",
    "lag3",
    "roll4",
    "roll8",
    "roll13",
    "std8",
    "trend_4_13",
    "promo_lift_hist",
    "weeks_since_promo",
    "promo_share_hist",
    "pog_origin",
    "weeks_since_launch",
    "n_hist",
    "one_off",
]
TARGET_FEATS = ["promo_t", "pog_t", "fcst_t"]
CAT_COLS = ["dept", "supplier", "coo"]
FEATURES = ORIGIN_FEATS + TARGET_FEATS + CAT_COLS
TRAIN_STATES = {"ranged_selling", "one_off", "forecast_gap"}
SCORE_STATES = {"ranged_selling"}


def _codes(values: list) -> np.ndarray:
    uniq = {v: i for i, v in enumerate(sorted({v for v in values if v is not None}))}
    return np.array([uniq.get(v, np.nan) if v is not None else np.nan for v in values], float)


def build_panel(weekly: pl.DataFrame, master: pl.DataFrame) -> dict:
    items = sorted(weekly["item"].unique().to_list())
    item_index = {item: i for i, item in enumerate(items)}
    n = len(items)
    sales = np.full((n, N_WEEKS), np.nan)
    fcst = np.full((n, N_WEEKS), np.nan)
    pog = np.full((n, N_WEEKS), np.nan)
    promo = np.zeros((n, N_WEEKS))
    train_mask = np.zeros((n, N_WEEKS), dtype=bool)
    score_mask = np.zeros((n, N_WEEKS), dtype=bool)
    one_off = np.zeros(n)

    for row in weekly.iter_rows(named=True):
        i = item_index[row["item"]]
        w = int(row["week"]) - 1
        state = row["week_state"]
        if state == "ignored_item":
            continue
        sales_qty = row["sales_qty"]
        if state in TRAIN_STATES or state == "ranged_zero_sales":
            sales[i, w] = sales_qty if sales_qty is not None else np.nan
        if state in {"inactive_gap", "promo_delay"}:
            sales[i, w] = np.nan
        fcst[i, w] = row["forecast_qty"] if row["forecast_qty"] is not None else np.nan
        pog[i, w] = row["pog_stores"] if row["pog_stores"] is not None else 0
        promo[i, w] = 1.0 if row["is_promo"] else 0.0
        train_mask[i, w] = state in TRAIN_STATES
        score_mask[i, w] = state in SCORE_STATES
        if state == "one_off":
            one_off[i] = 1.0

    meta = pl.DataFrame({"item": items}).join(master, on="item", how="left")
    cat_codes = {c: _codes(meta[c].to_list()) for c in CAT_COLS}
    lead = meta["leadtime_days"].fill_null(28).to_numpy()
    return {
        "items": items,
        "item_index": item_index,
        "sales": sales,
        "fcst": fcst,
        "pog": pog,
        "promo": promo,
        "train_mask": train_mask,
        "score_mask": score_mask,
        "one_off": one_off,
        "cat_codes": cat_codes,
        "lead": lead,
        "meta": meta,
    }


def origin_features(panel: dict) -> dict[str, np.ndarray]:
    sales, promo, pog = panel["sales"], panel["promo"], panel["pog"]
    n, weeks = sales.shape
    feats = {k: np.full((n, weeks), np.nan) for k in ORIGIN_FEATS}
    live = ~np.isnan(sales)
    first_live = np.where(live.any(1), live.argmax(1), -1)
    last_promo = np.full(n, np.nan)
    for o in range(weeks):
        for k in range(4):
            if o - k >= 0:
                feats[f"lag{k}"][:, o] = sales[:, o - k]
        window = lambda w, fn: fn(sales[:, max(0, o - w + 1) : o + 1], axis=1)
        with np.errstate(all="ignore"):
            feats["roll4"][:, o] = window(4, np.nanmean)
            feats["roll8"][:, o] = window(8, np.nanmean)
            feats["roll13"][:, o] = window(13, np.nanmean)
            feats["std8"][:, o] = window(8, np.nanstd)
            feats["trend_4_13"][:, o] = feats["roll4"][:, o] / np.where(
                feats["roll13"][:, o] > 0, feats["roll13"][:, o], np.nan
            )
            hist_s, hist_p = sales[:, : o + 1], promo[:, : o + 1]
            promo_m = np.nanmean(np.where(hist_p == 1, hist_s, np.nan), axis=1)
            normal_m = np.nanmean(np.where(hist_p == 0, hist_s, np.nan), axis=1)
            feats["promo_lift_hist"][:, o] = promo_m / np.where(normal_m > 0, normal_m, np.nan)
            feats["promo_share_hist"][:, o] = hist_p.mean(1)
        last_promo = np.where(promo[:, o] == 1, o, last_promo)
        feats["weeks_since_promo"][:, o] = o - last_promo
        feats["pog_origin"][:, o] = pog[:, o]
        feats["weeks_since_launch"][:, o] = np.where(
            (first_live >= 0) & (first_live <= o), o - first_live, np.nan
        )
        feats["n_hist"][:, o] = (~np.isnan(sales[:, : o + 1])).sum(1)
        feats["one_off"][:, o] = panel["one_off"]
    return feats


def build_rows(panel: dict, feats: dict, horizon: int):
    xs, ys, info = [], [], []
    sales, fcst, pog, promo = panel["sales"], panel["fcst"], panel["pog"], panel["promo"]
    for o in range(N_WEEKS - horizon):
        t = o + horizon
        mask = panel["train_mask"][:, t] & (feats["n_hist"][:, o] >= MIN_HISTORY)
        if not mask.any():
            continue
        cols = [feats[k][mask, o] for k in ORIGIN_FEATS]
        tcols = [promo[mask, t], pog[mask, t], fcst[mask, t]]
        ccols = [panel["cat_codes"][c][mask] for c in CAT_COLS]
        xs.append(np.column_stack(cols + tcols + ccols))
        ys.append(sales[mask, t])
        idx = np.where(mask)[0]
        info.append(np.column_stack([idx, np.full(len(idx), o + 1), np.full(len(idx), t + 1)]))
    if not xs:
        return None
    return np.vstack(xs), np.concatenate(ys), np.vstack(info).astype(int)


def future_row(panel: dict, feats: dict, item_i: int, origin: int, horizon: int, promo_t: float, pog_t: float, fcst_t: float):
    cols = [feats[k][item_i, origin] for k in ORIGIN_FEATS]
    tcols = [promo_t, pog_t, fcst_t]
    ccols = [panel["cat_codes"][c][item_i] for c in CAT_COLS]
    return np.array(cols + tcols + ccols, dtype=float)
