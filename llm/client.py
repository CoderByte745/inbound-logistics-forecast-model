from __future__ import annotations

import os
import re

import httpx

from llm.load import load_text

NUMBER = re.compile(r"-?\d+(?:\.\d+)?")


def standard_safety(payload: dict) -> str:
    return (
        f"{payload['item']} safety stock uses demand changes of {payload['demand_spread_pct']}% per week, "
        f"forecast uncertainty of {payload['forecast_error_pct']}%, lead time of {payload['lead_days']} days, "
        f"and sales volume of {payload['avg_weekly_forecast']} units a week. "
        f"The AI level is {payload['ai_weeks']} weeks ({payload['ai_units']} units). "
        f"The user minimum is {payload['min_weeks']} weeks ({payload['min_units']} units). "
        f"Final safety stock is {payload['final_units']} units, the higher of the two."
    )


def standard_cycle(payload: dict) -> str:
    cost = " Purchase cost is missing, so cost ranking was skipped." if payload.get("needs_purchase_cost") else ""
    safe = "A safe cycle was found." if payload.get("safe") else "No safe cycle was found. The supplier needs review."
    return (
        f"Review {payload['supplier']} every {payload['review_weeks']} weeks. "
        f"{safe} The interval balances response, stock, workload of {payload['item_count']} items, "
        f"and supplier MOQ/MOV. Availability is protected against the final forecast.{cost} "
        "Container planning is out of scope."
    )


def _invented(text: str, payload: dict) -> bool:
    allowed = {str(int(v)) if isinstance(v, float) and v.is_integer() else str(v) for v in payload.values() if isinstance(v, (int, float))}
    for match in NUMBER.findall(text):
        if match not in allowed and match.lstrip("-") not in allowed:
            return True
    return False


def explain(topic: str, payload: dict) -> str:
    fallback = standard_safety(payload) if topic == "safety_stock" else standard_cycle(payload)
    base = os.environ.get("LLM_BASE_URL", "").rstrip("/")
    key = os.environ.get("LLM_API_KEY", "")
    if not base or not key:
        return fallback
    prompt = load_text("prompts", topic)
    ruling = load_text("ruling", topic)
    body = {
        "model": os.environ.get("LLM_MODEL", "qwen"),
        "temperature": 0,
        "messages": [
            {"role": "system", "content": ruling},
            {"role": "user", "content": f"{prompt}\n\n{payload}"},
        ],
    }
    try:
        response = httpx.post(
            f"{base}/chat/completions",
            json=body,
            headers={"Authorization": f"Bearer {key}"},
            timeout=20,
        )
        response.raise_for_status()
        text = response.json()["choices"][0]["message"]["content"].strip()
    except Exception:
        return fallback
    if _invented(text, payload):
        return fallback
    return text
