import { useEffect, useState } from "react";
import L from "leaflet";
import {
  Circle,
  MapContainer,
  Marker,
  Polyline,
  Popup,
  TileLayer,
  useMap,
  useMapEvents,
} from "react-leaflet";
import {
  Activity,
  ArrowUpRight,
  Building2,
  Check,
  CircleCheck,
  CircleHelp,
  ClipboardList,
  CloudRain,
  CloudSun,
  Compass,
  Crosshair,
  Droplets,
  Download,
  FileImage,
  ImagePlus,
  LoaderCircle,
  Layers3,
  MapPin,
  MapPinned,
  Navigation,
  Presentation,
  Route,
  RotateCcw,
  Search,
  Send,
  ShieldCheck,
  Thermometer,
  Waves,
  WifiOff,
} from "lucide-react";
import markerIconUrl from "leaflet/dist/images/marker-icon.png";
import markerIconRetinaUrl from "leaflet/dist/images/marker-icon-2x.png";
import markerShadowUrl from "leaflet/dist/images/marker-shadow.png";

const API_URL = (
  import.meta.env.VITE_API_URL || "http://127.0.0.1:8000"
).replace(/\/$/, "");
const DEFAULT_LOCATION = {
  name: "Avadi / Vel Tech",
  district: "Tiruvallur",
  lat: 13.177,
  lng: 80.0975,
};
const QUICK_LOCATIONS = [
  DEFAULT_LOCATION,
  { name: "Chennai T. Nagar", district: "Chennai", lat: 13.0418, lng: 80.2341 },
  { name: "Madurai", district: "Madurai", lat: 9.9252, lng: 78.1198 },
  { name: "Coimbatore", district: "Coimbatore", lat: 11.0168, lng: 76.9558 },
  { name: "Trichy", district: "Tiruchirappalli", lat: 10.7905, lng: 78.7047 },
  { name: "Salem", district: "Salem", lat: 11.6643, lng: 78.146 },
];
const CAMPUS_CENTER = [13.177, 80.0975];
const riskColors = { HIGH: "#d84b45", MEDIUM: "#d99a22", LOW: "#27845b" };
const tools = [
  { id: "flood", number: "01", label: "Flood Risk Simulator", description: "Rainfall and local flood exposure", icon: CloudRain },
  { id: "route", number: "02", label: "Safe Route Finder", description: "Compare road and flood risk", icon: Route },
  { id: "report", number: "03", label: "Report Blocked Drain", description: "Flag an issue for the community", icon: Waves },
  { id: "planner", number: "04", label: "City Planner Mode", description: "Review resilience priorities", icon: Building2 },
];
const rainfallPresets = [
  { label: "Light (20mm)", value: 20 },
  { label: "Heavy (80mm)", value: 80 },
  { label: "Cyclone (160mm)", value: 160 },
];
const ISSUE_TYPES = [
  "Plastic/Garbage Clog",
  "Overflowing Storm Drain",
  "Stagnant Road Water",
  "Damaged Grating",
];
const WORK_CREWS = [
  "Avadi Rapid Drain Crew #1",
  "Desilting Unit #3",
  "Pump Truck Squad B",
];

L.Icon.Default.mergeOptions({
  iconRetinaUrl: markerIconRetinaUrl,
  iconUrl: markerIconUrl,
  shadowUrl: markerShadowUrl,
});

const safeGroundIcon = L.divIcon({
  className: "safe-ground-marker",
  html: '<span aria-hidden="true">✓</span>',
  iconSize: [32, 38],
  iconAnchor: [16, 36],
});
const startIcon = L.divIcon({
  className: "route-endpoint route-start",
  html: "A",
  iconSize: [28, 28],
  iconAnchor: [14, 14],
});
const endIcon = L.divIcon({
  className: "route-endpoint route-end",
  html: "B",
  iconSize: [28, 28],
  iconAnchor: [14, 14],
});
const activeReportIcon = L.divIcon({
  className: "drain-report-marker drain-report-active",
  html: '<span><i></i></span>',
  iconSize: [32, 38],
  iconAnchor: [16, 19],
});
const clearedReportIcon = L.divIcon({
  className: "drain-report-marker drain-report-cleared",
  html: '<span aria-hidden="true">✓</span>',
  iconSize: [30, 30],
  iconAnchor: [15, 15],
});

async function createPhotoThumbnail(file) {
  const image = await createImageBitmap(file);
  const scale = Math.min(1, 720 / image.width, 480 / image.height);
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  const context = canvas.getContext("2d");
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  return canvas.toDataURL("image/jpeg", 0.82);
}

function createSampleDrainPhoto() {
  const canvas = document.createElement("canvas");
  canvas.width = 720;
  canvas.height = 480;
  const context = canvas.getContext("2d");
  const road = context.createLinearGradient(0, 80, 0, 480);
  road.addColorStop(0, "#93958f");
  road.addColorStop(1, "#555b59");
  context.fillStyle = road;
  context.fillRect(0, 0, 720, 480);
  context.fillStyle = "#d2d0c7";
  context.fillRect(0, 0, 720, 115);
  context.fillStyle = "#c2bfb5";
  context.fillRect(0, 104, 720, 18);
  context.fillStyle = "#353b3b";
  context.fillRect(118, 205, 485, 174);
  context.fillStyle = "#252b2b";
  context.fillRect(129, 216, 463, 152);
  context.strokeStyle = "#81837e";
  context.lineWidth = 9;
  for (let x = 145; x < 585; x += 38) {
    context.beginPath();
    context.moveTo(x, 220);
    context.lineTo(x, 365);
    context.stroke();
  }
  context.strokeStyle = "#727873";
  context.lineWidth = 7;
  for (let y = 238; y < 360; y += 34) {
    context.beginPath();
    context.moveTo(132, y);
    context.lineTo(590, y);
    context.stroke();
  }
  context.fillStyle = "rgba(73, 143, 151, .72)";
  context.beginPath();
  context.ellipse(345, 297, 242, 89, -0.035, 0, Math.PI * 2);
  context.fill();
  context.fillStyle = "rgba(212, 224, 214, .42)";
  context.beginPath();
  context.ellipse(254, 273, 119, 18, -0.06, 0, Math.PI * 2);
  context.fill();
  context.fillStyle = "#4a7c58";
  [[164, 232], [214, 333], [389, 239], [524, 326], [472, 278]].forEach(([x, y], index) => {
    context.beginPath();
    context.ellipse(x, y, 22 + index % 3 * 5, 9 + index % 2 * 4, index * 0.3, 0, Math.PI * 2);
    context.fill();
  });
  context.fillStyle = "#e4d8bc";
  context.beginPath();
  context.moveTo(259, 245);
  context.lineTo(292, 251);
  context.lineTo(282, 270);
  context.lineTo(248, 264);
  context.closePath();
  context.fill();
  context.fillStyle = "#d7e5df";
  context.beginPath();
  context.moveTo(445, 308);
  context.lineTo(474, 301);
  context.lineTo(486, 320);
  context.lineTo(454, 331);
  context.closePath();
  context.fill();
  context.fillStyle = "#374c44";
  context.font = "600 18px sans-serif";
  context.fillText("DRAIN BLOCKAGE · AVADI", 22, 38);
  return canvas.toDataURL("image/jpeg", 0.88);
}

