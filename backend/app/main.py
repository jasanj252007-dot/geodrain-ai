import math

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware

from app.data.avadi_zones import AVADI_ZONES
from app.database import (
    CENTER_CATEGORIES,
    CENTER_STATUSES,
    REPORT_STATUSES,
    create_report,
    create_safe_center,
    get_report,
    initialize_database,
    list_reports,
    list_safe_centers,
    report_summary,
    update_report,
    update_safe_center_by_id,
    upsert_osm_center_status,
    verify_safe_center,
)
from app.services import (
    find_safe_centers,
    find_safe_routes,
    get_live_weather,
    haversine_km,
    reverse_location,
    scan_flood_zones,
    score_zones,
    search_locations,
)
from app.verification import ISSUE_LABELS, verify_drain_photo

app = FastAPI(title="GeoDrain AI")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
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


@app.get("/api/locations/reverse")
def location_reverse(
    lat: float = Query(..., ge=8, le=14),
    lng: float = Query(..., ge=76, le=81.5),
) -> dict[str, object]:
    return reverse_location(lat, lng)


@app.get("/api/weather/live")
def live_weather(
    lat: float = Query(default=13.0418, ge=8, le=14),
    lng: float = Query(default=80.2341, ge=76, le=81.5),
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
    lat: float = Query(default=13.0418, ge=8, le=14),
    lng: float = Query(default=80.2341, ge=76, le=81.5),
    rainfall_mm: float = Query(default=50, ge=0, le=200),
    location_name: str = Query(default="Chennai", max_length=100),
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
    try:
        active_reports = [report for report in list_reports() if report["status"] != "CLEARED"]
    except Exception:
        active_reports = []
    return find_safe_routes(start_lat, start_lng, end_lat, end_lng, rainfall_mm, active_reports)


@app.post("/api/planner/simulate")
def planner_simulate(payload: dict[str, object]) -> dict[str, object]:
    location_name = payload.get("location_name")
    if not isinstance(location_name, str) or not location_name.strip():
        raise HTTPException(status_code=422, detail="A location name is required.")

    numeric_fields = (
        "lat", "lng", "rainfall_mm", "drain_upgrade_pct",
        "permeable_pavement_pct", "green_canopy_boost_pct",
    )
    values = {}
    for field in numeric_fields:
        value = payload.get(field)
        if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value):
            raise HTTPException(status_code=422, detail=f"{field} must be a finite number.")
        values[field] = float(value)

    if not 8 <= values["lat"] <= 14 or not 76 <= values["lng"] <= 81.5:
        raise HTTPException(status_code=422, detail="Coordinates must be within Tamil Nadu.")
    if not 0 <= values["rainfall_mm"] <= 200:
        raise HTTPException(status_code=422, detail="Rainfall must be between 0 and 200 mm.")
    for field in numeric_fields[3:]:
        if not 0 <= values[field] <= 100:
            raise HTTPException(status_code=422, detail=f"{field} must be between 0 and 100.")

    baseline = apply_report_risk_boost(
        scan_flood_zones(
            values["lat"],
            values["lng"],
            values["rainfall_mm"],
            location_name.strip(),
        )
    )
    drain = values["drain_upgrade_pct"] / 100
    permeable = values["permeable_pavement_pct"] / 100
    canopy = values["green_canopy_boost_pct"] / 100
    simulated_zones = []

    for zone in baseline["zones"]:
        baseline_score = zone["flood_risk_score"]
        baseline_level = zone["risk_level"]
        baseline_depth = zone["estimated_water_depth_cm"]
        baseline_heat = zone["heat_island_score"]
        capacity_after = round(zone["drain_capacity_mm"] * (1 + drain * 0.75), 1)
        runoff_factor = max(0.25, 1 - permeable * 0.4 - canopy * 0.22)
        depth_after = round(
            baseline_depth
            * runoff_factor
            * max(0.25, 1 - drain * 0.52)
            * max(0.5, 1 - canopy * 0.2),
            1,
        )
        risk_reduction = (
            baseline_score * (drain * 0.24 + permeable * 0.2 + canopy * 0.12)
            + values["rainfall_mm"] * (permeable * 0.05 + canopy * 0.03)
        )
        simulated_score = round(max(0, baseline_score - risk_reduction))
        simulated_level = "HIGH" if simulated_score >= 70 else "MEDIUM" if simulated_score >= 40 else "LOW"
        heat_after = round(max(0, baseline_heat - canopy * 42))
        simulated = {
            "flood_risk_score": simulated_score,
            "risk_level": simulated_level,
            "estimated_water_depth_cm": depth_after,
            "heat_island_score": heat_after,
        }
        simulated_zones.append(
            {
                **zone,
                **simulated,
                "drain_capacity_after_mm": capacity_after,
                "runoff_coefficient_after": round(runoff_factor, 2),
                "baseline_risk": {
                    "flood_risk_score": baseline_score,
                    "risk_level": baseline_level,
                    "estimated_water_depth_cm": baseline_depth,
                    "heat_island_score": baseline_heat,
                },
                "simulated_risk": simulated,
            }
        )

    baseline_zones = baseline["zones"]
    baseline_average = round(
        math.fsum(zone["flood_risk_score"] for zone in baseline_zones) / len(baseline_zones), 1
    ) if baseline_zones else 0
    simulated_average = round(
        math.fsum(zone["flood_risk_score"] for zone in simulated_zones) / len(simulated_zones), 1
    ) if simulated_zones else 0
    baseline_heat_average = round(
        math.fsum(zone["heat_island_score"] for zone in baseline_zones) / len(baseline_zones), 1
    ) if baseline_zones else 0
    simulated_heat_average = round(
        math.fsum(zone["heat_island_score"] for zone in simulated_zones) / len(simulated_zones), 1
    ) if simulated_zones else 0
    baseline_high_count = sum(zone["risk_level"] == "HIGH" for zone in baseline_zones)
    simulated_high_count = sum(zone["risk_level"] == "HIGH" for zone in simulated_zones)
    rescued_count = sum(
        before["risk_level"] == "HIGH" and after["risk_level"] != "HIGH"
        for before, after in zip(baseline_zones, simulated_zones)
    )
    cooling = round(-1.8 * canopy, 1)

    recommendations = []
    for zone in simulated_zones:
        risk_reduction = zone["baseline_risk"]["flood_risk_score"] - zone["simulated_risk"]["flood_risk_score"]
        depth_reduction = round(
            zone["baseline_risk"]["estimated_water_depth_cm"]
            - zone["simulated_risk"]["estimated_water_depth_cm"],
            1,
        )
        actions = []
        if drain > 0:
            actions.append(f"upgrade storm-drain capacity by {values['drain_upgrade_pct']:.0f}%")
        if permeable > 0:
            actions.append(f"add {values['permeable_pavement_pct']:.0f}% permeable paving and recharge")
        if canopy > 0:
            actions.append(f"increase tree canopy by {values['green_canopy_boost_pct']:.0f}%")
        if not actions:
            actions.append("prioritize drain inspection and maintenance")
        recommendations.append(
            {
                "zone_name": zone["name"],
                "flood_risk_reduction": risk_reduction,
                "water_depth_reduction_cm": depth_reduction,
                "priority_score": round(risk_reduction + depth_reduction * 2, 1),
                "recommendation": f"{zone['name']}: " + "; ".join(actions) + ".",
            }
        )
    recommendations.sort(key=lambda item: (-item["priority_score"], item["zone_name"]))
    recommendations = [
        {"priority_rank": index + 1, **recommendation}
        for index, recommendation in enumerate(recommendations[:3])
    ]

    return {
        "location_name": location_name.strip(),
        "rainfall_mm": values["rainfall_mm"],
        "interventions": {
            "drain_upgrade_pct": values["drain_upgrade_pct"],
            "permeable_pavement_pct": values["permeable_pavement_pct"],
            "green_canopy_boost_pct": values["green_canopy_boost_pct"],
        },
        "baseline_summary": {
            "avg_flood_risk": baseline_average,
            "high_risk_zone_count": baseline_high_count,
            "avg_heat_island_score": baseline_heat_average,
        },
        "simulated_summary": {
            "avg_flood_risk": simulated_average,
            "high_risk_zone_count": simulated_high_count,
            "zones_rescued_from_high": rescued_count,
            "avg_heat_island_score": simulated_heat_average,
            "estimated_cooling_c": cooling,
            "flood_risk_reduction_pct": round(
                (baseline_average - simulated_average) / baseline_average * 100, 1
            ) if baseline_average else 0,
        },
        "zones": simulated_zones,
        "recommendations": recommendations,
    }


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
        crew_name = current["assigned_crew"] or "Rapid Drain Response Crew #1"
    updated = update_report(report_id, requested_status, crew_name)
    return updated



