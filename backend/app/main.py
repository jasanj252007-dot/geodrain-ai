import json
import math
import urllib.request

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi import Query

from app.data.avadi_zones import AVADI_ZONES

WEATHER_URL = (
    "https://api.open-meteo.com/v1/forecast?latitude=13.1770&longitude=80.0975"
    "&current=temperature_2m,precipitation,rain,relative_humidity_2m"
)

app = FastAPI(title="GeoDrain AI")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/api/health")
def health_check() -> dict[str, str]:
    return {
        "status": "ok",
        "app": "GeoDrain AI",
        "message": "Backend is running smoothly",
    }


@app.get("/api/weather/live")
def live_weather() -> dict[str, object]:
    try:
        request = urllib.request.Request(
            WEATHER_URL,
            headers={"User-Agent": "GeoDrain-AI/1.0"},
        )
        with urllib.request.urlopen(request, timeout=5) as response:
            payload = json.loads(response.read().decode("utf-8"))

        current = payload.get("current", {})
        rain = current.get("rain")
        if rain is None:
            rain = current.get("precipitation")

        return {
            "status": "ok",
            "weather_status": "LIVE",
            "temperature_c": current.get("temperature_2m"),
            "rain_mm": rain,
            "humidity_percent": current.get("relative_humidity_2m"),
            "source": "Open-Meteo",
        }
    except Exception:
        return {
            "status": "fallback",
            "weather_status": "OFFLINE",
            "temperature_c": None,
            "rain_mm": None,
            "humidity_percent": None,
            "source": "unavailable",
            "message": "Live weather is temporarily unavailable.",
        }


def clamp(value: float, lower: float, upper: float) -> float:
    return max(lower, min(value, upper))


@app.get("/api/flood/predict")
def predict_flood(rainfall_mm: float = Query(default=50, ge=0, le=200)) -> dict[str, object]:
    predicted_zones = []

    for zone in AVADI_ZONES:
        elevation_factor = clamp((24 - zone["elevation_m"]) / 14, 0, 1)
        slope_factor = clamp((2.5 - zone["slope_percent"]) / 2.5, 0, 1)
        drainage_factor = clamp((55 - zone["drain_capacity_mm"]) / 40, 0, 1)
        green_cover = clamp(zone["green_cover_ratio"], 0, 1)

        risk_score = round(
            clamp(
                rainfall_mm * 0.325
                + elevation_factor * 10
                + slope_factor * 8
                + drainage_factor * 10
                + (1 - green_cover) * 7,
                0,
                100,
            )
        )
        if risk_score >= 70:
            risk_level = "HIGH"
        elif risk_score >= 40:
            risk_level = "MEDIUM"
        else:
            risk_level = "LOW"

        runoff_mm = max(0, rainfall_mm - zone["drain_capacity_mm"] * 0.55)
        water_depth_cm = runoff_mm * 0.1 * (
            1 + elevation_factor * 0.25 + slope_factor * 0.35
        ) * (1 - green_cover * 0.25)

        predicted_zones.append(
            {
                **zone,
                "flood_risk_score": risk_score,
                "risk_level": risk_level,
                "estimated_water_depth_cm": round(water_depth_cm, 1),
                "heat_island_score": round((1 - green_cover) * 100),
            }
        )

    scores = [zone["flood_risk_score"] for zone in predicted_zones]
    return {
        "rainfall_mm": rainfall_mm,
        "zones": predicted_zones,
        "summary": {
            "high_risk_count": sum(zone["risk_level"] == "HIGH" for zone in predicted_zones),
            "medium_risk_count": sum(zone["risk_level"] == "MEDIUM" for zone in predicted_zones),
            "low_risk_count": sum(zone["risk_level"] == "LOW" for zone in predicted_zones),
            "avg_risk_score": round(math.fsum(scores) / len(scores), 1),
        },
    }