function DrainReportMarkers({ reports }) {
  return reports.map((report) => {
    const cleared = report.status === "CLEARED";
    const photo = report.photo_data?.startsWith("data:image/") ? report.photo_data : null;
    return (
      <Marker
        key={report.id}
        position={[report.lat, report.lng]}
        icon={cleared ? clearedReportIcon : activeReportIcon}
      >
        <Popup>
          <div className="drain-report-popup">
            <div className="report-popup-photo">
              {photo ? <img src={photo} alt={`Drain report ${report.ticket_code}`} /> : <span><FileImage size={20} />Sample report photo</span>}
            </div>
            <div className="report-popup-heading"><strong>{report.ticket_code}</strong><span className={`report-status-tag report-status-${report.status.toLowerCase()}`}>{report.status.replaceAll("_", " ")}</span></div>
            <strong className="report-popup-location">{report.location_name}</strong>
            <span className="report-popup-issue">{report.ai_detected_label}</span>
            <span className="report-popup-confidence">AI verified · {Number(report.ai_confidence).toFixed(1)}% confidence</span>
            {report.assigned_crew && <span className="report-popup-crew">Crew: {report.assigned_crew}</span>}
          </div>
        </Popup>
      </Marker>
    );
  });
}

function formatWeatherValue(value, unit, decimals = 0) {
  return Number.isFinite(value) ? `${Number(value).toFixed(decimals)}${unit}` : "—";
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character]);
}