@app.get("/api/centers/nearby")
def centers_nearby(
    lat: float = Query(..., ge=8, le=14),
    lng: float = Query(..., ge=76, le=81.5),
    radius_m: int = Query(default=3000, ge=500, le=6000),
    category: str = Query(default="all"),
) -> dict[str, object]:
    if category not in ("all", *CENTER_CATEGORIES):
        raise HTTPException(status_code=422, detail="Unsupported center category.")
    try:
        db_centers = list_safe_centers()
    except Exception:
        db_centers = []
    return find_safe_centers(lat, lng, radius_m, category, db_centers)


@app.post("/api/centers")
def add_safe_center(payload: dict[str, object]) -> dict[str, object]:
    name = payload.get("name")
    category = payload.get("category")
    status = payload.get("status", "OPEN")
    address = payload.get("address", "")
    phone = payload.get("phone", "")
    opening_hours = payload.get("opening_hours", "")
    notes = payload.get("notes", "")
    lat = payload.get("lat")
    lng = payload.get("lng")

    if not isinstance(name, str) or not name.strip() or len(name) > 120:
        raise HTTPException(status_code=422, detail="Enter a center name (up to 120 chars).")
    if category not in CENTER_CATEGORIES:
        raise HTTPException(status_code=422, detail="Choose shelter, food, medical, or water.")
    if status not in CENTER_STATUSES:
        raise HTTPException(status_code=422, detail="Invalid center status.")
    if isinstance(lat, bool) or not isinstance(lat, (int, float)) or not math.isfinite(lat) or not 8 <= lat <= 14:
        raise HTTPException(status_code=422, detail="Latitude must be within Tamil Nadu.")
    if isinstance(lng, bool) or not isinstance(lng, (int, float)) or not math.isfinite(lng) or not 76 <= lng <= 81.5:
        raise HTTPException(status_code=422, detail="Longitude must be within Tamil Nadu.")
    for field_name, val, max_len in (
        ("address", address, 200),
        ("phone", phone, 40),
        ("opening_hours", opening_hours, 80),
        ("notes", notes, 300),
    ):
        if not isinstance(val, str) or len(val) > max_len:
            raise HTTPException(status_code=422, detail=f"{field_name} is invalid or too long.")

    return create_safe_center(
        {
            "name": name.strip(),
            "category": category,
            "lat": float(lat),
            "lng": float(lng),
            "address": address.strip(),
            "phone": phone.strip(),
            "opening_hours": opening_hours.strip(),
            "status": status,
            "notes": notes.strip(),
            "verified": False,
            "source": "community",
        }
    )


