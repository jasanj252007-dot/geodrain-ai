import heapq
import json
import math
import urllib.parse
import urllib.request

from app.data.avadi_zones import AVADI_ZONES
from app.data.tamil_nadu_locations import TAMIL_NADU_PRESETS

AVADI_CENTER = (13.1770, 80.0975)
OPEN_METEO_FORECAST = "https://api.open-meteo.com/v1/forecast"
OPEN_METEO_GEOCODING = "https://geocoding-api.open-meteo.com/v1/search"
OPEN_METEO_ELEVATION = "https://api.open-meteo.com/v1/elevation"
OVERPASS_URL = "https://overpass-api.de/api/interpreter"
OSRM_URL = "https://router.project-osrm.org/route/v1/driving"


def clamp(value, lower, upper):
    return max(lower, min(value, upper))


def fetch_json(url, timeout=5, data=None, headers=None):
    request = urllib.request.Request(
        url,
        data=data,
        headers={"User-Agent": "GeoDrain-AI/1.0", **(headers or {})},
    )
    with urllib.request.urlopen(request, timeout=timeout) as response:
        return json.loads(response.read().decode("utf-8"))


def get_live_weather(lat, lng):
    query = urllib.parse.urlencode(
        {
            "latitude": f"{lat:.4f}",
            "longitude": f"{lng:.4f}",
            "current": "temperature_2m,precipitation,rain,relative_humidity_2m",
        }
    )
    try:
        payload = fetch_json(f"{OPEN_METEO_FORECAST}?{query}", timeout=5)
        current = payload.get("current", {})
        precipitation = current.get("precipitation")
        rain = current.get("rain")
        return {
            "status": "ok",
            "weather_status": "LIVE",
            "temperature_c": current.get("temperature_2m"),
            "rain_mm": rain if rain is not None else precipitation,
            "precipitation_mm": precipitation,
            "humidity_percent": current.get("relative_humidity_2m"),
            "source": "Open-Meteo",
            "lat": lat,
            "lng": lng,
        }
    except (OSError, ValueError, KeyError, TypeError):
        return {
            "status": "fallback",
            "weather_status": "OFFLINE",
            "temperature_c": None,
            "rain_mm": None,
            "precipitation_mm": None,
            "humidity_percent": None,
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
    remote = []
    if normalized:
        params = urllib.parse.urlencode(
            {"name": query.strip(), "count": 8, "language": "en", "format": "json"}
        )
        try:
            payload = fetch_json(f"{OPEN_METEO_GEOCODING}?{params}", timeout=5)
            for result in payload.get("results", []):
                if result.get("country_code", "").upper() != "IN":
                    continue
                remote.append(
                    {
                        "name": result.get("name", "Unknown place"),
                        "district": result.get("admin2") or result.get("admin1") or "Tamil Nadu",
                        "lat": result.get("latitude"),
                        "lng": result.get("longitude"),
                        "source": "geocoding",
                        "admin1": result.get("admin1", ""),
                    }
                )
        except (OSError, ValueError, KeyError, TypeError):
            remote = []

    remote.sort(key=lambda result: (result["admin1"] != "Tamil Nadu", result["name"].casefold()))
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


def get_elevations(points):
    if not points:
        return []
    query = urllib.parse.urlencode(
        {
            "latitude": ",".join(f"{point[0]:.5f}" for point in points),
            "longitude": ",".join(f"{point[1]:.5f}" for point in points),
        }
    )
    try:
        payload = fetch_json(f"{OPEN_METEO_ELEVATION}?{query}", timeout=5)
        elevations = payload.get("elevation", [])
        if isinstance(elevations, (int, float)):
            elevations = [elevations]
        if len(elevations) == len(points):
            return [float(value) if value is not None else None for value in elevations]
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
    return roads


def _fallback_roads(lat, lng, location_name):
    offsets = [
        (0.000, 0.000), (0.008, 0.000), (-0.008, 0.000), (0.000, 0.009),
        (0.000, -0.009), (0.006, 0.007), (-0.006, -0.007),
        (0.006, -0.007), (-0.006, 0.007), (0.012, 0.003),
    ]
    directions = [
        "Central Junction", "North Link Road", "South Market Road", "East Service Road",
        "West Lake Road", "Northeast Sector", "Southwest Sector", "Southeast Link Road",
        "Northwest Main Road", "Outer Ring Sector",
    ]
    return [
        {
            "name": f"{location_name} {name}",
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
    available = [value for value in elevations if value is not None]
    fallback_base = sum(available) / len(available) if available else 28.0
    zones = []
    for index, (road, elevation) in enumerate(zip(roads, elevations)):
        zones.append(
            {
                "name": road["name"],
                "lat": road["lat"],
                "lng": road["lng"],
                "elevation_m": round(elevation if elevation is not None else fallback_base + (index % 5 - 2) * 1.5, 1),
                "slope_percent": round(0.6 + (index % 5) * 0.35, 1),
                "drain_capacity_mm": round(24 + (index % 6) * 5, 1),
                "green_cover_ratio": round(0.18 + (index % 7) * 0.055, 2),
                "elevation_source": "Open-Meteo" if elevation is not None else "estimated fallback",
            }
        )
    return zones, "generated sectors" if used_fallback else "OpenStreetMap roads"


def score_zones(rainfall_mm, zones):
    predicted = []
    for zone in zones:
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
    safe_ground = max(predicted, key=lambda zone: zone["elevation_m"], default=None)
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
    dip = max(0, maximum - minimum)
    score = clamp(rainfall_mm * 0.28 + max(0, 24 - minimum) * 2.3 + dip * 1.4, 0, 100)
    depth_cm = max(0, (rainfall_mm - 24) * 0.1 * (1 + max(0, 24 - minimum) * 0.035 + dip * 0.012))
    return round(score), round(depth_cm, 1), round(minimum, 1)


def _make_route(route, rainfall_mm, source):
    coordinates = route["geometry"]["coordinates"]
    score, depth, min_elevation = _route_risk(coordinates, rainfall_mm)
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


def find_safe_routes(start_lat, start_lng, end_lat, end_lng, rainfall_mm):
    start = [start_lng, start_lat]
    end = [end_lng, end_lat]
    fallback = False
    try:
        url = f"{OSRM_URL}/{start_lng},{start_lat};{end_lng},{end_lat}?overview=full&geometries=geojson&alternatives=true"
        payload = fetch_json(url, timeout=6)
        routes = payload.get("routes", [])
        if not routes:
            raise ValueError("No route returned")
        normal_source = "OSRM"
        normal_route_data = min(routes, key=lambda route: route.get("duration", float("inf")))
        normal = _make_route(normal_route_data, rainfall_mm, normal_source)
        candidates = [(_make_route(route, rainfall_mm, "OSRM"), route) for route in routes]
        candidate_heap = []
        for index, (scored, raw) in enumerate(candidates):
            detour_ratio = scored["distance_km"] / max(normal["distance_km"], 0.1)
            cost = scored["risk_score"] / 100 + max(0, detour_ratio - 1) * 0.7
            heapq.heappush(candidate_heap, (cost, scored["distance_km"], index, scored, raw))
        _, _, _, safe, safe_raw = heapq.heappop(candidate_heap)
        if len(routes) == 1 or safe["coordinates"] == normal["coordinates"]:
            detours = []
            for coordinates in _detour_coordinates(safe_raw["geometry"]["coordinates"]):
                raw_detour = {
                    "geometry": {"coordinates": coordinates},
                    "distance": safe_raw["distance"] * 1.15,
                    "duration": safe_raw["duration"] * 1.2,
                }
                detours.append(_make_route(raw_detour, rainfall_mm, "elevation-aware detour estimate"))
            safe = min(detours, key=lambda route: (route["risk_score"], route["max_water_depth_cm"]))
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

    avoided = max(0, round(normal["risk_score"] - safe["risk_score"]))
    safe["avoided_risk_summary"] = (
        f"Estimated risk reduced by {avoided} points; detour trades distance for higher-ground exposure."
        if avoided
        else "No lower-risk route was found; this route is shown as the available alternative."
    )
    return {
        "normal_route": normal,
        "safe_route": safe,
        "source": "geometric/elevation fallback" if fallback else "OSRM + Open-Meteo Elevation",
        "rainfall_mm": rainfall_mm,
    }