function LocationSearch({ id, value, onSelect, placeholder, label }) {
  const [query, setQuery] = useState(value?.name || "");
  const [results, setResults] = useState([]);
  const [open, setOpen] = useState(false);
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    setQuery(value?.name || "");
  }, [value]);

  useEffect(() => {
    const searchTerm = query.trim();
    if (!open || searchTerm.length < 2) {
      setResults([]);
      setSearching(false);
      return undefined;
    }

    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => {
      setSearching(true);
      fetch(`${API_URL}/api/locations/search?q=${encodeURIComponent(searchTerm)}`, {
        signal: controller.signal,
      })
        .then((response) => {
          if (!response.ok) throw new Error("Location search failed");
          return response.json();
        })
        .then((data) => setResults(data.results || []))
        .catch((error) => {
          if (error.name !== "AbortError") setResults([]);
        })
        .finally(() => {
          if (!controller.signal.aborted) setSearching(false);
        });
    }, 220);

    return () => {
      window.clearTimeout(timeoutId);
      controller.abort();
    };
  }, [open, query]);

  function chooseLocation(location) {
    onSelect({ ...location, lat: Number(location.lat), lng: Number(location.lng) });
    setQuery(location.name);
    setResults([]);
    setOpen(false);
  }

  return (
    <div className={`location-search ${open ? "search-open" : ""}`}>
      {label && <label className="visually-hidden" htmlFor={id}>{label}</label>}
      <Search size={16} aria-hidden="true" />
      <input
        id={id}
        value={query}
        placeholder={placeholder}
        autoComplete="off"
        onFocus={() => setOpen(true)}
        onChange={(event) => {
          setQuery(event.target.value);
          setOpen(true);
        }}
        onBlur={() => window.setTimeout(() => setOpen(false), 160)}
      />
      {searching && <LoaderCircle size={14} className="loading-icon" />}
      {open && results.length > 0 && (
        <div className="location-suggestions" role="listbox">
          {results.map((result, index) => (
            <button
              key={`${result.lat}-${result.lng}-${index}`}
              type="button"
              role="option"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => chooseLocation(result)}
            >
              <MapPin size={14} />
              <span><strong>{result.name}</strong><small>{result.district || "Tamil Nadu"}</small></span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function MapBehavior({ location, scanEnabled, pickMode, onScan, onPick, routeCoordinates }) {
  const map = useMap();

  useEffect(() => {
    map.flyTo([location.lat, location.lng], 13, { duration: 0.6 });
  }, [map, location.lat, location.lng]);

  useEffect(() => {
    if (routeCoordinates.length > 1) {
      map.fitBounds(routeCoordinates, { padding: [68, 68], maxZoom: 14, animate: true });
    }
  }, [map, routeCoordinates]);

  useMapEvents({
    click(event) {
      const point = { lat: event.latlng.lat, lng: event.latlng.lng };
      if (pickMode) {
        onPick(point);
      } else if (scanEnabled) {
        onScan({
          name: `Map scan ${point.lat.toFixed(3)}, ${point.lng.toFixed(3)}`,
          district: "Map selection",
          ...point,
        });
      }
    },
  });

  return null;
}

function RiskZones({ zones }) {
  if (!zones.length) return null;
  return (
    <>
      {zones.length > 1 && (
        <Polyline
          positions={zones.map((zone) => [zone.lat, zone.lng])}
          pathOptions={{ color: "#496b59", weight: 2, opacity: 0.45, dashArray: "5 7" }}
          interactive={false}
        />
      )}
      {zones.map((zone) => {
        const color = riskColors[zone.risk_level] || riskColors.LOW;
        return (
          <Circle
            key={`${zone.name}-${zone.lat}-${zone.lng}`}
            center={[zone.lat, zone.lng]}
            radius={130}
            pathOptions={{ color, fillColor: color, fillOpacity: 0.24, weight: 2 }}
          >
            <Popup>
              <div className="zone-popup">
                <div className="zone-popup-heading">
                  <span className="zone-risk-dot" style={{ backgroundColor: color }} />
                  <strong>{zone.name}</strong>
                </div>
                <div className={`zone-popup-score zone-score-${zone.risk_level.toLowerCase()}`}>
                  <span>{zone.risk_level} RISK</span><strong>{zone.flood_risk_score}%</strong>
                </div>
                <div className="zone-popup-grid">
                  <span>Elevation<strong>{zone.elevation_m} m</strong></span>
                  <span>Water depth<strong>{zone.estimated_water_depth_cm} cm</strong></span>
                  <span>Green cover<strong>{Math.round(zone.green_cover_ratio * 100)}%</strong></span>
                  <span>Heat island<strong>{zone.heat_island_score}/100</strong></span>
                </div>
              </div>
            </Popup>
          </Circle>
        );
      })}
    </>
  );
}

function RainfallControl({ rainfall, onChange }) {
  return (
    <>
      <div className="rainfall-heading">
        <div><h2>Rainfall simulator</h2><p>Adjust rainfall to update risk</p></div>
        <strong>{rainfall}<span> mm</span></strong>
      </div>
      <label className="visually-hidden" htmlFor="rainfall-slider">Simulated rainfall in millimeters</label>
      <input
        id="rainfall-slider"
        className="rainfall-slider"
        type="range"
        min="0"
        max="200"
        step="1"
        value={rainfall}
        onChange={(event) => onChange(Number(event.target.value))}
      />
      <div className="slider-scale"><span>0 mm</span><span>200 mm</span></div>
      <div className="rainfall-presets" aria-label="Rainfall presets">
        {rainfallPresets.map((preset) => (
          <button
            className={rainfall === preset.value ? "preset-active" : ""}
            key={preset.value}
            type="button"
            aria-pressed={rainfall === preset.value}
            onClick={() => onChange(preset.value)}
          >{preset.label}</button>
        ))}
      </div>
    </>
  );
}

function App() {
  const [backendStatus, setBackendStatus] = useState("checking");
  const [mapStyle, setMapStyle] = useState("street");
  const [recenterRequest, setRecenterRequest] = useState(0);
  const [rainfall, setRainfall] = useState(50);
  const [activeTool, setActiveTool] = useState("flood");
  const [selectedLocation, setSelectedLocation] = useState(DEFAULT_LOCATION);
  const [scanEnabled, setScanEnabled] = useState(false);
  const [pickMode, setPickMode] = useState(null);
  const [prediction, setPrediction] = useState(null);
  const [predictionStatus, setPredictionStatus] = useState("loading");
  const [weather, setWeather] = useState(null);
  const [weatherStatus, setWeatherStatus] = useState("loading");
  const [routeStart, setRouteStart] = useState(DEFAULT_LOCATION);
  const [routeEnd, setRouteEnd] = useState(QUICK_LOCATIONS[1]);
  const [routeData, setRouteData] = useState(null);
  const [routeStatus, setRouteStatus] = useState("idle");
  const [reportTab, setReportTab] = useState("citizen");
  const [reportLocation, setReportLocation] = useState(DEFAULT_LOCATION);
  const [reportIssue, setReportIssue] = useState(ISSUE_TYPES[0]);
  const [reportDescription, setReportDescription] = useState("");
  const [reportPhoto, setReportPhoto] = useState("");
  const [reportPhotoName, setReportPhotoName] = useState("");
  const [reportResult, setReportResult] = useState(null);
  const [reportError, setReportError] = useState("");
  const [reportActionError, setReportActionError] = useState("");
  const [reportSubmitting, setReportSubmitting] = useState(false);
  const [reports, setReports] = useState([]);
  const [reportCounts, setReportCounts] = useState({ open_count: 0, in_progress_count: 0, cleared_count: 0 });
  const [reportsLoading, setReportsLoading] = useState(true);
  const [reportRevision, setReportRevision] = useState(0);
  const [reportBusyId, setReportBusyId] = useState("");
  const [crewSelections, setCrewSelections] = useState({});
  const [plannerInputs, setPlannerInputs] = useState({
    drain_upgrade_pct: 0,
    permeable_pavement_pct: 0,
    green_canopy_boost_pct: 0,
  });
  const [plannerData, setPlannerData] = useState(null);
  const [plannerStatus, setPlannerStatus] = useState("idle");
  const [plannerError, setPlannerError] = useState("");
  const [demoStep, setDemoStep] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    fetch(`${API_URL}/api/health`, { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error("Health check failed");
        return response.json();
      })
      .then((data) => setBackendStatus(data.status === "ok" ? "connected" : "offline"))
      .catch((error) => {
        if (error.name !== "AbortError") setBackendStatus("offline");
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setWeatherStatus("loading");
    fetch(`${API_URL}/api/weather/live?lat=${selectedLocation.lat}&lng=${selectedLocation.lng}`, {
      signal: controller.signal,
    })
      .then((response) => {
        if (!response.ok) throw new Error("Weather request failed");
        return response.json();
      })
      .then((data) => {
        setWeather(data);
        setWeatherStatus(data.weather_status === "LIVE" ? "live" : "offline");
      })
      .catch((error) => {
        if (error.name !== "AbortError") {
          setWeather(null);
          setWeatherStatus("offline");
        }
      });
    return () => controller.abort();
  }, [selectedLocation.lat, selectedLocation.lng]);

  useEffect(() => {
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => {
      setPredictionStatus("loading");
      const query = new URLSearchParams({
        lat: String(selectedLocation.lat),
        lng: String(selectedLocation.lng),
        rainfall_mm: String(rainfall),
        location_name: selectedLocation.name,
      });
      fetch(`${API_URL}/api/flood/scan?${query}`, { signal: controller.signal })
        .then((response) => {
          if (!response.ok) throw new Error("Flood scan failed");
          return response.json();
        })
        .then((data) => {
          setPrediction(data);
          setPredictionStatus("ready");
        })
        .catch((error) => {
          if (error.name !== "AbortError") setPredictionStatus("offline");
        });
    }, 160);
    return () => {
      window.clearTimeout(timeoutId);
      controller.abort();
    };
  }, [selectedLocation.lat, selectedLocation.lng, selectedLocation.name, rainfall, reportRevision]);

  useEffect(() => {
    if (activeTool !== "route" || !routeStart || !routeEnd) return undefined;
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => {
      setRouteStatus("loading");
      const query = new URLSearchParams({
        start_lat: String(routeStart.lat),
        start_lng: String(routeStart.lng),
        end_lat: String(routeEnd.lat),
        end_lng: String(routeEnd.lng),
        rainfall_mm: String(rainfall),
      });
      fetch(`${API_URL}/api/route/safe?${query}`, { signal: controller.signal })
        .then((response) => {
          if (!response.ok) throw new Error("Route search failed");
          return response.json();
        })
        .then((data) => {
          setRouteData(data);
          setRouteStatus("ready");
        })
        .catch((error) => {
          if (error.name !== "AbortError") setRouteStatus("offline");
        });
    }, 240);
    return () => {
      window.clearTimeout(timeoutId);
      controller.abort();
    };
  }, [activeTool, routeStart, routeEnd, rainfall]);

  useEffect(() => {
    if (activeTool !== "planner") return undefined;
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => {
      setPlannerStatus("loading");
      setPlannerError("");
      fetch(`${API_URL}/api/planner/simulate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          lat: selectedLocation.lat,
          lng: selectedLocation.lng,
          location_name: selectedLocation.name,
          rainfall_mm: rainfall,
          ...plannerInputs,
        }),
      })
        .then((response) => {
          if (!response.ok) throw new Error("Planner simulation failed");
          return response.json();
        })
        .then((data) => {
          setPlannerData(data);
          setPlannerStatus("ready");
        })
        .catch((error) => {
          if (error.name !== "AbortError") {
            setPlannerStatus("offline");
            setPlannerError("Planner simulation is currently unavailable.");
          }
        });
    }, 140);
    return () => {
      window.clearTimeout(timeoutId);
      controller.abort();
    };
  }, [activeTool, selectedLocation.lat, selectedLocation.lng, selectedLocation.name, rainfall, plannerInputs]);

  useEffect(() => {
    refreshReports();
  }, []);

  function selectLocation(location) {
    setSelectedLocation(location);
    setReportLocation(location);
    setScanEnabled(false);
    setPickMode(null);
  }

  function fetchWeather() {
    setWeatherStatus("loading");
    fetch(`${API_URL}/api/weather/live?lat=${selectedLocation.lat}&lng=${selectedLocation.lng}`)
      .then((response) => {
        if (!response.ok) throw new Error("Weather request failed");
        return response.json();
      })
      .then((data) => {
        setWeather(data);
        setWeatherStatus(data.weather_status === "LIVE" ? "live" : "offline");
      })
      .catch(() => {
        setWeather(null);
        setWeatherStatus("offline");
      });
  }

  function handleMapScan(location) {
    selectLocation(location);
  }

  function handleMapPick(point) {
    const mapLocation = {
      name: `Map point ${point.lat.toFixed(4)}, ${point.lng.toFixed(4)}`,
      district: "Map selection",
      ...point,
    };
    if (pickMode === "start") setRouteStart(mapLocation);
    if (pickMode === "destination") setRouteEnd(mapLocation);
    if (pickMode === "report") setReportLocation(mapLocation);
    setPickMode(null);
  }

  async function refreshReports() {
    try {
      const response = await fetch(`${API_URL}/api/reports`);
      if (!response.ok) throw new Error("Could not load drain reports");
      const data = await response.json();
      setReports(data.reports || []);
      setReportCounts(data.summary || { open_count: 0, in_progress_count: 0, cleared_count: 0 });
    } catch {
      setReportActionError("Drain reports are currently unavailable.");
    } finally {
      setReportsLoading(false);
    }
  }

  async function handlePhotoFile(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    setReportError("");
    try {
      const thumbnail = await createPhotoThumbnail(file);
      setReportPhoto(thumbnail);
      setReportPhotoName(file.name);
      setReportResult(null);
    } catch {
      setReportError("This image could not be processed. Choose another photo.");
    }
  }

  function useSamplePhoto() {
    setReportPhoto(createSampleDrainPhoto());
    setReportPhotoName("Avadi sample clogged drain");
    setReportResult(null);
    setReportError("");
  }

  async function submitDrainReport(event) {
    event.preventDefault();
    setReportError("");
    if (!reportPhoto) {
      setReportError("Add a drain photo or use the sample photo to continue.");
      return;
    }
    setReportSubmitting(true);
    try {
      const response = await fetch(`${API_URL}/api/reports/submit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          location_name: reportLocation.name,
          lat: reportLocation.lat,
          lng: reportLocation.lng,
          issue_type: reportIssue,
          description: reportDescription,
          photo_base64: reportPhoto,
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.detail || "Report could not be submitted.");
      setReportResult(data);
      setReportDescription("");
      await refreshReports();
      setReportRevision((revision) => revision + 1);
    } catch (error) {
      setReportError(error.message || "Report could not be submitted.");
    } finally {
      setReportSubmitting(false);
    }
  }

  async function updateDrainReport(report, changes) {
    setReportActionError("");
    setReportBusyId(report.id);
    try {
      const response = await fetch(`${API_URL}/api/reports/${report.id}/status`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(changes),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.detail || "Ticket could not be updated.");
      await refreshReports();
      setReportRevision((revision) => revision + 1);
    } catch (error) {
      setReportActionError(error.message || "Ticket could not be updated.");
    } finally {
      setReportBusyId("");
    }
  }

  function advanceDrainReport(report) {
    const nextStatus = {
      REPORTED: "WORKER_ASSIGNED",
      WORKER_ASSIGNED: "CLEANING_IN_PROGRESS",
      CLEANING_IN_PROGRESS: "CLEARED",
    }[report.status];
    if (!nextStatus) return;
    const crew = crewSelections[report.id] || report.assigned_crew || WORK_CREWS[0];
    updateDrainReport(report, {
      status: nextStatus,
      assigned_crew: crew,
    });
  }

  function handleCrewSelection(report, assignedCrew) {
    setCrewSelections((current) => ({ ...current, [report.id]: assignedCrew }));
    updateDrainReport(report, { assigned_crew: assignedCrew });
  }

  function applySmartPlan() {
    setPlannerInputs({
      drain_upgrade_pct: 60,
      permeable_pavement_pct: 40,
      green_canopy_boost_pct: 35,
    });
  }

  function resetPlanner() {
    setPlannerInputs({
      drain_upgrade_pct: 0,
      permeable_pavement_pct: 0,
      green_canopy_boost_pct: 0,
    });
  }

  function startPitchDemo() {
    setDemoStep(1);
    setSelectedLocation(DEFAULT_LOCATION);
    setReportLocation(DEFAULT_LOCATION);
    setRainfall(150);
    setActiveTool("flood");
    setReportTab("citizen");
    setScanEnabled(false);
    setPickMode(null);
  }

  function advancePitchDemo() {
    if (demoStep === 1) {
      setRouteStart(DEFAULT_LOCATION);
      setRouteEnd(QUICK_LOCATIONS[1]);
      setActiveTool("route");
      setDemoStep(2);
    } else if (demoStep === 2) {
      setActiveTool("report");
      setReportTab("worker");
      if (reports[0]) setReportResult(reports[0]);
      setReportPhoto(createSampleDrainPhoto());
      setReportPhotoName("Avadi sample clogged drain");
      refreshReports();
      setDemoStep(3);
    } else if (demoStep === 3) {
      setPlannerInputs({
        drain_upgrade_pct: 75,
        permeable_pavement_pct: 50,
        green_canopy_boost_pct: 70,
      });
      setActiveTool("planner");
      setDemoStep(4);
    } else {
      setDemoStep(0);
    }
  }

  function downloadActionReport() {
    const reportZones = activeTool === "planner" && plannerData ? plannerData.zones : zones;
    const highRiskZones = reportZones.filter((zone) => zone.risk_level === "HIGH");
    const recommendations = plannerData?.recommendations || [];
    const activeTickets = reports.filter((report) => report.status !== "CLEARED");
    const zoneRows = highRiskZones.length
      ? highRiskZones.map((zone) => `<tr><td>${escapeHtml(zone.name)}</td><td>${escapeHtml(zone.risk_level)}</td><td>${escapeHtml(zone.flood_risk_score)}%</td><td>${escapeHtml(zone.estimated_water_depth_cm)} cm</td></tr>`).join("")
      : '<tr><td colspan="4">No high-risk zones in the current result.</td></tr>';
    const recommendationRows = recommendations.length
      ? recommendations.map((item) => `<li>${escapeHtml(item.recommendation)}</li>`).join("")
      : "<li>Open City Planner Mode to calculate priority interventions.</li>";
    const ticketRows = activeTickets.length
      ? activeTickets.map((report) => `<tr><td>${escapeHtml(report.ticket_code)}</td><td>${escapeHtml(report.location_name)}</td><td>${escapeHtml(report.status.replaceAll("_", " "))}</td><td>${escapeHtml(report.assigned_crew || "Unassigned")}</td></tr>`).join("")
      : '<tr><td colspan="4">No active drain tickets.</td></tr>';
    const reportHtml = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>GeoDrain AI Municipal Action Report</title><style>body{max-width:980px;margin:40px auto;padding:0 24px;color:#21362e;font:15px/1.55 Arial,sans-serif}header{border-bottom:3px solid #227b58;padding-bottom:18px}h1{margin:0;color:#145d40;font-size:28px}h2{margin:30px 0 10px;font-size:17px}p,small{color:#65756d}table{width:100%;border-collapse:collapse}th,td{padding:9px;border-bottom:1px solid #dfe7e1;text-align:left}th{background:#edf5ef;color:#28563f}button{margin-top:24px;padding:10px 16px;border:0;border-radius:4px;color:#fff;background:#1b7659;cursor:pointer}@media print{body{margin:0}button{display:none}}</style></head><body><header><h1>GeoDrain AI · Municipal Action Report</h1><p>${escapeHtml(selectedLocation.name)} · ${escapeHtml(selectedLocation.district || "Tamil Nadu")}, Tamil Nadu</p><small>Generated ${escapeHtml(new Date().toLocaleString())} · Rainfall scenario ${escapeHtml(rainfall)} mm</small></header><h2>High-Risk Zones</h2><table><thead><tr><th>Zone</th><th>Risk</th><th>Score</th><th>Estimated water depth</th></tr></thead><tbody>${zoneRows}</tbody></table><h2>Priority Recommendations</h2><ol>${recommendationRows}</ol><h2>Active Drain Tickets</h2><table><thead><tr><th>Ticket</th><th>Location</th><th>Status</th><th>Assigned crew</th></tr></thead><tbody>${ticketRows}</tbody></table><button onclick="window.print()">Print report</button></body></html>`;
    const blob = new Blob([reportHtml], { type: "text/html;charset=utf-8" });
    const downloadUrl = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = downloadUrl;
    link.download = `geodrain-action-report-${selectedLocation.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.html`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 1000);
  }

  const zones = prediction?.zones || [];
  const summary = prediction?.summary;
  const safeGround = prediction?.nearest_safe_high_ground;
  const highRiskDetected = (summary?.high_risk_count || 0) > 0;
  const isSatellite = mapStyle === "satellite";
  const tileUrl = isSatellite
    ? "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"
    : "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png";
  const tileAttribution = isSatellite
    ? 'Tiles &copy; Esri &mdash; Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community'
    : '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
  const routeCoordinates = routeData?.safe_route?.coordinates || [];
  const activeMapZones = activeTool === "planner" ? plannerData?.zones || [] : zones;
  const plannerBaseline = plannerData?.baseline_summary;
  const plannerSimulated = plannerData?.simulated_summary;

  return (
    <div className="app-shell antialiased">
      <header className="topbar">
        <a className="brand" href="#home" aria-label="GeoDrain AI home">
          <span className="brand-mark" aria-hidden="true"><Activity size={21} strokeWidth={2.2} /></span>
          <span className="brand-copy">
            <span className="brand-title">GeoDrain <span>AI</span></span>
            <span className="brand-subtitle">Urban Waterlogging &amp; Micro-Climate Resilience</span>
          </span>
        </a>
        <div className="topbar-actions">
          <button className="pitch-demo-button" type="button" onClick={startPitchDemo}><Presentation size={15} />VISAI Pitch Demo</button>
          <button className="download-report-button" type="button" onClick={downloadActionReport}><Download size={15} /><span>Download Action Report</span></button>
        </div>
        <div className={`connection-status status-${backendStatus}`} role="status" aria-live="polite">
          <span className="status-dot" />
          {backendStatus === "connected" && <Check size={14} />}
          {backendStatus === "offline" && <WifiOff size={14} />}
          {backendStatus === "checking" ? "Checking backend" : backendStatus === "connected" ? "Backend Connected" : "Backend Offline"}
        </div>
      </header>

      <nav className="location-toolbar" aria-label="Tamil Nadu locations">
        <LocationSearch
          id="city-search"
          value={selectedLocation}
          onSelect={selectLocation}
          placeholder="Search a Tamil Nadu city or district"
          label="Search Tamil Nadu locations"
        />
        <div className="quick-locations">
          {QUICK_LOCATIONS.map((location) => (
            <button
              key={location.name}
              className={selectedLocation.name === location.name ? "quick-location-active" : ""}
              type="button"
              onClick={() => selectLocation(location)}
            >{location.name === "Chennai T. Nagar" ? "Chennai" : location.name === "Avadi / Vel Tech" ? "Avadi / Vel Tech" : location.name}</button>
          ))}
        </div>
        <button
          className={`map-scan-toggle ${scanEnabled ? "map-scan-active" : ""}`}
          type="button"
          aria-pressed={scanEnabled}
          onClick={() => {
            setScanEnabled((enabled) => !enabled);
            setPickMode(null);
          }}
        >
          <Crosshair size={15} />
          {scanEnabled ? "Click map to scan" : "Click Map to Scan Any Area"}
        </button>
      </nav>

      <main className="workspace" id="home">
        <aside className="sidebar" aria-label="Dashboard tools">
          <div className="sidebar-heading">
            <div><p className="eyebrow">{selectedLocation.district?.toUpperCase() || "TAMIL NADU"}, TAMIL NADU</p><h1>Resilience dashboard</h1></div>
            <span className="location-icon" aria-hidden="true"><MapPin size={17} /></span>
          </div>
          <section className="location-panel" aria-label="Selected map area">
            <div className="location-panel-icon"><Compass size={18} /></div>
            <div className="location-details">
              <span className="location-label">FOCUS AREA</span>
              <strong>{selectedLocation.name}</strong>
              <span>{selectedLocation.district || "Tamil Nadu"} · Tamil Nadu</span>
            </div>
            <span className="focus-indicator" title="Current map focus" />
          </section>

          <div className="tools-heading"><h2>Resilience tools</h2><span>04</span></div>
          <div className="tool-list">
            {tools.map(({ id, number, label, description, icon: Icon }) => {
              const active = activeTool === id;
              if (id === "flood" || id === "route" || id === "report" || id === "planner") {
                return (
                  <button
                    className={`tool-item tool-button ${active ? "tool-active" : ""}`}
                    key={id}
                    type="button"
                    aria-controls={`${id}-panel`}
                    aria-pressed={active}
                    onClick={() => setActiveTool(id)}
                  >
                    <span className="tool-icon"><Icon size={18} strokeWidth={1.8} /></span>
                    <span className="tool-copy"><span className="tool-name">{label}</span><span className="tool-description">{description}</span></span>
                    {active ? <span className="active-label">ACTIVE</span> : <ArrowUpRight size={14} className="tool-arrow" />}
                  </button>
                );
              }
              return (
                <article className="tool-item" key={id}>
                  <span className="tool-icon"><Icon size={18} strokeWidth={1.8} /></span>
                  <span className="tool-copy"><span className="tool-name">{label}</span><span className="tool-description">{description}</span></span>
                  <span className="coming-label">Coming in<br />Next Steps</span>
                </article>
              );
            })}
          </div>

          {activeTool === "flood" ? (
            <section className="simulator-panel" id="flood-panel" aria-label="Flood risk simulator">
              <div className="simulator-section-heading">
                <span className="simulator-heading-icon"><CloudSun size={16} /></span>
                <div><h2>Live weather</h2><p>{selectedLocation.name} · current conditions</p></div>
              </div>
              <button className="weather-fetch-button" type="button" onClick={fetchWeather} disabled={weatherStatus === "loading"}>
                {weatherStatus === "loading" ? <LoaderCircle size={15} className="loading-icon" /> : <CloudSun size={15} />}
                {weatherStatus === "loading" ? "Fetching weather..." : "Fetch Live Weather"}
              </button>
              <div className="weather-metrics" aria-live="polite">
                <div className="weather-metric"><Thermometer size={14} /><span>Temperature</span><strong>{formatWeatherValue(weather?.temperature_c, "°C", 1)}</strong></div>
                <div className="weather-metric"><CloudRain size={14} /><span>Rainfall</span><strong>{formatWeatherValue(weather?.rain_mm, " mm", 1)}</strong></div>
                <div className="weather-metric"><CloudRain size={14} /><span>Precip.</span><strong>{formatWeatherValue(weather?.precipitation_mm, " mm", 1)}</strong></div>
                <div className="weather-metric"><Droplets size={14} /><span>Humidity</span><strong>{formatWeatherValue(weather?.humidity_percent, "%")}</strong></div>
              </div>
              <p className={`weather-note weather-${weatherStatus}`} role="status">
                {weatherStatus === "live" ? "Live data from Open-Meteo" : weatherStatus === "offline" ? "Live weather is currently unavailable" : "Loading location weather"}
              </p>
              <div className="simulator-divider" />
              <RainfallControl rainfall={rainfall} onChange={setRainfall} />
              <div className="risk-summary-card" aria-live="polite">
                <div className="risk-summary-title"><span>Zone risk summary</span>{predictionStatus === "loading" && <LoaderCircle size={13} className="loading-icon" />}{predictionStatus === "offline" && <span className="risk-error">Unavailable</span>}</div>
                <div className="risk-counts">
                  <div className="risk-count risk-high"><strong>{summary?.high_risk_count ?? "—"}</strong><span>High</span></div>
                  <div className="risk-count risk-medium"><strong>{summary?.medium_risk_count ?? "—"}</strong><span>Medium</span></div>
                  <div className="risk-count risk-low"><strong>{summary?.low_risk_count ?? "—"}</strong><span>Safe</span></div>
                </div>
                <div className="average-risk"><span>Average flood risk</span><strong>{summary ? `${summary.avg_risk_score}%` : "—"}</strong></div>
                {safeGround && highRiskDetected && <div className="safe-ground-note"><ShieldCheck size={14} /><span>Nearest high ground<br /><strong>{safeGround.name} · {safeGround.elevation_m} m</strong></span></div>}
              </div>
            </section>
          ) : activeTool === "route" ? (
            <section className="route-panel" id="route-panel" aria-label="Safe route finder">
              <div className="simulator-section-heading">
                <span className="simulator-heading-icon"><Navigation size={16} /></span>
                <div><h2>Flood-aware routes</h2><p>Compare road time and flood exposure</p></div>
              </div>
              <div className="route-search-row"><span className="route-stop-dot route-stop-a">A</span><LocationSearch id="route-start-search" value={routeStart} onSelect={setRouteStart} placeholder="Search start location" label="Route start location" /></div>
              <button className={`pick-map-button ${pickMode === "start" ? "pick-map-active" : ""}`} type="button" onClick={() => { setPickMode(pickMode === "start" ? null : "start"); setScanEnabled(false); }}><MapPinned size={14} />{pickMode === "start" ? "Click map to set start" : "Pick Start on Map"}</button>
              <div className="route-search-row"><span className="route-stop-dot route-stop-b">B</span><LocationSearch id="route-end-search" value={routeEnd} onSelect={setRouteEnd} placeholder="Search destination" label="Route destination" /></div>
              <button className={`pick-map-button ${pickMode === "destination" ? "pick-map-active" : ""}`} type="button" onClick={() => { setPickMode(pickMode === "destination" ? null : "destination"); setScanEnabled(false); }}><MapPinned size={14} />{pickMode === "destination" ? "Click map to set destination" : "Pick Destination on Map"}</button>
              <div className="simulator-divider" />
              <RainfallControl rainfall={rainfall} onChange={setRainfall} />
              <div className="route-comparison-card" aria-live="polite">
                <div className="route-comparison-heading"><strong>Route comparison</strong>{routeStatus === "loading" && <LoaderCircle size={13} className="loading-icon" />}{routeStatus === "offline" && <span className="risk-error">Unavailable</span>}</div>
                {routeData ? (
                  <>
                    <div className="route-option route-option-normal">
                      <div className="route-option-title"><span className="route-line-swatch" /><strong>Normal route</strong><span>{routeData.normal_route.flood_warning || "LOW RISK"}</span></div>
                      <div className="route-option-stats"><span>{routeData.normal_route.distance_km} km</span><span>{routeData.normal_route.duration_min} min</span><span>{routeData.normal_route.max_water_depth_cm} cm depth</span></div>
                    </div>
                    <div className="route-option route-option-safe">
                      <div className="route-option-title"><span className="route-line-swatch" /><strong>GeoDrain safe route</strong><ShieldCheck size={13} /></div>
                      <div className="route-option-stats"><span>{routeData.safe_route.distance_km} km</span><span>{routeData.safe_route.duration_min} min</span><span>{routeData.safe_route.max_water_depth_cm} cm depth</span></div>
                      <p>{routeData.safe_route.avoided_risk_summary}</p>
                    </div>
                    <div className="route-source-note">Elevation-aware estimate · {routeData.source}</div>
                  </>
                ) : <p className="route-empty-state">{routeStatus === "offline" ? "Routes are currently unavailable." : "Choose a start and destination to compare routes."}</p>}
              </div>
            </section>
          ) : activeTool === "report" ? (
            <section className="report-panel" id="report-panel" aria-label="Citizen drain report and worker tracker">
              <div className="report-panel-heading">
                <span className="simulator-heading-icon"><ClipboardList size={16} /></span>
                <div><h2>Drain maintenance</h2><p>Community reports · Avadi response</p></div>
              </div>
              <div className="report-subtabs" role="tablist" aria-label="Drain reporting views">
                <button className={reportTab === "citizen" ? "report-subtab-active" : ""} id="citizen-tab" role="tab" aria-selected={reportTab === "citizen"} aria-controls="citizen-report-view" type="button" onClick={() => setReportTab("citizen")}><ImagePlus size={14} />Citizen Report</button>
                <button className={reportTab === "worker" ? "report-subtab-active" : ""} id="worker-tab" role="tab" aria-selected={reportTab === "worker"} aria-controls="worker-tracker-view" type="button" onClick={() => setReportTab("worker")}><ClipboardList size={14} />Worker Crew Tracker</button>
              </div>

              {reportTab === "citizen" ? (
                <form className="citizen-report-form" id="citizen-report-view" role="tabpanel" aria-labelledby="citizen-tab" onSubmit={submitDrainReport}>
                  <div className="report-field">
                    <label className="report-field-label" htmlFor="report-location-search">Report location</label>
                    <div className="report-location-row">
                      <LocationSearch id="report-location-search" value={reportLocation} onSelect={selectLocation} placeholder="Search or choose a place" label="Report location" />
                      <button className={`pick-map-button report-pick-button ${pickMode === "report" ? "pick-map-active" : ""}`} type="button" aria-pressed={pickMode === "report"} onClick={() => { setPickMode(pickMode === "report" ? null : "report"); setScanEnabled(false); }}><MapPinned size={14} />{pickMode === "report" ? "Pick on map" : "Pick Spot on Map"}</button>
                    </div>
                    {pickMode === "report" && <p className="report-helper">Click the map to pin the drain location.</p>}
                  </div>
                  <div className="report-field">
                    <label className="report-field-label" htmlFor="report-issue-type">Issue type</label>
                    <select id="report-issue-type" className="report-select" value={reportIssue} onChange={(event) => setReportIssue(event.target.value)}>
                      {ISSUE_TYPES.map((issue) => <option key={issue} value={issue}>{issue}</option>)}
                    </select>
                  </div>
                  <div className="report-field">
                    <label className="report-field-label" htmlFor="report-description">Short note <span>Optional</span></label>
                    <textarea id="report-description" className="report-description" maxLength={500} rows={2} placeholder="What did you notice near the drain?" value={reportDescription} onChange={(event) => setReportDescription(event.target.value)} />
                    <span className="report-character-count">{reportDescription.length}/500</span>
                  </div>
                  <div className="report-field">
                    <span className="report-field-label">Photo evidence</span>
                    <div className="report-upload-actions">
                      <label className="upload-photo-button" htmlFor="drain-photo-input"><ImagePlus size={15} />Upload photo</label>
                      <input id="drain-photo-input" className="visually-hidden" type="file" accept="image/*" onChange={handlePhotoFile} />
                      <button className="sample-photo-button" type="button" onClick={useSamplePhoto}><CloudRain size={14} />Use Sample Clogged Drain Photo</button>
                    </div>
                    {reportPhoto && (
                      <div className="report-photo-preview">
                        <img src={reportPhoto} alt="Drain report evidence preview" />
                        <span><strong>{reportPhotoName}</strong><small>Resized for portable report upload</small></span>
                        <button type="button" aria-label="Remove photo" title="Remove photo" onClick={() => { setReportPhoto(""); setReportPhotoName(""); setReportResult(null); }}>×</button>
                      </div>
                    )}
                  </div>
                  {reportError && <p className="report-error" role="alert">{reportError}</p>}
                  <button className="submit-report-button" type="submit" disabled={reportSubmitting}>
                    {reportSubmitting ? <LoaderCircle size={15} className="loading-icon" /> : <Send size={14} />}
                    {reportSubmitting ? "Verifying report..." : "Submit Drain Report"}
                  </button>
                  {reportResult && (
                    <div className="ai-verification-card" role="status" aria-live="polite">
                      <div className="ai-verification-heading"><span><CircleCheck size={16} />AI Verification Result</span><strong>VERIFIED</strong></div>
                      <div className="ai-verification-detail"><span>Detected issue</span><strong>{reportResult.ai_detected_label}</strong></div>
                      <div className="ai-result-footer"><span>Confidence <strong>{Number(reportResult.ai_confidence).toFixed(1)}%</strong></span><span>Ticket <strong>{reportResult.ticket_code}</strong></span></div>
                    </div>
                  )}
                </form>
              ) : (
                <section className="worker-tracker" id="worker-tracker-view" role="tabpanel" aria-labelledby="worker-tab">
                  <div className="worker-summary-badges">
                    <div className="worker-summary-open"><strong>{reportCounts.open_count}</strong><span>Open</span></div>
                    <div className="worker-summary-progress"><strong>{reportCounts.in_progress_count}</strong><span>In Progress</span></div>
                    <div className="worker-summary-cleared"><strong>{reportCounts.cleared_count}</strong><span>Cleared</span></div>
                  </div>
                  {reportActionError && <p className="report-error" role="alert">{reportActionError}</p>}
                  <div className="worker-ticket-list">
                    {reportsLoading ? <div className="worker-empty"><LoaderCircle size={16} className="loading-icon" />Loading tickets</div> : reports.length === 0 ? <div className="worker-empty">No drain tickets yet.</div> : reports.map((report) => {
                      const nextAction = { REPORTED: "Assign Crew", WORKER_ASSIGNED: "Start Cleaning", CLEANING_IN_PROGRESS: "Mark Cleared", CLEARED: "Ticket Cleared" }[report.status];
                      const preview = report.photo_data?.startsWith("data:image/") ? report.photo_data : null;
                      return (
                        <article className={`worker-ticket ${report.status === "CLEARED" ? "worker-ticket-cleared" : ""}`} key={report.id}>
                          <div className="worker-ticket-top"><strong>{report.ticket_code}</strong><span className={`report-status-tag report-status-${report.status.toLowerCase()}`}>{report.status.replaceAll("_", " ")}</span></div>
                          <div className="worker-ticket-main">
                            {preview ? <img src={preview} alt="" /> : <span className="worker-ticket-image"><FileImage size={16} /></span>}
                            <span><strong>{report.location_name}</strong><small>{report.issue_type}</small></span>
                          </div>
                          <div className="worker-ticket-meta"><span>AI confidence</span><strong>{Number(report.ai_confidence).toFixed(1)}%</strong><span className={`severity-tag severity-${report.severity.toLowerCase()}`}>{report.severity}</span></div>
                          <label className="crew-select-label" htmlFor={`crew-${report.id}`}>Assigned crew</label>
                          <select id={`crew-${report.id}`} className="report-select crew-select" value={crewSelections[report.id] ?? report.assigned_crew ?? ""} disabled={report.status === "CLEARED" || reportBusyId === report.id} onChange={(event) => handleCrewSelection(report, event.target.value)}>
                            <option value="">Select crew</option>
                            {WORK_CREWS.map((crew) => <option key={crew} value={crew}>{crew}</option>)}
                          </select>
                          <button className={`advance-ticket-button ${report.status === "CLEARED" ? "ticket-cleared-button" : ""}`} type="button" disabled={report.status === "CLEARED" || reportBusyId === report.id} onClick={() => advanceDrainReport(report)}>
                            {reportBusyId === report.id ? <LoaderCircle size={14} className="loading-icon" /> : report.status === "CLEARED" ? <CircleCheck size={14} /> : <ArrowUpRight size={14} />}
                            {reportBusyId === report.id ? "Updating..." : nextAction}
                          </button>
                        </article>
                      );
                    })}
                  </div>
                </section>
              )}
            </section>
          ) : (
            <section className="planner-panel" id="planner-panel" aria-label="City planner what-if simulator">
              <div className="report-panel-heading">
                <span className="simulator-heading-icon"><Building2 size={16} /></span>
                <div><h2>City Planner · What-if</h2><p>Model local resilience improvements</p></div>
              </div>
              <label className="planner-control" htmlFor="drain-upgrade-slider">
                <span><strong>Storm Drain Desilting &amp; Capacity Upgrade</strong><small>Increase effective drainage capacity</small></span>
                <b>{plannerInputs.drain_upgrade_pct}%</b>
                <input id="drain-upgrade-slider" type="range" min="0" max="100" value={plannerInputs.drain_upgrade_pct} onChange={(event) => setPlannerInputs((current) => ({ ...current, drain_upgrade_pct: Number(event.target.value) }))} />
              </label>
              <label className="planner-control" htmlFor="permeable-pavement-slider">
                <span><strong>Permeable Pavements &amp; Recharge Wells</strong><small>Reduce surface runoff and improve recharge</small></span>
                <b>{plannerInputs.permeable_pavement_pct}%</b>
                <input id="permeable-pavement-slider" type="range" min="0" max="100" value={plannerInputs.permeable_pavement_pct} onChange={(event) => setPlannerInputs((current) => ({ ...current, permeable_pavement_pct: Number(event.target.value) }))} />
              </label>
              <label className="planner-control" htmlFor="green-canopy-slider">
                <span><strong>Urban Tree Canopy / Green Cover Boost</strong><small>Increase absorption and reduce heat-island effect</small></span>
                <b>{plannerInputs.green_canopy_boost_pct}%</b>
                <input id="green-canopy-slider" type="range" min="0" max="100" value={plannerInputs.green_canopy_boost_pct} onChange={(event) => setPlannerInputs((current) => ({ ...current, green_canopy_boost_pct: Number(event.target.value) }))} />
              </label>
              <div className="planner-actions">
                <button className="smart-plan-button" type="button" onClick={applySmartPlan}><ShieldCheck size={14} />Apply Smart Resilience Plan</button>
                <button className="planner-reset-button" type="button" onClick={resetPlanner}><RotateCcw size={14} />Reset</button>
              </div>
              {plannerError && <p className="report-error" role="alert">{plannerError}</p>}
              <div className="planner-impact-card" aria-live="polite">
                <div className="planner-impact-heading"><strong>Before vs. After Impact</strong>{plannerStatus === "loading" && <LoaderCircle size={13} className="loading-icon" />}</div>
                {plannerBaseline && plannerSimulated ? (
                  <>
                    <div className="planner-before-after">
                      <div className="planner-before"><span>BASELINE</span><strong>{plannerBaseline.avg_flood_risk}%</strong><small>average flood risk</small></div>
                      <span className="planner-impact-arrow">→</span>
                      <div className="planner-after"><span>WITH PLAN</span><strong>{plannerSimulated.avg_flood_risk}%</strong><small>average flood risk</small></div>
                    </div>
                    <div className="planner-impact-metrics">
                      <div><strong>{plannerSimulated.flood_risk_reduction_pct}%</strong><span>Flood risk reduction</span></div>
                      <div><strong>{plannerSimulated.zones_rescued_from_high}</strong><span>High-risk zones rescued</span></div>
                      <div><strong>{Math.abs(plannerSimulated.estimated_cooling_c).toFixed(1)}°C</strong><span>Estimated urban cooling</span></div>
                    </div>
                    <div className="planner-priority-list">
                      <strong>Top priority streets to upgrade</strong>
                      {plannerData.recommendations.length ? plannerData.recommendations.map((item) => <div key={item.zone_name}><span>{String(item.priority_rank).padStart(2, "0")}</span><p>{item.recommendation}</p></div>) : <p>No priority recommendations available.</p>}
                    </div>
                  </>
                ) : <p className="route-empty-state">{plannerStatus === "loading" ? "Calculating intervention impact…" : "Planner results are currently unavailable."}</p>}
              </div>
            </section>
          )}

          <div className="sidebar-spacer" />
          <button className="recenter-button" type="button" onClick={() => setRecenterRequest((request) => request + 1)}>
            <Compass size={17} /><span>Recenter to {selectedLocation.name}</span><ArrowUpRight className="button-arrow" size={15} />
          </button>
          <div className="sidebar-footnote"><CircleHelp size={14} /><span>Risk and elevation values are estimates.</span></div>
        </aside>

        <section className={`map-panel ${scanEnabled || pickMode ? "map-pick-mode" : ""}`} aria-label="Interactive map of Tamil Nadu">
          <MapContainer center={CAMPUS_CENTER} zoom={13} zoomControl={false} className="leaflet-map" scrollWheelZoom>
            <TileLayer key={mapStyle} attribution={tileAttribution} url={tileUrl} maxZoom={19} />
            <MapBehavior
              location={selectedLocation}
              scanEnabled={scanEnabled}
              pickMode={pickMode}
              onScan={handleMapScan}
              onPick={handleMapPick}
              routeCoordinates={activeTool === "route" ? routeCoordinates : []}
            />
            {(activeTool === "flood" || activeTool === "planner") && <RiskZones zones={activeMapZones} />}
            {activeTool === "flood" && highRiskDetected && safeGround && (
              <Marker position={[safeGround.lat, safeGround.lng]} icon={safeGroundIcon} title="Nearest high-ground safe zone">
                <Popup><div className="safe-popup"><ShieldCheck size={17} /><span><strong>Nearest High-Ground Safe Zone</strong><small>{safeGround.name} · {safeGround.elevation_m} m elevation</small></span></div></Popup>
              </Marker>
            )}
            {activeTool === "route" && routeData && (
              <>
                <Polyline positions={routeData.normal_route.coordinates} pathOptions={{ color: "#d9584f", weight: 4, opacity: 0.82, dashArray: "9 8" }} />
                <Polyline positions={routeData.safe_route.coordinates} pathOptions={{ color: "#197c8e", weight: 5, opacity: 0.93 }} />
                <Marker position={[routeStart.lat, routeStart.lng]} icon={startIcon}><Popup>Route start: {routeStart.name}</Popup></Marker>
                <Marker position={[routeEnd.lat, routeEnd.lng]} icon={endIcon}><Popup>Destination: {routeEnd.name}</Popup></Marker>
              </>
            )}
            <DrainReportMarkers reports={reports} />
            {activeTool === "flood" && selectedLocation.name === DEFAULT_LOCATION.name && (
              <Marker position={CAMPUS_CENTER}><Popup>GeoDrain AI Demo Zone: Avadi, Chennai</Popup></Marker>
            )}
          </MapContainer>

          <div className="map-toolbar">
            <div className="map-heading">
              <span className="map-heading-icon"><MapPin size={16} /></span>
              <span><strong>{activeTool === "route" ? "Safe route view" : activeTool === "planner" ? `${selectedLocation.name} · plan view` : selectedLocation.name}</strong><small>{selectedLocation.lat.toFixed(4)}° N&nbsp; · &nbsp;{selectedLocation.lng.toFixed(4)}° E</small></span>
            </div>
            <div className="layer-switcher" role="group" aria-label="Map layer">
              <Layers3 size={16} aria-hidden="true" />
              <button className={!isSatellite ? "layer-active" : ""} type="button" aria-pressed={!isSatellite} onClick={() => setMapStyle("street")}>Street Map</button>
              <span className="layer-divider" />
              <button className={isSatellite ? "layer-active" : ""} type="button" aria-pressed={isSatellite} onClick={() => setMapStyle("satellite")}>Satellite View</button>
            </div>
          </div>
          <div className={`map-attribution-note ${scanEnabled || pickMode ? "map-instruction" : ""}`}>
            <span className="map-live-dot" />
            {pickMode ? `Click the map to set ${pickMode === "start" ? "start" : pickMode === "destination" ? "destination" : "report location"}` : scanEnabled ? "Click inside Tamil Nadu to scan this area" : activeTool === "route" ? "Flood-aware route comparison" : activeTool === "report" ? `${reports.length} drain tickets · hazard pins on map` : activeTool === "planner" ? `${rainfall} mm · baseline vs. intervention map` : prediction ? `${rainfall} mm · ${zones.length} ${prediction.source === "Avadi reference zones" ? "Avadi zones" : "local road sectors"}` : "Loading flood scan"}
          </div>
          {activeTool === "flood" || activeTool === "planner" ? (
            <div className="risk-legend" aria-label="Flood risk legend"><strong>Flood risk</strong><span><i className="legend-high" />High</span><span><i className="legend-medium" />Medium</span><span><i className="legend-low" />Low</span></div>
          ) : activeTool === "route" ? (
            <div className="route-map-legend"><span><i className="normal-route-key" />Normal route</span><span><i className="safe-route-key" />GeoDrain safe route</span></div>
          ) : (
            <div className="report-map-legend"><span><i className="report-active-key" />Active report</span><span><i className="report-cleared-key" />Cleared</span></div>
          )}
        </section>
      </main>
      {demoStep > 0 && (
        <aside className="pitch-demo-card" aria-live="polite" aria-label="VISAI guided demo">
          <div className="pitch-demo-topline"><span><Presentation size={14} />VISAI PITCH DEMO</span><strong>STEP {demoStep} / 4</strong></div>
          <h2>{[
            "",
            "Monsoon stress test",
            "Flood-aware safe routing",
            "AI drain reports and crew response",
            "Plan a more resilient city",
          ][demoStep]}</h2>
          <p>{[
            "",
            "Avadi is showing a 150 mm monsoon scenario. Red zones identify streets with the highest estimated flood exposure.",
            "Compare a normal drive with GeoDrain’s elevation-aware route recommendation around lower-risk terrain.",
            "Open Worker Crew Tracker to see AI-verified drain tickets, assigned teams, and clearance progress. Switch to Citizen Report to review photo verification.",
            "Drain upgrades, permeable surfaces, and tree canopy shift the simulated risk colors and reveal priority streets.",
          ][demoStep]}</p>
          <div className="pitch-demo-actions">
            {demoStep === 3 && (
              <button
                type="button"
                className="pitch-exit-button pitch-view-toggle"
                onClick={() => setReportTab((tab) => tab === "worker" ? "citizen" : "worker")}
              >
                {reportTab === "worker" ? "Show Citizen Report" : "Show Crew Tracker"}
              </button>
            )}
            <button type="button" className="pitch-exit-button" onClick={() => setDemoStep(0)}>Exit Demo</button>
            <button type="button" className="pitch-next-button" onClick={advancePitchDemo}>{demoStep === 4 ? "Finish Demo" : "Next"}<ArrowUpRight size={14} /></button>
          </div>
        </aside>
      )}
    </div>
  );
}

export default App;