@app.patch("/api/centers/status")
def update_osm_or_center_status(payload: dict[str, object]) -> dict[str, object]:
    osm_ref = payload.get("osm_ref")
    name = payload.get("name")
    category = payload.get("category")
    status = payload.get("status")
    lat = payload.get("lat")
    lng = payload.get("lng")
    address = payload.get("address", "")
    phone = payload.get("phone", "")
    opening_hours = payload.get("opening_hours", "")
    notes = payload.get("notes", "")

    if not isinstance(osm_ref, str) or not osm_ref.strip() or len(osm_ref) > 64:
        raise HTTPException(status_code=422, detail="A valid osm_ref is required.")
    if not isinstance(name, str) or not name.strip() or len(name) > 120:
        raise HTTPException(status_code=422, detail="A valid center name is required.")
    if category not in CENTER_CATEGORIES:
        raise HTTPException(status_code=422, detail="Invalid center category.")
    if status not in CENTER_STATUSES:
        raise HTTPException(status_code=422, detail="Invalid center status.")
    if isinstance(lat, bool) or not isinstance(lat, (int, float)) or not math.isfinite(lat) or not 8 <= lat <= 14:
        raise HTTPException(status_code=422, detail="Latitude must be within Tamil Nadu.")
    if isinstance(lng, bool) or not isinstance(lng, (int, float)) or not math.isfinite(lng) or not 76 <= lng <= 81.5:
        raise HTTPException(status_code=422, detail="Longitude must be within Tamil Nadu.")

    return upsert_osm_center_status(
        osm_ref=osm_ref.strip(),
        name=name.strip(),
        category=category,
        lat=float(lat),
        lng=float(lng),
        status=status,
        address=address.strip()[:200] if isinstance(address, str) else "",
        phone=phone.strip()[:40] if isinstance(phone, str) else "",
        opening_hours=opening_hours.strip()[:80] if isinstance(opening_hours, str) else "",
        notes=notes.strip()[:300] if isinstance(notes, str) else "",
    )


