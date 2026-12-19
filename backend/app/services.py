import json
import math
import threading
import time
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone

from app.data.avadi_zones import AVADI_ZONES
from app.data.tamil_nadu_locations import TAMIL_NADU_PRESETS

AVADI_CENTER = (13.1770, 80.0975)
OPEN_METEO_FORECAST = "https://api.open-meteo.com/v1/forecast"
OPEN_METEO_ELEVATION = "https://api.open-meteo.com/v1/elevation"
NOMINATIM_SEARCH = "https://nominatim.openstreetmap.org/search"
NOMINATIM_REVERSE = "https://nominatim.openstreetmap.org/reverse"
OVERPASS_URL = "https://overpass-api.de/api/interpreter"
OSRM_URL = "https://router.project-osrm.org/route/v1/driving"


def clamp(value, lower, upper):
    return max(lower, min(value, upper))


def fetch_json(url, timeout=5, data=None, headers=None):
    request = urllib.request.Request(
        url,
        data=data,
        headers={"User-Agent": "GeoDrain-AI/1.0 (+https://geodrain-ai.vercel.app)", **(headers or {})},
    )
    with urllib.request.urlopen(request, timeout=timeout) as response:
        return json.loads(response.read().decode("utf-8"))


_WEATHER_CACHE = {}
_WEATHER_CACHE_TTL = 300
_NOMINATIM_LOCK = threading.Lock()
_NOMINATIM_LAST_TS = 0.0
_NOMINATIM_MIN_INTERVAL = 1.05
_SEARCH_CACHE = {}
_SEARCH_CACHE_TTL = 600
_REVERSE_CACHE = {}
_REVERSE_CACHE_TTL = 1800
_OVERPASS_CACHE = {}
_OVERPASS_CACHE_TTL = 1800
_ELEVATION_CACHE = {}
_ELEVATION_CACHE_TTL = 21600
_ROUTE_CACHE = {}
_ROUTE_CACHE_TTL = 600
_CENTERS_CACHE = {}
_CENTERS_CACHE_TTL = 1800


def _cache_get(cache, key, ttl):
    entry = cache.get(key)
    if entry and (time.monotonic() - entry[0]) < ttl:
        return entry[1], True
    return None, False


def _cache_set(cache, key, value, max_size=200):
    if len(cache) >= max_size:
        cache.clear()
    cache[key] = (time.monotonic(), value)


def _nominatim_gate():
    global _NOMINATIM_LAST_TS
    with _NOMINATIM_LOCK:
        wait = _NOMINATIM_MIN_INTERVAL - (time.monotonic() - _NOMINATIM_LAST_TS)
        if wait > 0:
            time.sleep(wait)
        _NOMINATIM_LAST_TS = time.monotonic()


def get_live_weather(lat, lng):
    query = urllib.parse.urlencode(
        {
            "latitude": f"{lat:.4f}",
            "longitude": f"{lng:.4f}",
            "current": "temperature_2m,precipitation,rain,relative_humidity_2m",
            "hourly": "precipitation,temperature_2m",
            "forecast_days": 2,
            "timezone": "Asia/Kolkata",
        }
    )
    cache_key = (round(float(lat), 2), round(float(lng), 2))
    now_ts = time.monotonic()
    cached_entry = _WEATHER_CACHE.get(cache_key)
    try:
        if cached_entry and (now_ts - cached_entry[0]) < _WEATHER_CACHE_TTL:
            payload = cached_entry[1]
        else:
            last_err = None
            payload = None
            for attempt in range(2):
                try:
                    payload = fetch_json(f"{OPEN_METEO_FORECAST}?{query}", timeout=12)
                    break
                except (OSError, ValueError) as req_err:
                    last_err = req_err
                    if getattr(req_err, "code", None) == 429:
                        break
                    if attempt == 0:
                        time.sleep(0.5)
            if payload is None:
                if cached_entry:
                    payload = cached_entry[1]
                else:
                    raise last_err if last_err is not None else OSError("Empty weather response")
            elif isinstance(payload, dict):
                if len(_WEATHER_CACHE) > 200:
                    _WEATHER_CACHE.clear()
                _WEATHER_CACHE[cache_key] = (now_ts, payload)
        current = payload.get("current", {})
        hourly = payload.get("hourly", {})
        hourly_times = hourly.get("time", [])
        hourly_rain = hourly.get("precipitation", [])
        hourly_temps = hourly.get("temperature_2m", [])
        hourly_forecast = []
        for index, forecast_time in enumerate(hourly_times[:48]):
            rain_value = hourly_rain[index] if index < len(hourly_rain) else 0
            temp_value = hourly_temps[index] if index < len(hourly_temps) else None
            hourly_forecast.append(
                {
                    "time": forecast_time,
                    "rain_mm": rain_value,
                    "temp_c": temp_value,
                    "predicted_risk_score": round(clamp(float(rain_value or 0) * 1.8 + 18, 0, 100)),
                }
            )

        if len(hourly_forecast) < 24:
            start_time = datetime.now(timezone.utc).replace(minute=0, second=0, microsecond=0)
            for index in range(len(hourly_forecast), 24):
                hourly_forecast.append(
                    {
                        "time": (start_time + timedelta(hours=index)).isoformat(),
                        "rain_mm": None,
                        "temp_c": None,
                        "predicted_risk_score": None,
                    }
                )
        precipitation = current.get("precipitation")
        rain = current.get("rain")
        return {
            "status": "ok",
            "weather_status": "LIVE",
            "temperature_c": current.get("temperature_2m"),
            "rain_mm": rain if rain is not None else precipitation,
            "precipitation_mm": precipitation,
            "humidity_percent": current.get("relative_humidity_2m"),
            "hourly_forecast": hourly_forecast,
            "source": "Open-Meteo",
            "lat": lat,
            "lng": lng,
        }
    except (OSError, ValueError, KeyError, TypeError) as weather_err:
        print(f"[weather] Open-Meteo fallback: {weather_err}", flush=True)
        return {
            "status": "fallback",
            "weather_status": "OFFLINE",
            "temperature_c": None,
            "rain_mm": None,
            "precipitation_mm": None,
            "humidity_percent": None,
            "hourly_forecast": [
                {
                    "time": (datetime.now(timezone.utc).replace(minute=0, second=0, microsecond=0) + timedelta(hours=index)).isoformat(),
                    "rain_mm": None,
                    "temp_c": None,
                    "predicted_risk_score": None,
                }
                for index in range(24)
            ],
            "source": "unavailable",
            "lat": lat,
            "lng": lng,
            "message": "Live weather is temporarily unavailable.",
        }


