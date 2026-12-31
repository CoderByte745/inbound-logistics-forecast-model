from __future__ import annotations

import numpy as np


def wape(actual, forecast) -> float | None:
    actual = np.asarray(actual, dtype=float)
    forecast = np.asarray(forecast, dtype=float)
    denom = np.nansum(actual)
    if denom <= 0:
        return None
    return float(np.nansum(np.abs(forecast - actual)) / denom)


def bias(actual, forecast) -> float | None:
    actual = np.asarray(actual, dtype=float)
    forecast = np.asarray(forecast, dtype=float)
    denom = np.nansum(actual)
    if denom <= 0:
        return None
    return float(np.nansum(forecast - actual) / denom)