@app.patch("/api/centers/{center_id}")
def patch_safe_center(center_id: str, payload: dict[str, object]) -> dict[str, object]:
    status = payload.get("status")
    phone = payload.get("phone")
    notes = payload.get("notes")
    opening_hours = payload.get("opening_hours")

    if status is not None and status not in CENTER_STATUSES:
        raise HTTPException(status_code=422, detail="Invalid center status.")
    if phone is not None and (not isinstance(phone, str) or len(phone) > 40):
        raise HTTPException(status_code=422, detail="Phone number is too long.")
    if notes is not None and (not isinstance(notes, str) or len(notes) > 300):
        raise HTTPException(status_code=422, detail="Notes must be 300 chars or fewer.")
    if opening_hours is not None and (not isinstance(opening_hours, str) or len(opening_hours) > 80):
        raise HTTPException(status_code=422, detail="Opening hours too long.")

    updated = update_safe_center_by_id(
        center_id,
        status=status,
        phone=phone.strip() if isinstance(phone, str) else None,
        notes=notes.strip() if isinstance(notes, str) else None,
        opening_hours=opening_hours.strip() if isinstance(opening_hours, str) else None,
    )
    if updated is None:
        raise HTTPException(status_code=404, detail="Center not found.")
    return updated



# --- Step 4.1: Staff (Manager / Field Worker) Auth & Ward Ticket Endpoints ---
import base64 as _b64
import hashlib as _hashlib
import hmac as _hmac
import json as _json
import os as _os
import time as _time
from fastapi import Header as _Header

_STAFF_SECRET = _os.getenv("STAFF_TOKEN_SECRET", "geodrain-local-staff-secret-2026").encode("utf-8")
_MANAGER_PIN = _os.getenv("MANAGER_PIN", "2026")
_WORKER_PIN = _os.getenv("WORKER_PIN", "1234")
_STAFF_TOKEN_TTL = 86400 * 7


def _sign_staff_token(role: str) -> str:
    payload = _json.dumps({"role": role, "exp": int(_time.time()) + _STAFF_TOKEN_TTL}, separators=(",", ":")).encode("utf-8")
    body = _b64.urlsafe_b64encode(payload).decode("ascii").rstrip("=")
    sig = _hmac.new(_STAFF_SECRET, body.encode("ascii"), _hashlib.sha256).hexdigest()
    return f"{body}.{sig}"