def search_locations(query):
    normalized = query.strip().casefold()
    presets = [
        {**location, "source": "preset"}
        for location in TAMIL_NADU_PRESETS
        if not normalized
        or normalized in location["name"].casefold()
        or normalized in location["district"].casefold()
    ]
    tn_states = ("tamil nadu", "tamilnadu", "\u0ba4\u0bae\u0bbf\u0bb4\u0bcd\u0ba8\u0bbe\u0b9f\u0bc1")
    non_tn_states = ("kerala", "karnataka", "andhra pradesh", "telangana")
    remote = []
    if normalized:
        clean_query = query.strip()
        has_tamil = any("\u0b80" <= ch <= "\u0bff" for ch in clean_query)
        photon_query = {"q": clean_query, "limit": 10, "bbox": "76.0,8.0,80.4,13.6"}
        if not has_tamil:
            photon_query["lang"] = "en"
        try:
            photon_payload = fetch_json(
                f"https://photon.komoot.io/api/?{urllib.parse.urlencode(photon_query)}",
                timeout=5,
                headers={"Accept-Language": "en"},
            )
            for feature in photon_payload.get("features", []):
                props = feature.get("properties", {})
                coords = feature.get("geometry", {}).get("coordinates", [])
                if len(coords) < 2:
                    continue
                lng, lat = float(coords[0]), float(coords[1])
                if not (8.0 <= lat <= 13.6 and 76.0 <= lng <= 80.4):
                    continue
                cc = str(props.get("countrycode", "")).upper()
                if cc and cc != "IN":
                    continue
                state = str(props.get("state", "")).strip()
                state_cf = state.casefold()
                if any(other in state_cf for other in non_tn_states):
                    continue
                name = str(
                    props.get("name") or props.get("street") or props.get("district") or props.get("city") or ""
                ).strip()
                if not name:
                    continue
                parts = []
                for part in (props.get("district") or props.get("locality") or props.get("street"), props.get("city") or props.get("county") or state):
                    text = str(part or "").strip()
                    if text and text.casefold() != name.casefold() and text.casefold() not in [p.casefold() for p in parts]:
                        parts.append(text)
                remote.append(
                    {
                        "name": name,
                        "district": ", ".join(parts) or "Tamil Nadu",
                        "lat": lat,
                        "lng": lng,
                        "source": "photon",
                        "admin1": state,
                    }
                )
        except (OSError, ValueError, KeyError, TypeError):
            remote = []

        if len(remote) < 4:
            q_text = clean_query if "tamil nadu" in normalized else f"{clean_query}, Tamil Nadu, India"
            params = urllib.parse.urlencode(
                {"q": q_text, "format": "jsonv2", "addressdetails": 1, "limit": 8}
            )
            try:
                search_cache_key = q_text.casefold()
                payload, hit = _cache_get(_SEARCH_CACHE, search_cache_key, _SEARCH_CACHE_TTL)
                if not hit:
                    _nominatim_gate()
                    payload = fetch_json(
                        f"{NOMINATIM_SEARCH}?{params}",
                        timeout=6,
                        headers={"Accept-Language": "en"},
                    )
                    if isinstance(payload, list):
                        _cache_set(_SEARCH_CACHE, search_cache_key, payload, max_size=200)
                for result in payload:
                    address = result.get("address", {})
                    state = str(address.get("state", "")).strip()
                    state_cf = state.casefold()
                    if any(other in state_cf for other in non_tn_states):
                        continue
                    lat, lng = float(result["lat"]), float(result["lon"])
                    if not (8.0 <= lat <= 13.6 and 76.0 <= lng <= 80.4):
                        continue
                    if state_cf and state_cf not in tn_states:
                        continue
                    name = result.get("name") or result.get("display_name", "Tamil Nadu place").split(",")[0]
                    remote.append(
                        {
                            "name": name,
                            "district": address.get("suburb") or address.get("city") or address.get("state_district") or address.get("county") or "Tamil Nadu",
                            "lat": lat,
                            "lng": lng,
                            "source": "geocoding",
                            "admin1": state,
                        }
                    )
            except (OSError, ValueError, KeyError, TypeError):
                pass

    remote.sort(key=lambda result: (str(result.get("admin1", "")).casefold() not in tn_states,))
    combined = presets + remote
    unique = []
    seen = set()
    for result in combined:
        key = (round(result["lat"], 4), round(result["lng"], 4))
        if key in seen:
            continue
        seen.add(key)
        unique.append({key: value for key, value in result.items() if key != "admin1"})
    return unique[:12]


def _format_nominatim_place(address, payload, lat, lng):
    def pick(*keys):
        for key in keys:
            val = str(address.get(key) or "").strip()
            if val:
                return val
        return ""

    locality = pick(
        "village",
        "town",
        "suburb",
        "hamlet",
        "neighbourhood",
        "quarter",
        "municipality",
        "city_district",
        "city",
        "locality",
        "isolated_dwelling",
    )
    road = pick("road", "pedestrian")
    county = pick("county")
    district = pick("state_district", "county", "city_district", "city") or "Tamil Nadu"
    for suffix in (" district", " District"):
        if district.endswith(suffix):
            district = district[: -len(suffix)].strip()

    skip_cf = {"india", "tamil nadu", "tamilnadu", "தமிழ்நாடு", "unknown"}
    display_parts = []
    for part in str(payload.get("display_name") or "").split(","):
        cleaned = part.strip()
        if not cleaned or cleaned.replace(" ", "").isdigit() or cleaned.casefold() in skip_cf:
            continue
        display_parts.append(cleaned)

    is_generic = False
    if locality:
        name = f"{locality}, {district}" if district and district.casefold() != locality.casefold() else locality
    elif county:
        name = f"{county}, {district}" if district and district.casefold() != county.casefold() else county
    elif road:
        name = f"{road}, {district}" if district and district.casefold() != road.casefold() else road
    elif display_parts:
        first_part = display_parts[0]
        second_part = display_parts[1] if len(display_parts) > 1 else ""
        name = f"{first_part}, {second_part}" if second_part and second_part.casefold() != first_part.casefold() else first_part
    else:
        payload_name = str(payload.get("name") or "").strip()
        if payload_name and payload_name.casefold() not in skip_cf:
            name = payload_name
        else:
            nearest = min(
                TAMIL_NADU_PRESETS,
                key=lambda place: haversine_km((lat, lng), (place["lat"], place["lng"])),
            )
            name = f"Near {nearest['name']}"
            district = nearest["district"]
            is_generic = True

    return name, district, is_generic


