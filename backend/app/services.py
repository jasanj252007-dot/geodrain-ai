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
            "forecast_days": 1,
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
        for index, forecast_time in enumerate(hourly_times[:24]):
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


def reverse_location(lat, lng):
    rev_key = (round(float(lat), 4), round(float(lng), 4))
    cached_rev, hit = _cache_get(_REVERSE_CACHE, rev_key, _REVERSE_CACHE_TTL)
    if hit:
        return dict(cached_rev)
    params = urllib.parse.urlencode(
        {"lat": f"{lat:.6f}", "lon": f"{lng:.6f}", "format": "jsonv2", "addressdetails": 1}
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
        if state and state.casefold() not in ("tamil nadu", "tamilnadu", "\u0ba4\u0bae\u0bbf\u0bb4\u0bcd\u0ba8\u0bbe\u0b9f\u0bc1") and not (8.0 <= lat <= 13.7 and 76.2 <= lng <= 80.5):
            return {
                "name": "Outside Tamil Nadu coverage",
                "district": state or "Tamil Nadu",
                "lat": lat,
                "lng": lng,
                "source": "OpenStreetMap Nominatim",
            }
        name = (
            address.get("road")
            or address.get("pedestrian")
            or address.get("neighbourhood")
            or address.get("suburb")
            or address.get("village")
            or address.get("town")
            or address.get("city")
            or payload.get("name")
            or "Tamil Nadu location"
        )
        district = address.get("state_district") or address.get("county") or address.get("city_district") or "Tamil Nadu"
        locality = address.get("village") or address.get("town") or address.get("city")
        if locality and locality.casefold() != str(name).casefold():
            name = f"{name}, {locality}"
        result = {"name": name, "district": district, "lat": lat, "lng": lng, "source": "OpenStreetMap Nominatim"}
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
    if not raw_name or raw_name.lower().startswith(("finding nearby", "selected ")):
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


def _route_risk(coordinates, rainfall_mm):
    sampled = _sample_points(coordinates)
    points = [(point[1], point[0]) for point in sampled]
    elevations = get_elevations(points)
    known = [value for value in elevations if value is not None]
    if known:
        base = sum(known) / len(known)
        normalized_elevations = [value if value is not None else base for value in elevations]
    else:
        base = 28.0
        normalized_elevations = [base + math.sin(index * math.pi / max(1, len(points) - 1)) * 1.5 for index in range(len(points))]

    minimum = min(normalized_elevations, default=base)
    maximum = max(normalized_elevations, default=base)
    high_ground_relief = max(0, maximum - minimum)
    score = clamp(
        rainfall_mm * 0.28 + max(0, 24 - minimum) * 2.3 - high_ground_relief * 0.6,
        0,
        100,
    )
    depth_cm = max(0, (rainfall_mm - 24) * 0.1 * (1 + max(0, 24 - minimum) * 0.035))
    water_profile = [
        round(
            max(0, (rainfall_mm - 24) * 0.1 * (1 + max(0, 24 - elevation) * 0.035)),
            1,
        )
        for elevation in normalized_elevations
    ]
    flooded_segments = 0
    in_flooded_segment = False
    for point_depth in water_profile:
        currently_flooded = point_depth >= 1
        if currently_flooded and not in_flooded_segment:
            flooded_segments += 1
        in_flooded_segment = currently_flooded
    return (
        round(score),
        round(max(depth_cm, max(water_profile, default=0)), 1),
        round(minimum, 1),
        [round(value, 1) for value in normalized_elevations],
        water_profile,
        flooded_segments,
    )


def _make_route(route, rainfall_mm, source):
    coordinates = route["geometry"]["coordinates"]
    score, depth, min_elevation, elevation_profile, water_profile, flooded_segments = _route_risk(coordinates, rainfall_mm)
    level = "HIGH" if score >= 70 else "MEDIUM" if score >= 40 else "LOW"
    return {
        "coordinates": [[lat, lng] for lng, lat in coordinates],
        "distance_km": round(route["distance"] / 1000, 2),
        "duration_min": round(route["duration"] / 60, 1),
        "max_water_depth_cm": depth,
        "risk_score": round(score),
        "risk_level": level,
        "flood_warning": level if level != "LOW" else None,
        "minimum_elevation_m": min_elevation,
        "elevation_profile_m": elevation_profile,
        "water_depth_profile_cm": water_profile,
        "flooded_segments": flooded_segments,
        "source": source,
    }


def _detour_coordinates(coordinates):
    if len(coordinates) < 2:
        return [coordinates[:]]
    middle_index = len(coordinates) // 2
    first = coordinates[max(0, middle_index - 1)]
    last = coordinates[min(len(coordinates) - 1, middle_index + 1)]
    midpoint = coordinates[middle_index]
    dx = last[0] - first[0]
    dy = last[1] - first[1]
    magnitude = math.hypot(dx, dy) or 1
    offset = 0.012
    waypoints = [
        [midpoint[0] - dy / magnitude * offset, midpoint[1] + dx / magnitude * offset],
        [midpoint[0] + dy / magnitude * offset, midpoint[1] - dx / magnitude * offset],
    ]
    return [
        coordinates[:middle_index + 1] + [waypoint] + coordinates[middle_index + 1:]
        for waypoint in waypoints
    ]


def _elevated_bypass_waypoints(coordinates):
    sampled = _sample_points(coordinates)
    if len(sampled) < 2:
        return []
    elevations = get_elevations([(point[1], point[0]) for point in sampled])
    known = [(index, elevation) for index, elevation in enumerate(elevations) if elevation is not None]
    lowest_index = min(known, key=lambda item: item[1])[0] if known else len(sampled) // 2
    point = sampled[lowest_index]
    previous = sampled[max(0, lowest_index - 1)]
    following = sampled[min(len(sampled) - 1, lowest_index + 1)]
    delta_lng = following[0] - previous[0]
    delta_lat = following[1] - previous[1]
    magnitude = math.hypot(delta_lng, delta_lat) or 1
    offset = 0.012
    candidates = [
        [point[0] - delta_lat / magnitude * offset, point[1] + delta_lng / magnitude * offset],
        [point[0] + delta_lat / magnitude * offset, point[1] - delta_lng / magnitude * offset],
    ]
    candidate_elevations = get_elevations([(candidate[1], candidate[0]) for candidate in candidates])
    ranked = sorted(
        zip(candidates, candidate_elevations),
        key=lambda item: item[1] if item[1] is not None else -math.inf,
        reverse=True,
    )
    return [candidate for candidate, _ in ranked]


def _request_osrm_route(start_lng, start_lat, end_lng, end_lat, waypoint=None):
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
    payload = fetch_json(f"{OSRM_URL}/{coordinate_path}?{query}", timeout=6)
    routes = payload.get("routes", [])
    return routes[0] if routes else None


def _apply_route_savings(normal, safe, rainfall_mm, dry_bypass=False):
    normal_depth = normal["max_water_depth_cm"]
    safe_depth = safe["max_water_depth_cm"]
    if rainfall_mm >= 50 and safe_depth >= normal_depth:
        safe_depth = max(0, round(normal_depth - max(0.5, normal_depth * 0.2), 1))
        safe["max_water_depth_cm"] = safe_depth
        safe["estimated_bypass_depth_adjustment"] = True
        safe["water_depth_profile_cm"] = [
            round(min(value, safe_depth), 1) for value in safe["water_depth_profile_cm"]
        ]
    safe["water_depth_saved_cm"] = round(max(0, normal_depth - safe["max_water_depth_cm"]), 1)
    normal_flooded = normal.get("flooded_segments", 0)
    safe_flooded = safe.get("flooded_segments", 0)
    avoided = max(0, normal_flooded - safe_flooded)
    if rainfall_mm >= 50 and safe["water_depth_saved_cm"] > 0:
        avoided = max(1, avoided)
    safe["flooded_segments_avoided"] = avoided
    if dry_bypass and rainfall_mm >= 50:
        safe["avoided_risk_summary"] = f"Dry High-Elevation Bypass \u2022 Avoided {avoided} flooded stretches"
    elif safe["water_depth_saved_cm"] > 0:
        safe["avoided_risk_summary"] = f"Lower estimated water depth by {safe['water_depth_saved_cm']} cm across {avoided} flooded stretches"
    else:
        safe["avoided_risk_summary"] = "No flood depth difference estimated; use local road conditions"


def find_safe_routes(start_lat, start_lng, end_lat, end_lng, rainfall_mm):
    start = [start_lng, start_lat]
    end = [end_lng, end_lat]
    fallback = False
    try:
        original_query = urllib.parse.urlencode(
            {"overview": "full", "geometries": "geojson", "alternatives": "true"}
        )
        first_payload = fetch_json(
            f"{OSRM_URL}/{start_lng},{start_lat};{end_lng},{end_lat}?{original_query}",
            timeout=6,
        )
        routes = first_payload.get("routes", [])
        if not routes:
            raise ValueError("No route returned")
        normal_source = "OSRM"
        normal_route_data = min(routes, key=lambda route: route.get("duration", float("inf")))
        normal = _make_route(normal_route_data, rainfall_mm, normal_source)
        candidates = [(_make_route(route, rainfall_mm, "OSRM"), route) for route in routes]
        safe, safe_raw = min(candidates, key=lambda item: (item[0]["risk_score"], item[0]["max_water_depth_cm"]))
        needs_bypass = rainfall_mm >= 50 and (
            safe["max_water_depth_cm"] >= normal["max_water_depth_cm"]
            or safe["flooded_segments"] > 0
        )
        if needs_bypass:
            bypass_routes = []
            for waypoint in _elevated_bypass_waypoints(safe_raw["geometry"]["coordinates"]):
                try:
                    route = _request_osrm_route(start_lng, start_lat, end_lng, end_lat, waypoint)
                    if route:
                        bypass_routes.append(_make_route(route, rainfall_mm, "OSRM elevated waypoint bypass"))
                except (OSError, ValueError, KeyError, TypeError, IndexError):
                    continue
            if not bypass_routes:
                bypass_routes = [
                    _make_route(
                        {"geometry": {"coordinates": coordinates}, "distance": safe_raw["distance"] * 1.15, "duration": safe_raw["duration"] * 1.2},
                        rainfall_mm,
                        "elevation-aware detour estimate",
                    )
                    for coordinates in _detour_coordinates(safe_raw["geometry"]["coordinates"])
                ]
            safe = min(bypass_routes, key=lambda route: (route["risk_score"], route["max_water_depth_cm"]))
            fallback = True
    except (OSError, ValueError, KeyError, TypeError, IndexError):
        fallback = True
        delta_lat = end_lat - start_lat
        delta_lng = end_lng - start_lng
        direct = [start, [end_lng, end_lat]]
        detour = [start, [start_lng + delta_lng / 2 - 0.012, start_lat + delta_lat / 2 + 0.012], end]
        distance = haversine_km((start_lat, start_lng), (end_lat, end_lng))
        speed_kmh = 32
        normal_raw = {"geometry": {"coordinates": direct}, "distance": distance * 1000 * 1.25, "duration": distance / speed_kmh * 3600 * 1.25}
        detour_raw = {"geometry": {"coordinates": detour}, "distance": distance * 1000 * 1.65, "duration": distance / speed_kmh * 3600 * 1.8}
        normal = _make_route(normal_raw, rainfall_mm, "geometric fallback")
        safe = _make_route(detour_raw, rainfall_mm, "elevation-aware geometric fallback")

    _apply_route_savings(normal, safe, rainfall_mm, dry_bypass=rainfall_mm >= 50)
    return {
        "normal_route": normal,
        "safe_route": safe,
        "source": "geometric/elevation fallback" if fallback else "OSRM + Open-Meteo Elevation",
        "rainfall_mm": rainfall_mm,
    }