def _verify_staff_token(authorization: str | None) -> str:
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Staff sign-in required.")
    token = authorization[7:].strip()
    parts = token.split(".")
    if len(parts) != 2:
        raise HTTPException(status_code=401, detail="Invalid staff token.")
    body, sig = parts
    expected = _hmac.new(_STAFF_SECRET, body.encode("ascii"), _hashlib.sha256).hexdigest()
    if not _hmac.compare_digest(sig, expected):
        raise HTTPException(status_code=401, detail="Invalid staff token.")
    padded = body + "=" * (-len(body) % 4)
    try:
        data = _json.loads(_b64.urlsafe_b64decode(padded).decode("utf-8"))
    except Exception:
        raise HTTPException(status_code=401, detail="Invalid staff token.")
    if int(data.get("exp", 0)) < int(_time.time()):
        raise HTTPException(status_code=401, detail="Session expired. Sign in again.")
    role = data.get("role")
    if role not in ("manager", "worker"):
        raise HTTPException(status_code=403, detail="Unauthorized staff role.")
    return role


@app.post("/api/staff/login")
def staff_login(payload: dict[str, object]) -> dict[str, object]:
    pin = str(payload.get("pin") or "").strip()
    if not pin:
        raise HTTPException(status_code=422, detail="Enter staff PIN.")
    if _hmac.compare_digest(pin, _MANAGER_PIN):
        role = "manager"
    elif _hmac.compare_digest(pin, _WORKER_PIN):
        role = "worker"
    else:
        raise HTTPException(status_code=401, detail="Incorrect staff PIN.")
    return {"token": _sign_staff_token(role), "role": role, "expires_in": _STAFF_TOKEN_TTL}


@app.get("/api/staff/tickets")
def staff_list_tickets(
    status: str = Query(default="ALL"),
    authorization: str | None = _Header(default=None),
) -> dict[str, object]:
    role = _verify_staff_token(authorization)
    all_reports = list_reports()
    if status != "ALL" and status in REPORT_STATUSES:
        filtered = [r for r in all_reports if r.get("status") == status]
    else:
        filtered = all_reports
    return {"role": role, "reports": filtered, "summary": report_summary()}


@app.patch("/api/staff/tickets/{report_id}")
def staff_update_ticket(
    report_id: str,
    payload: dict[str, object],
    authorization: str | None = _Header(default=None),
) -> dict[str, object]:
    role = _verify_staff_token(authorization)
    status = payload.get("status")
    assigned_worker = payload.get("assigned_worker")
    worker_note = payload.get("worker_note")

    if status is not None and status not in REPORT_STATUSES:
        raise HTTPException(status_code=422, detail="Invalid ticket status.")
    if assigned_worker is not None and (not isinstance(assigned_worker, str) or len(assigned_worker) > 80):
        raise HTTPException(status_code=422, detail="Assigned worker name is too long.")
    if worker_note is not None and (not isinstance(worker_note, str) or len(worker_note) > 300):
        raise HTTPException(status_code=422, detail="Worker note must be 300 chars or fewer.")

    existing = get_report(report_id)
    if existing is None:
        raise HTTPException(status_code=404, detail="Ticket not found.")

    updated = update_report(
        report_id,
        status=status if status is not None else existing.get("status"),
        assigned_worker=assigned_worker.strip() if isinstance(assigned_worker, str) else existing.get("assigned_worker", ""),
        worker_note=worker_note.strip() if isinstance(worker_note, str) else existing.get("worker_note", ""),
    )
    return {"role": role, "report": updated}


@app.patch("/api/staff/centers/{center_id}/verify")
def staff_verify_center(
    center_id: str,
    payload: dict[str, object],
    authorization: str | None = _Header(default=None),
) -> dict[str, object]:
    role = _verify_staff_token(authorization)
    if role != "manager":
        raise HTTPException(status_code=403, detail="Only managers can verify safe centers.")
    verified = bool(payload.get("verified", True))
    updated = verify_safe_center(center_id, verified=verified)
    if updated is None:
        raise HTTPException(status_code=404, detail="Center not found.")
    return {"role": role, "center": updated}