def reverse_location(lat, lng):
    rev_key = (round(float(lat), 4), round(float(lng), 4))
    cached_rev, hit = _cache_get(_REVERSE_CACHE, rev_key, _REVERSE_CACHE_TTL)
    if hit:
        return dict(cached_rev)
    params = urllib.parse.urlencode(
        {"lat": f"{lat:.6f}", "lon": f"{lng:.6f}", "format": "jsonv2", "addressdetails": 1, "zoom": 16}
    )
    try:
        _nominatim_gate()
        payload = fetch_json(
            f"{NOMINATIM_REVERSE}?{params}",
            timeout=6,
            headers={"Accept-Language": "en"},
        )
        address = payload.get("address", {})
        state = address.get("state", "")
        if state and state.casefold() not in ("tamil nadu", "tamilnadu", "தமிழ்நாடு") and not (8.0 <= lat <= 13.7 and 76.2 <= lng <= 80.5):
            return {
                "name": "Outside Tamil Nadu coverage",
                "district": state or "Tamil Nadu",
                "lat": lat,
                "lng": lng,
                "source": "OpenStreetMap Nominatim",
            }
        name, district, is_generic = _format_nominatim_place(address, payload, lat, lng)
        result = {"name": name, "district": district, "lat": lat, "lng": lng, "source": "OpenStreetMap Nominatim"}
        if not is_generic:
            _cache_set(_REVERSE_CACHE, rev_key, result, max_size=300)
        return result
    except (OSError, ValueError, KeyError, TypeError):
        nearest = min(
            TAMIL_NADU_PRESETS,
            key=lambda place: haversine_km((lat, lng), (place["lat"], place["lng"])),
        )
        return {
            "name": f"Near {nearest['name']}",
            "district": nearest["district"],
            "lat": lat,
            "lng": lng,
            "source": "nearest Tamil Nadu place fallback",
        }

def get_elevations(points):
    if not points:
        return []
    elev_key = tuple((round(float(p[0]), 4), round(float(p[1]), 4)) for p in points)
    cached_elev, hit = _cache_get(_ELEVATION_CACHE, elev_key, _ELEVATION_CACHE_TTL)
    if hit:
        return list(cached_elev)
    query = urllib.parse.urlencode(
        {
            "latitude": ",".join(f"{point[0]:.5f}" for point in points),
            "longitude": ",".join(f"{point[1]:.5f}" for point in points),
        }
    )
    try:
        payload = fetch_json(f"{OPEN_METEO_ELEVATION}?{query}", timeout=8)
        elevations = payload.get("elevation", [])
        if isinstance(elevations, (int, float)):
            elevations = [elevations]
        if len(elevations) == len(points):
            parsed = [float(value) if value is not None else None for value in elevations]
            if any(value is not None for value in parsed):
                _cache_set(_ELEVATION_CACHE, elev_key, parsed, max_size=300)
            return parsed
    except (OSError, ValueError, KeyError, TypeError):
        pass
    return [None] * len(points)


def haversine_km(point_a, point_b):
    lat_a, lng_a = map(math.radians, point_a)
    lat_b, lng_b = map(math.radians, point_b)
    delta_lat = lat_b - lat_a
    delta_lng = lng_b - lng_a
    value = math.sin(delta_lat / 2) ** 2 + math.cos(lat_a) * math.cos(lat_b) * math.sin(delta_lng / 2) ** 2
    return 6371 * 2 * math.atan2(math.sqrt(value), math.sqrt(1 - value))


def _overpass_roads(lat, lng):
    overpass_key = (round(float(lat), 3), round(float(lng), 3))
    cached_roads, hit = _cache_get(_OVERPASS_CACHE, overpass_key, _OVERPASS_CACHE_TTL)
    if hit:
        return [dict(road) for road in cached_roads]
    query = (
        "[out:json][timeout:5];"
        f'way(around:2000,{lat:.6f},{lng:.6f})["highway"]["name"];'
        "out center 15;"
    )
    body = urllib.parse.urlencode({"data": query}).encode("utf-8")
    payload = fetch_json(
        OVERPASS_URL,
        timeout=6,
        data=body,
        headers={"Content-Type": "application/x-www-form-urlencoded"},
    )
    roads = []
    for element in payload.get("elements", []):
        center = element.get("center")
        name = element.get("tags", {}).get("name")
        if center and name:
            roads.append({"name": name, "lat": center["lat"], "lng": center["lon"]})
        if len(roads) >= 15:
            break
    if roads:
        _cache_set(_OVERPASS_CACHE, overpass_key, roads, max_size=150)
    return roads


