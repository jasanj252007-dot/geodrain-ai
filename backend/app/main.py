import math

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware

from app.data.avadi_zones import AVADI_ZONES
from app.database import (
    REPORT_STATUSES,
    create_report,
    get_report,
    initialize_database,
    list_reports,
    report_summary,
    update_report,
)
from app.services import (
    find_safe_routes,
    get_live_weather,
    haversine_km,
    scan_flood_zones,
    score_zones,
    search_locations,
)
from app.verification import ISSUE_LABELS, verify_drain_photo

app = FastAPI(title="GeoDrain AI")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.on_event("startup")
def startup_database() -> None:
    initialize_database()


@app.get("/api/health")
def health_check() -> dict[str, str]:
    return {
        "status": "ok",
        "app": "GeoDrain AI",
        "message": "Backend is running smoothly",
    }


@app.get("/api/locations/search")
def locations_search(q: str = Query(default="", max_length=80)) -> dict[str, object]:
    return {"query": q, "results": search_locations(q)}


@app.get("/api/weather/live")
def live_weather(
    lat: float = Query(default=13.1770, ge=8, le=14),
    lng: float = Query(default=80.0975, ge=76, le=81.5),
) -> dict[str, object]:
    return get_live_weather(lat, lng)


def predict_flood(rainfall_mm: float = 50) -> dict[str, object]:
    zones, summary, safe_ground = score_zones(rainfall_mm, AVADI_ZONES)
    return apply_report_risk_boost({
        "rainfall_mm": rainfall_mm,
        "zones": zones,
        "summary": summary,
        "nearest_safe_high_ground": safe_ground,
    })


def apply_report_risk_boost(result: dict[str, object]) -> dict[str, object]:
    active_reports = [report for report in list_reports() if report["status"] != "CLEARED"]
    zones = result["zones"]
    for zone in zones:
        nearby_count = sum(
            haversine_km((zone["lat"], zone["lng"]), (report["lat"], report["lng"])) <= 1
            for report in active_reports
        )
        if nearby_count:
            zone["flood_risk_score"] = min(100, zone["flood_risk_score"] + 15 * nearby_count)
            zone["drain_report_boost"] = 15 * nearby_count
            zone["nearby_active_report_count"] = nearby_count
            score = zone["flood_risk_score"]
            zone["risk_level"] = "HIGH" if score >= 70 else "MEDIUM" if score >= 40 else "LOW"

    scores = [zone["flood_risk_score"] for zone in zones]
    result["summary"] = {
        "high_risk_count": sum(zone["risk_level"] == "HIGH" for zone in zones),
        "medium_risk_count": sum(zone["risk_level"] == "MEDIUM" for zone in zones),
        "low_risk_count": sum(zone["risk_level"] == "LOW" for zone in zones),
        "avg_risk_score": round(math.fsum(scores) / len(scores), 1) if scores else 0,
    }
    return result


@app.get("/api/flood/predict")
def predict_flood_endpoint(
    rainfall_mm: float = Query(default=50, ge=0, le=200),
) -> dict[str, object]:
    return predict_flood(rainfall_mm)


@app.get("/api/flood/scan")
def flood_scan(
    lat: float = Query(default=13.1770, ge=8, le=14),
    lng: float = Query(default=80.0975, ge=76, le=81.5),
    rainfall_mm: float = Query(default=50, ge=0, le=200),
    location_name: str = Query(default="Avadi", max_length=100),
) -> dict[str, object]:
    return apply_report_risk_boost(scan_flood_zones(lat, lng, rainfall_mm, location_name))


@app.get("/api/route/safe")
def safe_route(
    start_lat: float = Query(..., ge=8, le=14),
    start_lng: float = Query(..., ge=76, le=81.5),
    end_lat: float = Query(..., ge=8, le=14),
    end_lng: float = Query(..., ge=76, le=81.5),
    rainfall_mm: float = Query(default=50, ge=0, le=200),
) -> dict[str, object]:
    return find_safe_routes(start_lat, start_lng, end_lat, end_lng, rainfall_mm)


@app.post("/api/reports/submit")
def submit_drain_report(payload: dict[str, object]) -> dict[str, object]:
    location_name = payload.get("location_name")
    issue_type = payload.get("issue_type")
    description = payload.get("description", "")
    photo_base64 = payload.get("photo_base64")
    lat = payload.get("lat")
    lng = payload.get("lng")

    if not isinstance(location_name, str) or not location_name.strip() or len(location_name) > 120:
        raise HTTPException(status_code=422, detail="A location name of up to 120 characters is required.")
    if not isinstance(issue_type, str) or issue_type not in ISSUE_LABELS:
        raise HTTPException(status_code=422, detail="Choose a supported drain issue type.")
    if not isinstance(description, str) or len(description) > 500:
        raise HTTPException(status_code=422, detail="Description must be 500 characters or fewer.")
    if isinstance(lat, bool) or not isinstance(lat, (int, float)) or not math.isfinite(lat) or not 8 <= lat <= 14:
        raise HTTPException(status_code=422, detail="Latitude must be within Tamil Nadu.")
    if isinstance(lng, bool) or not isinstance(lng, (int, float)) or not math.isfinite(lng) or not 76 <= lng <= 81.5:
        raise HTTPException(status_code=422, detail="Longitude must be within Tamil Nadu.")
    if not isinstance(photo_base64, str) or len(photo_base64) > 5_000_000:
        raise HTTPException(status_code=422, detail="A photo of up to 5 MB encoded is required.")

    try:
        verification = verify_drain_photo(photo_base64, issue_type)
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error)) from error

    report = create_report(
        {
            "location_name": location_name.strip(),
            "lat": float(lat),
            "lng": float(lng),
            "issue_type": issue_type,
            "description": description.strip(),
            "photo_data": photo_base64,
            **verification,
        }
    )
    return report


@app.get("/api/reports")
def reports_index() -> dict[str, object]:
    reports = list_reports()
    return {"reports": reports, "summary": report_summary(reports)}


@app.patch("/api/reports/{report_id}/status")
def report_status_update(report_id: str, payload: dict[str, object]) -> dict[str, object]:
    current = get_report(report_id)
    if current is None:
        raise HTTPException(status_code=404, detail="Drain report not found.")

    requested_status = payload.get("status")
    assigned_crew = payload.get("assigned_crew")
    if requested_status is not None and requested_status not in REPORT_STATUSES:
        raise HTTPException(status_code=422, detail="Unknown report status.")
    if assigned_crew is not None and (
        not isinstance(assigned_crew, str) or len(assigned_crew) > 120
    ):
        raise HTTPException(status_code=422, detail="Crew name must be 120 characters or fewer.")

    allowed_next = {
        "REPORTED": "WORKER_ASSIGNED",
        "WORKER_ASSIGNED": "CLEANING_IN_PROGRESS",
        "CLEANING_IN_PROGRESS": "CLEARED",
        "CLEARED": "CLEARED",
    }
    if requested_status is not None and requested_status not in (
        current["status"], allowed_next[current["status"]]
    ):
        raise HTTPException(status_code=409, detail="Reports must follow the worker status progression.")

    crew_name = assigned_crew.strip() if isinstance(assigned_crew, str) else None
    if requested_status == "WORKER_ASSIGNED" and not crew_name:
        crew_name = current["assigned_crew"] or "Avadi Rapid Drain Crew #1"
    updated = update_report(report_id, requested_status, crew_name)
    return updated