def _fallback_roads(lat, lng, location_name):
    import re

    raw_name = str(location_name or "").strip()
    if not raw_name or raw_name.lower().startswith(("finding nearby", "selected ", "tamil nadu location", "my live location")):
        base_name = "Local Area"
    else:
        base_name = raw_name.split(",")[0].split("·")[0].strip()
        old_suffix = (
            r"(?:\s+(?:Central Junction|North Link Road|South Market Road|East Service Road|"
            r"West Lake Road|Northeast Sector|Southwest Sector|Southeast Link Road|"
            r"Northwest Main Road|Outer Ring Sector))+$"
        )
        base_name = re.sub(old_suffix, "", base_name, flags=re.IGNORECASE).strip()
        if len(base_name) > 28:
            base_name = base_name[:28].rsplit(" ", 1)[0].strip() or base_name[:28]
        if not base_name:
            base_name = "Local Area"

    offsets = [
        (0.000, 0.000), (0.008, 0.000), (-0.008, 0.000), (0.000, 0.009),
        (0.000, -0.009), (0.006, 0.007), (-0.006, -0.007),
        (0.006, -0.007), (-0.006, 0.007), (0.012, 0.003),
    ]
    directions = [
        "Central", "North", "South", "East", "West",
        "North-East", "South-West", "South-East", "North-West", "Outer Area",
    ]
    return [
        {
            "name": f"{base_name} · {name}",
            "lat": clamp(lat + delta_lat, 8.0, 13.6),
            "lng": clamp(lng + delta_lng, 76.0, 80.4),
        }
        for (delta_lat, delta_lng), name in zip(offsets, directions)
    ]


def _road_zones(lat, lng, location_name):
    try:
        roads = _overpass_roads(lat, lng)
    except (OSError, ValueError, KeyError, TypeError):
        roads = []
    used_fallback = not roads
    if not roads:
        roads = _fallback_roads(lat, lng, location_name)

    elevations = get_elevations([(road["lat"], road["lng"]) for road in roads])
    zones = []
    for index, (road, elevation) in enumerate(zip(roads, elevations)):
        zones.append(
            {
                "name": road["name"],
                "lat": road["lat"],
                "lng": road["lng"],
                "elevation_m": round(elevation, 1) if elevation is not None else None,
                "slope_percent": round(0.6 + (index % 5) * 0.35, 1),
                "drain_capacity_mm": round(24 + (index % 6) * 5, 1),
                "green_cover_ratio": round(0.18 + (index % 7) * 0.055, 2),
                "elevation_source": "Open-Meteo" if elevation is not None else "unavailable",
            }
        )
    return zones, "generated sectors" if used_fallback else "OpenStreetMap roads"


def score_zones(rainfall_mm, zones):
    predicted = []
    for zone in zones:
        elev_m = zone.get("elevation_m")
        elevation_factor = clamp((24 - elev_m) / 14, 0, 1) if elev_m is not None else 0.5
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
        risk_level = "HIGH" if risk_score >= 70 else "MEDIUM" if risk_score >= 40 else "LOW"
        runoff_mm = max(0, rainfall_mm - zone["drain_capacity_mm"] * 0.55)
        depth_cm = runoff_mm * 0.1 * (1 + elevation_factor * 0.25 + slope_factor * 0.35) * (1 - green_cover * 0.25)
        predicted.append(
            {
                **zone,
                "flood_risk_score": risk_score,
                "risk_level": risk_level,
                "estimated_water_depth_cm": round(depth_cm, 1),
                "heat_island_score": round((1 - green_cover) * 100),
            }
        )

    scores = [zone["flood_risk_score"] for zone in predicted]
    summary = {
        "high_risk_count": sum(zone["risk_level"] == "HIGH" for zone in predicted),
        "medium_risk_count": sum(zone["risk_level"] == "MEDIUM" for zone in predicted),
        "low_risk_count": sum(zone["risk_level"] == "LOW" for zone in predicted),
        "avg_risk_score": round(math.fsum(scores) / len(scores), 1) if scores else 0,
    }
    elev_zones = [zone for zone in predicted if zone.get("elevation_m") is not None]
    safe_ground = max(elev_zones, key=lambda zone: zone["elevation_m"], default=None)
    safe_point = None if safe_ground is None else {
        "lat": safe_ground["lat"],
        "lng": safe_ground["lng"],
        "name": safe_ground["name"],
        "elevation_m": safe_ground["elevation_m"],
    }
    return predicted, summary, safe_point


def scan_flood_zones(lat, lng, rainfall_mm, location_name):
    if haversine_km((lat, lng), AVADI_CENTER) <= 3:
        zones = [dict(zone) for zone in AVADI_ZONES]
        source = "Avadi reference zones"
    else:
        zones, source = _road_zones(lat, lng, location_name)
    predicted, summary, safe_ground = score_zones(rainfall_mm, zones)
    return {
        "location_name": location_name,
        "lat": lat,
        "lng": lng,
        "rainfall_mm": rainfall_mm,
        "source": source,
        "zones": predicted,
        "summary": summary,
        "nearest_safe_high_ground": safe_ground,
    }


def _sample_points(coordinates, limit=24):
    if len(coordinates) <= limit:
        return coordinates[:]
    indices = sorted({round(index * (len(coordinates) - 1) / (limit - 1)) for index in range(limit)})
    return [coordinates[index] for index in indices]


def _point_to_segment_distance_m(plat, plng, alat, alng, blat, blng):
    cos_lat = math.cos(math.radians(plat))
    mx = 111320.0 * cos_lat
    my = 110540.0
    ax = (alng - plng) * mx
    ay = (alat - plat) * my
    bx = (blng - plng) * mx
    by = (blat - plat) * my
    dx = bx - ax
    dy = by - ay
    denom = dx * dx + dy * dy
    if denom <= 1e-9:
        return math.hypot(ax, ay)
    t = clamp(-(ax * dx + ay * dy) / denom, 0.0, 1.0)
    return math.hypot(ax + t * dx, ay + t * dy)


def _reports_along_route(coordinates, active_reports, radius_m=220.0):
    if not active_reports or len(coordinates) < 2:
        return []
    lats = [pt[1] for pt in coordinates]
    lngs = [pt[0] for pt in coordinates]
    margin = 0.005
    min_lat, max_lat = min(lats) - margin, max(lats) + margin
    min_lng, max_lng = min(lngs) - margin, max(lngs) + margin

    matched = []
    for report in active_reports:
        try:
            rlat = float(report["lat"])
            rlng = float(report["lng"])
        except (KeyError, TypeError, ValueError):
            continue
        if not (min_lat <= rlat <= max_lat and min_lng <= rlng <= max_lng):
            continue
        best_m = math.inf
        for i in range(len(coordinates) - 1):
            a = coordinates[i]
            b = coordinates[i + 1]
            dist = _point_to_segment_distance_m(rlat, rlng, a[1], a[0], b[1], b[0])
            if dist < best_m:
                best_m = dist
                if best_m <= 25.0:
                    break
        if best_m <= radius_m:
            matched.append(
                {
                    "id": report.get("id", ""),
                    "ticket_code": report.get("ticket_code", ""),
                    "location_name": report.get("location_name", ""),
                    "issue_type": report.get("issue_type", ""),
                    "severity": report.get("severity", "MODERATE"),
                    "status": report.get("status", "REPORTED"),
                    "lat": rlat,
                    "lng": rlng,
                    "distance_m": round(best_m),
                }
            )
    matched.sort(key=lambda item: item["distance_m"])
    return matched[:10]


def _route_signature(route):
    coords = route["geometry"]["coordinates"]
    samples = _sample_points(coords, limit=7)
    sig_pts = tuple((round(pt[0], 3), round(pt[1], 3)) for pt in samples)
    return (round(float(route.get("distance", 0)) / 100.0), sig_pts)


def _route_risk(coordinates, rainfall_mm):
    sampled = _sample_points(coordinates)
    points = [(point[1], point[0]) for point in sampled]
    elevations = get_elevations(points)
    known = [value for value in elevations if value is not None]
    if known:
        elevation_available = True
        base = sum(known) / len(known)
        normalized_elevations = [value if value is not None else base for value in elevations]
        minimum = min(normalized_elevations)
        maximum = max(normalized_elevations)
        high_ground_relief = max(0, maximum - minimum)
        score = clamp(
            rainfall_mm * 0.28 + max(0, 24 - minimum) * 2.3 - high_ground_relief * 0.6,
            0,
            100,
        )
        water_profile = [
            round(
                max(0, (rainfall_mm - 24) * 0.1 * (1 + max(0, 24 - elevation) * 0.035)),
                1,
            )
            for elevation in normalized_elevations
        ]
        depth_cm = max(water_profile, default=0.0)
        flooded_segments = 0
        in_flooded_segment = False
        for point_depth in water_profile:
            currently_flooded = point_depth >= 1
            if currently_flooded and not in_flooded_segment:
                flooded_segments += 1
            in_flooded_segment = currently_flooded
        min_elev_out = round(minimum, 1)
        elev_profile_out = [round(value, 1) for value in normalized_elevations]
    else:
        elevation_available = False
        score = clamp(rainfall_mm * 0.35, 0, 100)
        depth_cm = round(max(0.0, (rainfall_mm - 24) * 0.1), 1)
        water_profile = [depth_cm for _ in points]
        flooded_segments = 1 if depth_cm >= 1 else 0
        min_elev_out = None
        elev_profile_out = []

    return (
        round(score),
        round(depth_cm, 1),
        min_elev_out,
        elev_profile_out,
        water_profile,
        flooded_segments,
        elevation_available,
    )


def _make_route(route, rainfall_mm, source, active_reports=None):
    coordinates = route["geometry"]["coordinates"]
    (
        score,
        depth,
        min_elevation,
        elevation_profile,
        water_profile,
        flooded_segments,
        elevation_available,
    ) = _route_risk(coordinates, rainfall_mm)
    route_reports = _reports_along_route(coordinates, active_reports or [])
    report_boost = min(
        45,
        sum(20 if item["severity"] == "CRITICAL" else 10 for item in route_reports),
    )
    total_score = round(clamp(score + report_boost, 0, 100))
    level = "HIGH" if total_score >= 70 else "MEDIUM" if total_score >= 40 else "LOW"
    return {
        "coordinates": [[lat, lng] for lng, lat in coordinates],
        "distance_km": round(route["distance"] / 1000, 2),
        "duration_min": round(route["duration"] / 60, 1),
        "max_water_depth_cm": depth,
        "risk_score": total_score,
        "risk_level": level,
        "flood_warning": level if level != "LOW" else None,
        "minimum_elevation_m": min_elevation,
        "elevation_available": elevation_available,
        "elevation_profile_m": elevation_profile,
        "water_depth_profile_cm": water_profile,
        "flooded_segments": flooded_segments,
        "route_reports": route_reports,
        "active_report_count": len(route_reports),
        "critical_report_count": sum(1 for item in route_reports if item["severity"] == "CRITICAL"),
        "report_risk_boost": report_boost,
        "source": source,
    }


def _perpendicular_waypoints(coordinates, target_lng, target_lat, offset=0.009):
    if len(coordinates) < 2:
        return []
    closest_idx = min(
        range(len(coordinates)),
        key=lambda i: (coordinates[i][0] - target_lng) ** 2 + (coordinates[i][1] - target_lat) ** 2,
    )
    prev_pt = coordinates[max(0, closest_idx - 1)]
    next_pt = coordinates[min(len(coordinates) - 1, closest_idx + 1)]
    dx = next_pt[0] - prev_pt[0]
    dy = next_pt[1] - prev_pt[1]
    mag = math.hypot(dx, dy) or 1.0
    candidates = [
        [target_lng - dy / mag * offset, target_lat + dx / mag * offset],
        [target_lng + dy / mag * offset, target_lat - dx / mag * offset],
    ]
    elevations = get_elevations([(c[1], c[0]) for c in candidates])
    ranked = sorted(
        zip(candidates, elevations),
        key=lambda item: item[1] if item[1] is not None else -math.inf,
        reverse=True,
    )
    return [c for c, _ in ranked]


def _elevated_bypass_waypoints(coordinates):
    sampled = _sample_points(coordinates)
    if len(sampled) < 2:
        return []
    elevations = get_elevations([(point[1], point[0]) for point in sampled])
    known = [(index, elevation) for index, elevation in enumerate(elevations) if elevation is not None]
    target_idx = min(known, key=lambda item: item[1])[0] if known else len(sampled) // 2
    target = sampled[target_idx]
    return _perpendicular_waypoints(sampled, target[0], target[1], offset=0.011)


def _request_osrm_routes(start_lng, start_lat, end_lng, end_lat, waypoint=None):
    wp_key = None if waypoint is None else (round(float(waypoint[0]), 4), round(float(waypoint[1]), 4))
    cache_key = (round(float(start_lat), 4), round(float(start_lng), 4), round(float(end_lat), 4), round(float(end_lng), 4), wp_key)
    cached, hit = _cache_get(_ROUTE_CACHE, cache_key, _ROUTE_CACHE_TTL)
    if hit:
        return list(cached)

    points = [[start_lng, start_lat]]
    if waypoint is not None:
        points.append(waypoint)
    points.append([end_lng, end_lat])
    coordinate_path = ";".join(f"{lng:.6f},{lat:.6f}" for lng, lat in points)
    query = urllib.parse.urlencode(
        {
            "overview": "full",
            "geometries": "geojson",
            "alternatives": "false" if waypoint is not None else "true",
        }
    )
    payload = fetch_json(f"{OSRM_URL}/{coordinate_path}?{query}", timeout=8)
    routes = payload.get("routes", [])
    if routes:
        _cache_set(_ROUTE_CACHE, cache_key, routes, max_size=120)
    return routes


def _apply_route_savings(normal, safe):
    normal_depth = normal["max_water_depth_cm"]
    safe_depth = safe["max_water_depth_cm"]
    saved_depth = round(max(0.0, normal_depth - safe_depth), 1)
    safe["water_depth_saved_cm"] = saved_depth

    avoided_flooded = max(0, normal.get("flooded_segments", 0) - safe.get("flooded_segments", 0))
    safe["flooded_segments_avoided"] = avoided_flooded

    reports_avoided = max(0, normal.get("active_report_count", 0) - safe.get("active_report_count", 0))
    safe["reports_avoided"] = reports_avoided

    if reports_avoided > 0 and saved_depth > 0:
        safe["avoided_risk_summary"] = (
            f"Avoided {reports_avoided} active report(s) and lowered water by {saved_depth} cm"
        )
    elif reports_avoided > 0:
        safe["avoided_risk_summary"] = (
            f"Avoided {reports_avoided} active water/drain report(s)"
        )
    elif saved_depth > 0:
        safe["avoided_risk_summary"] = (
            f"Lower estimated water depth by {saved_depth} cm"
        )
    elif safe.get("active_report_count", 0) > 0:
        safe["avoided_risk_summary"] = (
            f"{safe['active_report_count']} active report(s) near available routes"
        )
    else:
        safe["avoided_risk_summary"] = ""


def find_safe_routes(start_lat, start_lng, end_lat, end_lng, rainfall_mm, active_reports=None):
    reports = active_reports or []
    start = [start_lng, start_lat]
    end = [end_lng, end_lat]
    geometric_fallback = False
    raw_candidates = []
    seen_sigs = set()

    def add_candidate(raw_route, label_source):
        sig = _route_signature(raw_route)
        if sig in seen_sigs:
            return False
        seen_sigs.add(sig)
        raw_candidates.append((raw_route, label_source))
        return True

    try:
        routes = _request_osrm_routes(start_lng, start_lat, end_lng, end_lat, waypoint=None)
        if not routes:
            raise ValueError("No route returned")
        normal_raw = min(routes, key=lambda route: route.get("duration", float("inf")))
        for route in routes:
            add_candidate(route, "OSRM")

        scored_initial = [
            (_make_route(r, rainfall_mm, src, reports), r)
            for r, src in raw_candidates
        ]
        normal = _make_route(normal_raw, rainfall_mm, "OSRM", reports)
        best_scored, best_raw = min(
            scored_initial,
            key=lambda item: (item[0]["risk_score"], item[0]["active_report_count"], item[0]["max_water_depth_cm"], item[0]["duration_min"]),
        )

        needs_bypass = (
            best_scored["active_report_count"] > 0
            or (rainfall_mm >= 40 and (best_scored["max_water_depth_cm"] >= 1.0 or best_scored["flooded_segments"] > 0))
        )
        if needs_bypass:
            waypoints = []
            if best_scored["route_reports"]:
                first_rep = best_scored["route_reports"][0]
                waypoints.extend(
                    _perpendicular_waypoints(
                        best_raw["geometry"]["coordinates"],
                        first_rep["lng"],
                        first_rep["lat"],
                        offset=0.0085,
                    )
                )
            else:
                waypoints.extend(_elevated_bypass_waypoints(best_raw["geometry"]["coordinates"]))

            for waypoint in waypoints[:3]:
                try:
                    bypass_list = _request_osrm_routes(start_lng, start_lat, end_lng, end_lat, waypoint=waypoint)
                    if bypass_list:
                        add_candidate(bypass_list[0], "OSRM alternate bypass")
                except (OSError, ValueError, KeyError, TypeError, IndexError):
                    continue

        scored_pairs = [
            (_make_route(r, rainfall_mm, src, reports), r)
            for r, src in raw_candidates
        ]
    except (OSError, ValueError, KeyError, TypeError, IndexError):
        geometric_fallback = True
        delta_lat = end_lat - start_lat
        delta_lng = end_lng - start_lng
        direct = [start, end]
        detour = [start, [start_lng + delta_lng / 2 - 0.012, start_lat + delta_lat / 2 + 0.012], end]
        distance = haversine_km((start_lat, start_lng), (end_lat, end_lng))
        speed_kmh = 32
        normal_raw = {"geometry": {"coordinates": direct}, "distance": distance * 1000 * 1.25, "duration": distance / speed_kmh * 3600 * 1.25}
        detour_raw = {"geometry": {"coordinates": detour}, "distance": distance * 1000 * 1.65, "duration": distance / speed_kmh * 3600 * 1.8}
        normal = _make_route(normal_raw, rainfall_mm, "geometric fallback", reports)
        detour_scored = _make_route(detour_raw, rainfall_mm, "geometric detour fallback", reports)
        scored_pairs = [(normal, normal_raw), (detour_scored, detour_raw)]

    scored_pairs.sort(
        key=lambda item: (item[0]["risk_score"], item[0]["active_report_count"], item[0]["max_water_depth_cm"], item[0]["duration_min"])
    )
    safe = dict(scored_pairs[0][0])
    _apply_route_savings(normal, safe)

    alternate_routes = []
    for idx_r, (item, _) in enumerate(scored_pairs[:3]):
        copy_item = dict(item)
        copy_item["route_id"] = f"route-{idx_r + 1}"
        copy_item["is_recommended"] = idx_r == 0
        copy_item["is_fastest"] = (
            abs(copy_item["distance_km"] - normal["distance_km"]) < 0.05
            and abs(copy_item["duration_min"] - normal["duration_min"]) < 0.5
        )
        copy_item["label"] = "Safest Route" if idx_r == 0 else f"Alternate {idx_r + 1}"
        alternate_routes.append(copy_item)

    any_elev = any(r.get("elevation_available") for r in alternate_routes)
    if geometric_fallback:
        src_label = "Geometric fallback (OSRM unavailable)"
    elif any_elev:
        src_label = "OSRM + Open-Meteo Elevation + Reports"
    else:
        src_label = "OSRM + Reports"

    return {
        "normal_route": normal,
        "safe_route": safe,
        "alternate_routes": alternate_routes,
        "source": src_label,
        "rainfall_mm": rainfall_mm,
        "reports_checked": len(reports),
    }


def _clean_phone(raw):
    if not raw:
        return "", ""
    first = str(raw).split(";")[0].split(",")[0].strip()
    has_plus = first.startswith("+")
    digits = "".join(ch for ch in first if ch.isdigit())
    if len(digits) < 3 or len(digits) > 15:
        return "", ""
    tel = f"+{digits}" if has_plus else digits
    return first[:40], tel


def _classify_osm_center(tags):
    amenity = str(tags.get("amenity", "")).lower()
    social = str(tags.get("social_facility", "")).lower()
    shop = str(tags.get("shop", "")).lower()
    name_cf = str(tags.get("name", "")).casefold()
    if amenity in ("shelter", "community_centre", "social_facility") or social == "shelter":
        return "shelter"
    if amenity in ("hospital", "clinic", "pharmacy"):
        return "medical"
    if amenity == "drinking_water":
        return "water"
    if (
        amenity in ("soup_kitchen", "food_bank", "restaurant", "fast_food", "cafe")
        or shop in ("supermarket", "convenience")
        or "unavagam" in name_cf
        or "\u0b89\u0ba3\u0bb5\u0b95\u0bae\u0bcd" in name_cf
    ):
        return "food"
    return None


def _extract_osm_center(element, ref_lat, ref_lng):
    el_type = element.get("type", "node")
    el_id = element.get("id")
    tags = element.get("tags") or {}
    category = _classify_osm_center(tags)
    if not category or el_id is None:
        return None
    if el_type == "node":
        lat = element.get("lat")
        lng = element.get("lon")
    else:
        center = element.get("center") or {}
        lat = center.get("lat")
        lng = center.get("lon")
    if lat is None or lng is None:
        return None
    try:
        lat_f, lng_f = float(lat), float(lng)
    except (TypeError, ValueError):
        return None

    name = str(tags.get("name") or tags.get("name:en") or "").strip()
    if not name:
        if category == "water":
            name = "Drinking Water Point"
        elif category == "shelter":
            name = "Public Shelter / Community Hall"
        else:
            return None

    addr_parts = [
        tags.get("addr:housenumber"),
        tags.get("addr:street"),
        tags.get("addr:suburb") or tags.get("addr:neighbourhood"),
        tags.get("addr:city") or tags.get("addr:district"),
    ]
    address = ", ".join(str(p).strip() for p in addr_parts if p and str(p).strip())
    raw_phone = (
        tags.get("phone")
        or tags.get("contact:phone")
        or tags.get("contact:mobile")
        or tags.get("mobile")
        or ""
    )
    phone_display, phone_tel = _clean_phone(raw_phone)
    name_cf = name.casefold()
    is_amma = "amma unavagam" in name_cf or "\u0b85\u0bae\u0bcd\u0bae\u0bbe \u0b89\u0ba3\u0bb5\u0b95\u0bae\u0bcd" in name_cf
    sublabel = (
        "Amma Unavagam"
        if is_amma
        else (tags.get("amenity") or tags.get("shop") or category).replace("_", " ").title()
    )
    dist_m = round(haversine_km((ref_lat, ref_lng), (lat_f, lng_f)) * 1000)

    return {
        "id": f"osm-{el_type}-{el_id}",
        "osm_ref": f"{el_type}/{el_id}",
        "db_id": None,
        "name": name,
        "category": category,
        "sublabel": sublabel,
        "is_amma_unavagam": is_amma,
        "lat": lat_f,
        "lng": lng_f,
        "address": address,
        "phone": phone_display,
        "phone_tel": phone_tel,
        "opening_hours": str(tags.get("opening_hours", "")).strip()[:80],
        "status": "UNKNOWN",
        "notes": "",
        "verified": False,
        "source": "osm",
        "distance_m": dist_m,
        "updated_at": None,
    }


def _fetch_overpass_centers(lat, lng, radius_m, category):
    import json
    import urllib.request

    cache_key = (round(float(lat), 3), round(float(lng), 3), int(radius_m), category)
    cached, hit = _cache_get(_CENTERS_CACHE, cache_key, _CENTERS_CACHE_TTL)
    if hit:
        return [dict(item) for item in cached], True

    if category == "shelter":
        clauses = [f'nwr(around:{radius_m},{lat:.5f},{lng:.5f})["amenity"~"^(shelter|community_centre|social_facility)$"];']
    elif category == "food":
        clauses = [
            f'nwr(around:{radius_m},{lat:.5f},{lng:.5f})["amenity"~"^(soup_kitchen|food_bank|restaurant|fast_food|cafe)$"]["name"];',
            f'nwr(around:{radius_m},{lat:.5f},{lng:.5f})["shop"~"^(supermarket|convenience)$"]["name"];',
        ]
    elif category == "medical":
        clauses = [f'nwr(around:{radius_m},{lat:.5f},{lng:.5f})["amenity"~"^(hospital|clinic|pharmacy)$"];']
    elif category == "water":
        clauses = [f'nwr(around:{radius_m},{lat:.5f},{lng:.5f})["amenity"="drinking_water"];']
    else:
        clauses = [
            f'nwr(around:{radius_m},{lat:.5f},{lng:.5f})["amenity"~"^(shelter|community_centre|social_facility|soup_kitchen|food_bank|drinking_water|hospital|clinic|pharmacy)$"];',
            f'nwr(around:{radius_m},{lat:.5f},{lng:.5f})["shop"~"^(supermarket|convenience)$"]["name"];',
            f'nwr(around:{radius_m},{lat:.5f},{lng:.5f})["amenity"~"^(restaurant|fast_food)$"]["name"];',
        ]

    query = "[out:json][timeout:8];(" + "".join(clauses) + ");out center tags 120;"
    body = urllib.parse.urlencode({"data": query}).encode("utf-8")
    primary_url = globals().get("OVERPASS_URL", "https://overpass-api.de/api/interpreter")
    mirrors = [primary_url]
    backup_url = "https://overpass.kumi.systems/api/interpreter"
    if backup_url not in mirrors:
        mirrors.append(backup_url)

    payload = None
    last_err = None
    for mirror_url in mirrors:
        req = urllib.request.Request(
            mirror_url,
            data=body,
            headers={
                "Content-Type": "application/x-www-form-urlencoded",
                "User-Agent": "GeoDrainAI/1.0 (Tamil Nadu urban flood assistance)",
            },
            method="POST",
        )
        try:
            with urllib.request.urlopen(req, timeout=12) as resp:
                payload = json.loads(resp.read().decode("utf-8"))
            break
        except (OSError, ValueError, KeyError, TypeError) as exc:
            last_err = exc
            continue

    if payload is None:
        raise last_err or OSError("Overpass unavailable")
    try:
        items = []
        seen = set()
        for element in payload.get("elements", []):
            item = _extract_osm_center(element, lat, lng)
            if not item or item["osm_ref"] in seen:
                continue
            seen.add(item["osm_ref"])
            items.append(item)
        _cache_set(_CENTERS_CACHE, cache_key, items, max_size=100)
        return [dict(item) for item in items], True
    except (OSError, ValueError, KeyError, TypeError):
        return [], False


def _merge_centers(osm_items, db_centers, lat, lng, radius_m, category):
    overrides = {}
    custom_items = []
    for row in db_centers or []:
        if row.get("osm_ref"):
            overrides[row["osm_ref"]] = row
        else:
            row_cat = row.get("category")
            if category != "all" and row_cat != category:
                continue
            dist_m = round(haversine_km((lat, lng), (float(row["lat"]), float(row["lng"]))) * 1000)
            if dist_m > max(radius_m * 1.5, 6000):
                continue
            phone_display, phone_tel = _clean_phone(row.get("phone", ""))
            custom_items.append(
                {
                    "id": row["id"],
                    "osm_ref": None,
                    "db_id": row["id"],
                    "name": row["name"],
                    "category": row_cat,
                    "sublabel": "Verified Center" if row.get("verified") else "Community Added",
                    "is_amma_unavagam": "amma unavagam" in row["name"].casefold() or "\u0b85\u0bae\u0bcd\u0bae\u0bbe \u0b89\u0ba3\u0bb5\u0b95\u0bae\u0bcd" in row["name"].casefold(),
                    "lat": float(row["lat"]),
                    "lng": float(row["lng"]),
                    "address": row.get("address", ""),
                    "phone": phone_display,
                    "phone_tel": phone_tel,
                    "opening_hours": row.get("opening_hours", ""),
                    "status": row.get("status", "UNKNOWN"),
                    "notes": row.get("notes", ""),
                    "verified": bool(row.get("verified", False)),
                    "source": row.get("source", "community"),
                    "distance_m": dist_m,
                    "updated_at": row.get("updated_at"),
                }
            )

    merged = []
    for item in osm_items:
        if category != "all" and item["category"] != category:
            continue
        item_copy = dict(item)
        item_copy["distance_m"] = round(haversine_km((lat, lng), (item_copy["lat"], item_copy["lng"])) * 1000)
        ov = overrides.get(item_copy["osm_ref"])
        if ov:
            item_copy["db_id"] = ov.get("id")
            item_copy["status"] = ov.get("status") or item_copy["status"]
            item_copy["notes"] = ov.get("notes") or ""
            item_copy["verified"] = bool(ov.get("verified", False))
            item_copy["updated_at"] = ov.get("updated_at")
            if ov.get("phone"):
                p_disp, p_tel = _clean_phone(ov["phone"])
                if p_tel:
                    item_copy["phone"] = p_disp
                    item_copy["phone_tel"] = p_tel
            if ov.get("opening_hours"):
                item_copy["opening_hours"] = ov["opening_hours"]
        merged.append(item_copy)

    status_rank = {"OPEN": 0, "LIMITED": 1, "UNKNOWN": 2, "CLOSED": 3}
    combined = custom_items + merged
    combined.sort(key=lambda c: (status_rank.get(c["status"], 2), 0 if c["verified"] else 1, c["distance_m"]))

    if category == "all":
        caps = {"shelter": 12, "food": 15, "medical": 12, "water": 10}
        counts = {k: 0 for k in caps}
        balanced = []
        for item in combined:
            cat = item["category"]
            if counts.get(cat, 0) < caps.get(cat, 10):
                balanced.append(item)
                counts[cat] = counts.get(cat, 0) + 1
        balanced.sort(key=lambda c: (status_rank.get(c["status"], 2), c["distance_m"]))
        return balanced[:45]
    return combined[:30]


def find_safe_centers(lat, lng, radius_m=3000, category="all", db_centers=None):
    safe_radius = int(clamp(radius_m, 500, 6000))
    cat = category if category in ("all", "shelter", "food", "medical", "water") else "all"
    osm_items, overpass_ok = _fetch_overpass_centers(lat, lng, safe_radius, cat)
    centers = _merge_centers(osm_items, db_centers, lat, lng, safe_radius, cat)
    summary = {
        "total": len(centers),
        "shelter": sum(1 for c in centers if c["category"] == "shelter"),
        "food": sum(1 for c in centers if c["category"] == "food"),
        "medical": sum(1 for c in centers if c["category"] == "medical"),
        "water": sum(1 for c in centers if c["category"] == "water"),
    }
    return {
        "centers": centers,
        "summary": summary,
        "overpass_available": overpass_ok,
        "radius_m": safe_radius,
        "category": cat,
    }
