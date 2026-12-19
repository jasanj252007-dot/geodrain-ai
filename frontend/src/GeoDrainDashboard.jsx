import { useEffect, useRef, useState } from "react";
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
  ChevronDown,
  ChevronUp,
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
  LocateFixed,
  MapPin,
  MapPinned,
  Moon,
  Navigation,
  Route,
  RotateCcw,
  Search,
  Send,
  ShieldCheck,
  Share2,
  ThumbsUp,
  Sun,
  Thermometer,
  Waves,
  ArrowLeft,
  Camera,
  CircleAlert,
  Globe,
  GraduationCap,
  House,
  Lock,
  Map as MapIcon,
  Menu,
  RefreshCw,
  Shield,
  Utensils,
  X,
  ArrowUpDown,
  Bike,
  Car,
  ExternalLink,
  Footprints,
  Square,
  HeartPulse,
  Phone,
  Plus,
  WifiOff,
} from "lucide-react";
import markerIconUrl from "leaflet/dist/images/marker-icon.png";
import markerIconRetinaUrl from "leaflet/dist/images/marker-icon-2x.png";
import markerShadowUrl from "leaflet/dist/images/marker-shadow.png";

const API_BASE_URL = (
  import.meta.env.VITE_API_BASE_URL || "http://127.0.0.1:8000"
).replace(/\/$/, "");
const DEFAULT_LOCATION = {
  name: "Chennai, Tamil Nadu",
  district: "Chennai",
  lat: 13.0418,
  lng: 80.2341,
};
const QUICK_LOCATIONS = [
  DEFAULT_LOCATION,
  { name: "Chennai Central", district: "Chennai", lat: 13.0827, lng: 80.2707 },
  { name: "Madurai", district: "Madurai", lat: 9.9252, lng: 78.1198 },
  { name: "Coimbatore", district: "Coimbatore", lat: 11.0168, lng: 76.9558 },
  { name: "Trichy", district: "Tiruchirappalli", lat: 10.7905, lng: 78.7047 },
  { name: "Salem", district: "Salem", lat: 11.6643, lng: 78.146 },
];
const DEFAULT_MAP_CENTER = [DEFAULT_LOCATION.lat, DEFAULT_LOCATION.lng];
const riskColors = { HIGH: "#d84b45", MEDIUM: "#d99a22", LOW: "#27845b" };
const tools = [
  { id: "flood", number: "01", label: "Rain & Flood Check", description: "Rainfall and local flood exposure", icon: CloudRain },
  { id: "route", number: "02", label: "Safe Route Finder", description: "Compare road and flood risk", icon: Route },
  { id: "report", number: "03", label: "Report Blocked Drain", description: "Flag an issue for the community", icon: Waves },
  { id: "planner", number: "04", label: "City Planner Mode", description: "Review resilience priorities", icon: Building2 },
];
const rainfallPresets = [
  { label: "Light (20mm)", value: 20 },
  { label: "Heavy (80mm)", value: 80 },
  { label: "Cyclone (160mm)", value: 160 },
];

async function fetchOpenMeteoFallback(lat, lng, signal) {
  const params = new URLSearchParams({
    latitude: Number(lat).toFixed(4),
    longitude: Number(lng).toFixed(4),
    current: "temperature_2m,precipitation,rain,relative_humidity_2m",
    hourly: "precipitation,temperature_2m",
    forecast_days: "1",
  });
  const response = await fetch(`https://api.open-meteo.com/v1/forecast?${params.toString()}`, { signal });
  if (!response.ok) throw new Error("Open-Meteo fallback failed");
  const payload = await response.json();
  const current = payload?.current || {};
  const hourly = payload?.hourly || {};
  const times = Array.isArray(hourly.time) ? hourly.time : [];
  const rains = Array.isArray(hourly.precipitation) ? hourly.precipitation : [];
  const temps = Array.isArray(hourly.temperature_2m) ? hourly.temperature_2m : [];
  const hourly_forecast = times.slice(0, 24).map((time, index) => {
    const rainValue = index < rains.length ? rains[index] : 0;
    const tempValue = index < temps.length ? temps[index] : null;
    return {
      time,
      rain_mm: rainValue,
      temp_c: tempValue,
      predicted_risk_score: Math.round(Math.max(0, Math.min(100, Number(rainValue || 0) * 1.8 + 18))),
    };
  });
  const precipitation = current.precipitation ?? null;
  const rain = current.rain ?? precipitation;
  return {
    status: "ok",
    weather_status: "LIVE",
    temperature_c: current.temperature_2m ?? null,
    rain_mm: rain,
    precipitation_mm: precipitation,
    humidity_percent: current.relative_humidity_2m ?? null,
    hourly_forecast,
    source: "Open-Meteo (direct)",
    lat,
    lng,
  };
}

async function loadLiveWeatherWithFallback(lat, lng, signal) {
  try {
    const response = await fetch(`${API_BASE_URL}/api/weather/live?lat=${lat}&lng=${lng}`, { signal });
    if (response.ok) {
      const data = await response.json();
      if (data?.weather_status === "LIVE") return data;
    }
  } catch (error) {
    if (error?.name === "AbortError") throw error;
  }
  return fetchOpenMeteoFallback(lat, lng, signal);
}

const UI_TEXT = {
  en: {
    home: "Home",
    work: "Work / College",
    flood: "Flood Check",
    route: "Safe Route",
    report: "Report Water",
    fix: "Fix Area",
    dry: "Road Clear",
    risk: "Flood Risk",
    search: "Search any TN village, town or road...",
    gps: "My GPS",
    quickTour: "Quick Tour",
    toolFlood: "Rain & Flood Check",
    toolRoute: "Safe Route Finder",
    toolReport: "Report Blocked Drain",
    toolPlanner: "City Planner Mode",
    checkWeather: "Check Live Weather",
    checkingWeather: "Checking weather...",
    liveRain: "Rain",
    floodProne: "High Risk",
    lowestGround: "Lowest",
    drainStatus: "Drainage",
    navMap: "Map",
    navRoute: "Route",
    navFood: "Food",
    navReport: "Report",
    navMore: "More",
    toolFood: "Safe Centers & Food",
    toolMore: "Settings & Tools",
  },
  ta: {
    home: "வீடு",
    work: "வேலை / கல்லூரி",
    flood: "வெள்ளச் சோதனை",
    route: "பாதுகாப்பான வழி",
    report: "நீர் புகார்",
    fix: "பகுதி பழுது",
    dry: "\u0B9A\u0BBE\u0BB2\u0BC8 \u0BA4\u0BC6\u0BB3\u0BBF\u0BB5\u0BC1",
    risk: "\u0BB5\u0BC6\u0BB3\u0BCD\u0BB3 \u0B85\u0BAA\u0BBE\u0BAF\u0BAE\u0BCD",
    search: "தமிழ்நாட்டின் கிராமம், நகரம் அல்லது தெருவைத் தேடுங்கள்...",
    gps: "என் GPS",
    quickTour: "விரைவு வழிகாட்டி",
    toolFlood: "மழை & வெள்ளச் சோதனை",
    toolRoute: "பாதுகாப்பான வழி",
    toolReport: "குடிநீர் / வடிகால் புகார்",
    toolPlanner: "நகர திட்டமிடல்",
    checkWeather: "நேரடி வானிலை சரிபார்",
    checkingWeather: "வானிலை சரிபார்க்கிறது...",
    liveRain: "\u0BAE\u0BB4\u0BC8",
    floodProne: "\u0B85\u0BAA\u0BBE\u0BAF\u0BAE\u0BCD",
    lowestGround: "\u0BA4\u0BBE\u0BB4\u0BCD\u0BA8\u0BCD\u0BA4 \u0BA4\u0BB0\u0BC8",
    drainStatus: "\u0BB5\u0B9F\u0BBF\u0B95\u0BBE\u0BB2\u0BCD",
    navMap: "வரைபடம்",
    navRoute: "வழி",
    navFood: "உணவு",
    navReport: "புகார்",
    navMore: "மேலும்",
    toolFood: "நிவாரணம் & உணவு",
    toolMore: "அமைப்புகள்",
  },
};
const ISSUE_TYPES = [
  "Plastic/Garbage Clog",
  "Overflowing Storm Drain",
  "Stagnant Road Water",
  "Damaged Grating",
];
const WORK_CREWS = [
  "Rapid Drain Crew #1",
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
const liveLocationIcon = L.divIcon({
  className: "live-gps-dot-icon",
  html: '<span class="live-gps-pulse"></span><span class="live-gps-core"></span>',
  iconSize: [24, 24],
  iconAnchor: [12, 12],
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
  context.fillText("DRAIN BLOCKAGE · TAMIL NADU", 22, 38);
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
            <span className="report-popup-confidence">Photo check (demo) \u00B7 {Number(report.ai_confidence).toFixed(1)}%</span>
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

function readLocalValue(key, fallback) {
  try {
    const stored = window.localStorage.getItem(key);
    return stored ? JSON.parse(stored) : fallback;
  } catch {
    return fallback;
  }
}

function distanceMeters(pointA, pointB) {
  const radians = (value) => value * Math.PI / 180;
  const latDelta = radians(pointB.lat - pointA.lat);
  const lngDelta = radians(pointB.lng - pointA.lng);
  const value = Math.sin(latDelta / 2) ** 2
    + Math.cos(radians(pointA.lat)) * Math.cos(radians(pointB.lat)) * Math.sin(lngDelta / 2) ** 2;
  return 6371000 * 2 * Math.atan2(Math.sqrt(value), Math.sqrt(1 - value));
}

function svgLine(values, width, height, padding, minimum, maximum) {
  if (!values?.length) return "";
  const range = Math.max(1, maximum - minimum);
  return values.map((value, index) => {
    const x = padding + (index / Math.max(1, values.length - 1)) * (width - padding * 2);
    const y = height - padding - ((value - minimum) / range) * (height - padding * 2);
    return `${index === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(" ");
}

function ForecastChart({ forecast }) {
  if (!forecast?.length || forecast.every((point) => point.rain_mm == null && point.predicted_risk_score == null)) {
    return <p className="chart-empty">Hourly forecast is unavailable offline.</p>;
  }
  const width = 620;
  const height = 184;
  const padding = 28;
  const rain = forecast.map((point) => Number(point.rain_mm) || 0);
  const risk = forecast.map((point) => Number(point.predicted_risk_score) || 0);
  const rainMax = Math.max(5, ...rain);
  const barWidth = (width - padding * 2) / forecast.length * 0.58;
  const riskPath = svgLine(risk, width, height, padding, 0, 100);

  return (
    <div className="analytics-chart-card">
      <div className="analytics-chart-heading"><span><CloudRain size={15} />24-hour Rainfall &amp; Flood Peak Forecast</span><small>Hourly outlook</small></div>
      <svg className="forecast-svg" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Hourly precipitation bars with predicted flood risk line">
        {[0, 1, 2, 3].map((line) => {
          const y = padding + line * (height - padding * 2) / 3;
          return <g key={line}><line x1={padding} y1={y} x2={width - padding} y2={y} className="chart-gridline" /><text x="3" y={y + 3} className="chart-axis-label">{100 - line * 33}</text></g>;
        })}
        {rain.map((value, index) => {
          const x = padding + (index / Math.max(1, rain.length)) * (width - padding * 2) + barWidth * 0.35;
          const barHeight = (value / rainMax) * (height - padding * 2);
          return <rect key={index} x={x} y={height - padding - barHeight} width={barWidth} height={barHeight} rx="2" className="chart-rain-bar"><title>{forecast[index].time}: {value} mm rain</title></rect>;
        })}
        <path d={riskPath} className="chart-risk-line" />
        <text x={padding} y={height - 5} className="chart-axis-label">Now</text>
        <text x={width / 2} y={height - 5} className="chart-axis-label" textAnchor="middle">+12 h</text>
        <text x={width - padding} y={height - 5} className="chart-axis-label" textAnchor="end">+24 h</text>
      </svg>
      <div className="chart-legend"><span><i className="forecast-rain-key" />Precipitation (mm)</span><span><i className="forecast-risk-key" />Predicted flood risk</span></div>
    </div>
  );
}

function RouteProfileChart({ normalRoute, safeRoute }) {
  const normalElev = normalRoute?.elevation_profile_m || [];
  const safeElev = safeRoute?.elevation_profile_m || [];
  const normalDepth = normalRoute?.water_depth_profile_cm || [];
  const safeDepth = safeRoute?.water_depth_profile_cm || [];
  if (!normalElev.length || !safeElev.length) return null;

  const width = 620;
  const height = 228;
  const padding = 12;
  const elevHeight = 72;
  const depthHeight = 62;
  const elevationMin = Math.min(...normalElev, ...safeElev);
  const elevationMax = Math.max(...normalElev, ...safeElev);
  const depthMax = Math.max(2, ...normalDepth, ...safeDepth);
  const normalElevPath = svgLine(normalElev, width, elevHeight, 6, elevationMin, elevationMax);
  const safeElevPath = svgLine(safeElev, width, elevHeight, 6, elevationMin, elevationMax);
  const normalDepthPath = svgLine(normalDepth, width, depthHeight, 6, 0, depthMax);
  const safeDepthPath = svgLine(safeDepth, width, depthHeight, 6, 0, depthMax);
  const avoided = (safeRoute?.water_depth_saved_cm || 0) > 0 || (safeRoute?.reports_avoided || 0) > 0;
  const hasWater = (safeRoute?.max_water_depth_cm || 0) >= 1;
  const badgeText = avoided ? "Waterlogging avoided" : hasWater ? `Peak ${safeRoute.max_water_depth_cm} cm` : "Dry route";

  return (
    <div className="analytics-chart-card route-profile-card">
      <div className="analytics-chart-heading">
        <span><Route size={15} />Elevation &amp; Water Depth</span>
        <strong className={`water-avoided-badge ${hasWater && !avoided ? "badge-wet" : ""}`}><ShieldCheck size={12} />{badgeText}</strong>
      </div>
      <svg className="route-profile-svg" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Route elevation and water depth comparison">
        <text x={padding} y="17" className="chart-axis-label">Elevation ({Math.round(elevationMin)}–{Math.round(elevationMax)} m)</text>
        <line x1={padding} y1="25" x2={width - padding} y2="25" className="chart-gridline" />
        <g transform="translate(0 28)"><path d={normalElevPath} className="route-normal-chart-line" /><path d={safeElevPath} className="route-safe-chart-line" /></g>
        <text x={padding} y="122" className="chart-axis-label">Water depth (max {Math.max(...safeDepth, 0).toFixed(1)} cm)</text>
        <line x1={padding} y1="130" x2={width - padding} y2="130" className="chart-gridline" />
        <g transform="translate(0 133)"><path d={normalDepthPath} className="route-normal-chart-line" /><path d={safeDepthPath} className="route-safe-chart-line" /></g>
        <text x={padding} y="218" className="chart-axis-label">Start</text>
        <text x={width - padding} y="218" textAnchor="end" className="chart-axis-label">Destination</text>
      </svg>
      <div className="chart-legend"><span><i className="normal-route-key" />Direct route</span><span><i className="safe-route-key" />Selected route</span></div>
    </div>
  );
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

const LOCAL_TN_POIS = [
  { name: "Francis Xavier Engineering College (FXEC)", district: "College · Vannarpettai, Tirunelveli", lat: 8.7313585, lng: 77.7241686, source: "local", aliases: ["fx", "fxec", "francis xavier", "francis xavier college", "francis xavier engineering college", "vannarpettai"] },
  { name: "Chennai T. Nagar", district: "Chennai", lat: 13.0418, lng: 80.2341, source: "local", aliases: ["chennai", "t nagar", "tnagar"] },
  { name: "Tirunelveli", district: "Tirunelveli", lat: 8.7139, lng: 77.7567, source: "local", aliases: ["nellai", "tvl"] },
  { name: "Madurai", district: "Madurai", lat: 9.9252, lng: 78.1198, source: "local", aliases: ["madurai"] },
  { name: "Coimbatore", district: "Coimbatore", lat: 11.0168, lng: 76.9558, source: "local", aliases: ["kovai", "cbe"] },
  { name: "Trichy", district: "Tiruchirappalli", lat: 10.7905, lng: 78.7047, source: "local", aliases: ["tiruchirappalli", "trichy"] },
  { name: "Salem", district: "Salem", lat: 11.6643, lng: 78.1460, source: "local", aliases: ["salem"] },
  { name: "Thanjavur", district: "Thanjavur", lat: 10.7870, lng: 79.1378, source: "local", aliases: ["tanjore", "thanjavur"] },
  { name: "Thoothukudi", district: "Thoothukudi", lat: 8.7642, lng: 78.1348, source: "local", aliases: ["tuticorin", "thoothukudi"] },
  { name: "Nagercoil", district: "Kanniyakumari", lat: 8.1833, lng: 77.4119, source: "local", aliases: ["nagercoil", "kanniyakumari", "kanyakumari"] },
  { name: "Erode", district: "Erode", lat: 11.3410, lng: 77.7172, source: "local", aliases: ["erode"] },
  { name: "Vellore", district: "Vellore", lat: 12.9165, lng: 79.1325, source: "local", aliases: ["vellore"] },
  { name: "Avadi", district: "Tiruvallur", lat: 13.1770, lng: 80.0975, source: "local", aliases: ["avadi", "tiruvallur"] },
];

function LocationSearch({ id, value, onSelect, placeholder, label }) {
  const [query, setQuery] = useState(value?.name || "");
  const [results, setResults] = useState([]);
  const [open, setOpen] = useState(false);
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    setQuery(value?.name || "");
  }, [value?.name, value?.lat, value?.lng]);

  useEffect(() => {
    const searchTerm = query.trim();
    if (!open || searchTerm.length < 2) {
      setResults([]);
      setSearching(false);
      return undefined;
    }

    const controller = new AbortController();
    let backendController = null;
    let backendTimeoutId = null;

    const timeoutId = window.setTimeout(() => {
      setSearching(true);

      const isNonTnState = (stateText) => {
        const s = String(stateText || "").trim().toLowerCase();
        return ["kerala", "karnataka", "andhra pradesh", "telangana"].some((other) => s.includes(other));
      };
      const isTnState = (stateText) => {
        const s = String(stateText || "").trim().toLowerCase();
        return s === "tamil nadu" || s === "tamilnadu" || s.includes("தமிழ்நாடு");
      };
      const typeLabels = {
        college: "College",
        university: "University",
        school: "School",
        hospital: "Hospital",
        clinic: "Clinic",
        mall: "Mall",
        marketplace: "Market",
        place_of_worship: "Worship place",
        bus_station: "Bus stand",
        bus_stop: "Bus stop",
        station: "Railway station",
        theatre: "Theatre",
        bank: "Bank",
        restaurant: "Restaurant",
        hotel: "Hotel",
        office: "Office",
        commercial: "Commercial",
        government: "Govt. office",
      };
      const buildPhotonItems = (features) => {
        const items = [];
        for (const feature of features || []) {
          const props = feature?.properties || {};
          const coords = feature?.geometry?.coordinates || [];
          if (coords.length < 2) continue;
          const lng = Number(coords[0]);
          const lat = Number(coords[1]);
          if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
          if (lat < 8.0 || lat > 13.6 || lng < 76.0 || lng > 80.4) continue;
          if (props.countrycode && String(props.countrycode).toUpperCase() !== "IN") continue;
          if (isNonTnState(props.state)) continue;
          const name = String(
            props.name || props.street || props.district || props.city || props.county || "",
          ).trim();
          if (!name) continue;
          const rawParts = [
            props.district || props.locality || props.street,
            props.city || props.county || props.state,
          ];
          const uniqueParts = [];
          for (const part of rawParts) {
            const clean = String(part || "").trim();
            if (!clean || clean.toLowerCase() === name.toLowerCase()) continue;
            if (!uniqueParts.some((existing) => existing.toLowerCase() === clean.toLowerCase())) {
              uniqueParts.push(clean);
            }
          }
          const typeText = typeLabels[String(props.osm_value || "").toLowerCase()] || "";
          if (typeText && !name.toLowerCase().includes(typeText.toLowerCase())) {
            uniqueParts.unshift(typeText);
          }
          items.push({
            name,
            district: uniqueParts.join(" · ") || "Tamil Nadu",
            lat,
            lng,
            source: "photon",
            _tn: isTnState(props.state) ? 0 : 1,
          });
        }
        return items;
      };
      const mergeUnique = (primary, secondary) => {
        const seen = new Set();
        const merged = [];
        for (const item of [...primary, ...secondary]) {
          if (!item || !item.name) continue;
          const lat = Number(item.lat);
          const lng = Number(item.lng);
          if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
          const key = `${String(item.name).trim().toLowerCase()}|${lat.toFixed(2)}|${lng.toFixed(2)}`;
          if (seen.has(key)) continue;
          seen.add(key);
          const { _tn, ...clean } = item;
          merged.push({ ...clean, lat, lng });
        }
        return merged.slice(0, 10);
      };
      const fetchPhoton = (qText, limitNum) =>
        fetch(
          `https://photon.komoot.io/api/?q=${encodeURIComponent(qText)}&limit=${limitNum}&bbox=76.0,8.0,80.4,13.6`,
          { signal: controller.signal },
        )
          .then((response) => {
            if (!response.ok) throw new Error(`Photon HTTP ${response.status}`);
            return response.json();
          })
          .then((data) => buildPhotonItems(data?.features));

      let photonItems = [];
      let backendItems = [];
      let photonDone = false;
      let photonFallbackDone = true;
      let backendDone = false;

      const qLower = searchTerm.toLowerCase();
      const qWords = qLower.split(/\s+/).filter((w) => w.length >= 2);
      const localMatches = LOCAL_TN_POIS.filter((item) => {
        const haystack = [item.name, item.district, ...(item.aliases || [])].join(" ").toLowerCase();
        return haystack.includes(qLower) || (qWords.length > 1 && qWords.every((w) => haystack.includes(w)));
      }).map(({ aliases, ...clean }) => clean);

      const flush = () => {
        if (controller.signal.aborted) return;
        const sortedPhoton = [...photonItems].sort((a, b) => (a._tn ?? 1) - (b._tn ?? 1));
        const merged = mergeUnique([...localMatches, ...sortedPhoton], backendItems);
        setResults(merged);
        if ((photonDone && merged.length > 0) || (photonDone && photonFallbackDone && backendDone)) {
          setSearching(false);
        }
      };

      if (localMatches.length > 0) {
        flush();
      }

      fetchPhoton(searchTerm, 15)
        .then((primaryItems) => {
          photonItems = primaryItems;
          photonDone = true;
          if (
            primaryItems.length < 4 &&
            searchTerm.length >= 3 &&
            !searchTerm.toLowerCase().includes("tamil nadu") &&
            !controller.signal.aborted
          ) {
            photonFallbackDone = false;
            flush();
            return fetchPhoton(`${searchTerm} Tamil Nadu`, 12)
              .then((extraItems) => {
                photonItems = [...primaryItems, ...extraItems];
              })
              .catch((err) => {
                if (err?.name !== "AbortError") console.warn("Photon TN fallback error:", err);
              })
              .finally(() => {
                photonFallbackDone = true;
                flush();
              });
          }
          flush();
          return undefined;
        })
        .catch((err) => {
          if (err?.name !== "AbortError") console.warn("Photon search error:", err);
          photonItems = [];
          photonDone = true;
          photonFallbackDone = true;
          flush();
        });

      backendController = new AbortController();
      backendTimeoutId = window.setTimeout(() => {
        if (backendController) backendController.abort();
      }, 4000);

      fetch(`${API_BASE_URL}/api/locations/search?q=${encodeURIComponent(searchTerm)}`, {
        signal: backendController.signal,
      })
        .then((response) => {
          if (!response.ok) throw new Error(`Backend search HTTP ${response.status}`);
          return response.json();
        })
        .then((data) => {
          backendItems = Array.isArray(data?.results) ? data.results : [];
        })
        .catch((err) => {
          if (err?.name !== "AbortError") console.warn("Backend search error:", err);
          backendItems = [];
        })
        .finally(() => {
          if (backendTimeoutId) {
            window.clearTimeout(backendTimeoutId);
            backendTimeoutId = null;
          }
          backendDone = true;
          flush();
        });
    }, 260);

    return () => {
      window.clearTimeout(timeoutId);
      if (backendTimeoutId) window.clearTimeout(backendTimeoutId);
      controller.abort();
      if (backendController) backendController.abort();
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
      {open && (results.length > 0 || query.trim().length >= 2) && (
        <div className="location-suggestions" role="listbox">
          {results.length > 0 ? (
            results.map((result, index) => (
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
            ))
          ) : searching ? (
            <div className="location-suggestion-status" role="status">Searching Tamil Nadu places...</div>
          ) : (
            <div className="location-suggestion-status" role="status">Not listed on OpenStreetMap yet. Try a nearby area (e.g. Vannarpettai) or tap Use map location / GPS.</div>
          )}
        </div>
      )}
    </div>
  );
}

function MapBehavior({ location, scanEnabled, pickMode, onScan, onPick, onTap, routeCoordinates, panelOpen, mobileDrawerOpen, flyRequest, livePosition = null, followLive = false, followPaused = false, recenterTick = 0, onUserPan = null }) {
  const map = useMap();
  const prevLocationRef = useRef({ lat: location.lat, lng: location.lng });
  const prevRouteSigRef = useRef("");
  const initialLiveCenteredRef = useRef(false);

  useEffect(() => {
    const pause = () => onUserPan?.();
    const onTouchStart = (event) => {
      if (event.touches && event.touches.length >= 2) {
        onUserPan?.();
      }
    };
    const container = map.getContainer();
    map.on("dragstart", pause);
    container.addEventListener("wheel", pause, { passive: true });
    container.addEventListener("touchstart", onTouchStart, { passive: true });
    return () => {
      map.off("dragstart", pause);
      container.removeEventListener("wheel", pause);
      container.removeEventListener("touchstart", onTouchStart);
    };
  }, [map, onUserPan]);

  useEffect(() => {
    const prev = prevLocationRef.current;
    const changed = Math.abs(prev.lat - location.lat) > 0.00001 || Math.abs(prev.lng - location.lng) > 0.00001;
    prevLocationRef.current = { lat: location.lat, lng: location.lng };
    if (changed && !followLive) {
      map.flyTo([location.lat, location.lng], 15, { duration: 0.6 });
    }
  }, [map, location.lat, location.lng, followLive]);

  useEffect(() => {
    if (!followLive) {
      initialLiveCenteredRef.current = false;
      return;
    }
    if (followPaused || !livePosition) return;
    if (!initialLiveCenteredRef.current) {
      initialLiveCenteredRef.current = true;
      map.setView([livePosition.lat, livePosition.lng], Math.max(map.getZoom(), 15), { animate: true });
    } else {
      map.panTo([livePosition.lat, livePosition.lng], { animate: true, duration: 0.35 });
    }
  }, [map, followLive, followPaused, livePosition, recenterTick]);

  useEffect(() => {
    if (flyRequest > 0) {
      map.flyTo([location.lat, location.lng], 16, { duration: 0.7 });
    }
  }, [map, flyRequest, location.lat, location.lng]);

  useEffect(() => {
    const resizeMap = () => {
      window.requestAnimationFrame(() => {
        map.invalidateSize({ pan: false });
      });
    };
    resizeMap();
    const timeoutId = window.setTimeout(resizeMap, 320);
    window.addEventListener("resize", resizeMap);
    window.addEventListener("orientationchange", resizeMap);
    return () => {
      window.clearTimeout(timeoutId);
      window.removeEventListener("resize", resizeMap);
      window.removeEventListener("orientationchange", resizeMap);
    };
  }, [map, panelOpen, mobileDrawerOpen]);

  useEffect(() => {
    if (routeCoordinates.length > 1 && !followLive) {
      const firstPt = routeCoordinates[0];
      const lastPt = routeCoordinates[routeCoordinates.length - 1];
      const sig = `${routeCoordinates.length}:${firstPt[0].toFixed(4)},${firstPt[1].toFixed(4)}:${lastPt[0].toFixed(4)},${lastPt[1].toFixed(4)}`;
      if (sig !== prevRouteSigRef.current) {
        prevRouteSigRef.current = sig;
        map.fitBounds(routeCoordinates, { padding: [68, 68], maxZoom: 14, animate: true });
      }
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
        onTap(point);
      } else {
        onTap(point);
      }
    },
  });

  return null;
}

function RiskZones({ zones, onZoneClick, rainfall = 0, showLow = false }) {
  if (!zones.length) return null;
  const visibleZones = showLow || rainfall > 0
    ? zones
    : zones.filter((zone) => zone.risk_level !== "LOW");
  if (!visibleZones.length) return null;
  return (
    <>
      {visibleZones.map((zone) => {
        const color = riskColors[zone.risk_level] || riskColors.LOW;
        return (
          <Circle
            key={`${zone.name}-${zone.lat}-${zone.lng}`}
            center={[zone.lat, zone.lng]}
            radius={130}
            bubblingMouseEvents={false}
            eventHandlers={{ click: () => onZoneClick?.(zone) }}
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
                  <span>Elevation<strong>{zone.elevation_m == null ? "\u2014" : `${zone.elevation_m} m`}</strong></span>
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
        <div><h2>Rain test slider</h2><p>{rainfall === 0 ? "0 mm = dry baseline (no simulation)" : `Testing ${rainfall} mm rain (demo only)`}</p></div>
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

const TRAVEL_MODES = [
  { id: "car", label: "Car", labelTa: "\u0B95\u0BBE\u0BB0\u0BCD", gmap: "driving", speedKmh: null, cautionCm: 15, avoidCm: 25, icon: Car },
  { id: "bike", label: "Bike", labelTa: "\u0BAA\u0BC8\u0B95\u0BCD", gmap: "driving", speedKmh: 28, cautionCm: 8, avoidCm: 15, icon: Bike },
  { id: "walk", label: "Walk", labelTa: "\u0BA8\u0B9F\u0BC8", gmap: "walking", speedKmh: 4.5, cautionCm: 10, avoidCm: 25, icon: Footprints },
];

function estimateModeDuration(route, modeId) {
  if (!route) return 0;
  const distKm = Number(route.distance_km) || 0;
  const driveMin = Number(route.duration_min) || 0;
  if (modeId === "car") return driveMin;
  if (modeId === "bike") return Number(Math.max(driveMin, (distKm / 28) * 60).toFixed(1));
  return Number(((distKm / 4.5) * 60).toFixed(1));
}

function getModeSafetyNote(depthCm, mode, reportCount) {
  const depth = Number(depthCm) || 0;
  if (depth >= mode.avoidCm) {
    return mode.id === "bike"
      ? "Avoid on two-wheeler \u2014 deep water"
      : mode.id === "walk"
        ? "Avoid walking \u2014 deep water"
        : "Avoid route \u2014 stall risk";
  }
  if (depth >= mode.cautionCm) {
    return mode.id === "bike"
      ? "Caution: slippery / exhaust risk"
      : mode.id === "walk"
        ? "Caution: ankle-deep water"
        : "Caution: slow through water";
  }
  if (reportCount > 0) {
    return `${reportCount} active report${reportCount > 1 ? "s" : ""} near this road`;
  }
  return "";
}

function getNextHoursTrend(forecast, hours = 6) {
  if (!Array.isArray(forecast) || !forecast.length) {
    return { items: [], next3Mm: 0, next6Mm: 0, peakMm: 0, trend: "dry" };
  }
  const nowMs = Date.now();
  const parsed = forecast
    .map((pt) => {
      const raw = String(pt?.time || "");
      const hasTz = /Z|[+-]\d\d:\d\d$/.test(raw);
      const ts = Date.parse(raw && !hasTz ? `${raw}+05:30` : raw);
      const rainMm = pt?.rain_mm == null ? 0 : Math.max(0, Number(pt.rain_mm) || 0);
      return { time: raw, ts, rainMm };
    })
    .filter((item) => Number.isFinite(item.ts) && item.ts >= nowMs - 30 * 60 * 1000)
    .slice(0, hours);

  if (!parsed.length) {
    return { items: [], next3Mm: 0, next6Mm: 0, peakMm: 0, trend: "dry" };
  }

  const fmt = new Intl.DateTimeFormat("en-IN", {
    hour: "numeric",
    hour12: true,
    timeZone: "Asia/Kolkata",
  });
  const items = parsed.map((item) => ({
    ...item,
    label: fmt.format(new Date(item.ts)).replace(" ", "").toLowerCase(),
  }));

  const first3 = items.slice(0, 3);
  const last3 = items.slice(3, 6);
  const next3Mm = first3.reduce((sum, x) => sum + x.rainMm, 0);
  const late3Mm = last3.reduce((sum, x) => sum + x.rainMm, 0);
  const next6Mm = next3Mm + late3Mm;
  const peakMm = Math.max(...items.map((x) => x.rainMm), 0);

  let trend = "dry";
  if (peakMm >= 0.2) {
    if (late3Mm > next3Mm + 0.5) trend = "rising";
    else if (next3Mm > late3Mm + 0.5) trend = "clearing";
    else trend = "steady";
  }

  return { items, next3Mm, next6Mm, peakMm, trend };
}

function buildGoogleMapsUrl(start, end, modeId) {
  const mode = TRAVEL_MODES.find((m) => m.id === modeId) || TRAVEL_MODES[0];
  const origin = `${Number(start.lat).toFixed(6)},${Number(start.lng).toFixed(6)}`;
  const dest = `${Number(end.lat).toFixed(6)},${Number(end.lng).toFixed(6)}`;
  return `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(origin)}&destination=${encodeURIComponent(dest)}&travelmode=${mode.gmap}`;
}

const CENTER_CATEGORIES = [
  { id: "all", label: "All" },
  { id: "shelter", label: "Shelter" },
  { id: "food", label: "Food" },
  { id: "medical", label: "Medical" },
  { id: "water", label: "Water" },
];

const CENTER_MARKER_COLORS = {
  shelter: "#38bdf8",
  food: "#f59e0b",
  medical: "#ef4444",
  water: "#06b6d4",
};

function makeCenterIcon(category) {
  const color = CENTER_MARKER_COLORS[category] || "#38bdf8";
  const letter = category === "shelter" ? "S" : category === "food" ? "F" : category === "medical" ? "+" : "W";
  return L.divIcon({
    className: "center-map-pin-wrap",
    html: `<span class="center-map-pin" style="background:${color}">${letter}</span>`,
    iconSize: [24, 24],
    iconAnchor: [12, 12],
  });
}

function formatDistanceLabel(distM) {
  const m = Number(distM) || 0;
  return m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${m} m`;
}

function App() {
  const [backendStatus, setBackendStatus] = useState("checking");
  const [showSplash, setShowSplash] = useState(true);
  const [statusPopoverOpen, setStatusPopoverOpen] = useState(false);
  const [statusStripVisible, setStatusStripVisible] = useState(true);
  const [mapStyle, setMapStyle] = useState("street");
  const [theme, setTheme] = useState("light");
  const [flyRequest, setFlyRequest] = useState(0);
  const [rainfall, setRainfall] = useState(0);
  const [activeTool, setActiveTool] = useState("flood");
  const [panelOpen, setPanelOpen] = useState(true);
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
  const [selectedRouteIdx, setSelectedRouteIdx] = useState(0);
  const [travelMode, setTravelMode] = useState("car");
  const [livePosition, setLivePosition] = useState(null);
  const [isLiveTracking, setIsLiveTracking] = useState(false);
  const [centerCategory, setCenterCategory] = useState("all");
  const [centersData, setCentersData] = useState({ centers: [], summary: { total: 0 }, overpass_available: true });
  const [centersStatus, setCentersStatus] = useState("idle");
  const [centerRevision, setCenterRevision] = useState(0);
  const [centerBusyId, setCenterBusyId] = useState("");
  const [showAddCenter, setShowAddCenter] = useState(false);
  const [newCenter, setNewCenter] = useState({ name: "", category: "food", phone: "", address: "", notes: "" });
  const [addCenterStatus, setAddCenterStatus] = useState("");
  const [staffToken, setStaffToken] = useState(() => {
    try { return window.localStorage.getItem("geodrain-staff-token") || ""; } catch { return ""; }
  });
  const [staffRole, setStaffRole] = useState(() => {
    try { return window.localStorage.getItem("geodrain-staff-role") || ""; } catch { return ""; }
  });
  const [staffPin, setStaffPin] = useState("");
  const [staffError, setStaffError] = useState("");
  const [staffBusy, setStaffBusy] = useState(false);
  const [staffFilter, setStaffFilter] = useState("ALL");
  const [staffTickets, setStaffTickets] = useState([]);
  const [staffTicketBusyId, setStaffTicketBusyId] = useState("");
  const [staffWorkerDraft, setStaffWorkerDraft] = useState({});
  const [staffNoteDraft, setStaffNoteDraft] = useState({});
  const [staffMyTasksOnly, setStaffMyTasksOnly] = useState(false);
  const [staffWorkerFilterName, setStaffWorkerFilterName] = useState("");
  const [moreSubpage, setMoreSubpage] = useState(() =>
    typeof window !== "undefined" && window.location.hash === "#staff" ? "staff" : ""
  );
  const [liveFollowPaused, setLiveFollowPaused] = useState(false);
  const [liveRecenterTick, setLiveRecenterTick] = useState(0);
  const gpsWatchRef = useRef(null);
  const lastLivePosRef = useRef(null);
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
  const [welcomeCard, setWelcomeCard] = useState(() => readLocalValue("geodrain-welcome-seen", false) ? 0 : 1);
  const [gpsStatus, setGpsStatus] = useState("idle");
  const [gpsMessage, setGpsMessage] = useState("");
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [language, setLanguage] = useState(() => window.localStorage.getItem("geodrain-language") === "ta" ? "ta" : "en");
  const [savedPlaces, setSavedPlaces] = useState(() => {
    const raw = readLocalValue("geodrain-commute-places", {});
    const cleaned = {};
    if (raw?.home && !String(raw.home.name || "").includes("Avadi / Vel Tech")) cleaned.home = raw.home;
    if (raw?.work && !String(raw.work.name || "").includes("Avadi / Vel Tech")) cleaned.work = raw.work;
    return cleaned;
  });
  const [editingCommutePlace, setEditingCommutePlace] = useState("");
  const [civicPoints, setCivicPoints] = useState(() => Number(readLocalValue("geodrain-civic-points", 0)) || 0);
  const [communityPulses, setCommunityPulses] = useState(() => readLocalValue("geodrain-community-pulses", {}));
  const [placeCard, setPlaceCard] = useState(null);
  const [placeRouteOrigin, setPlaceRouteOrigin] = useState(DEFAULT_LOCATION);
  const [heavyRainTest, setHeavyRainTest] = useState(false);
  const [demoMode, setDemoMode] = useState(false);
  const liveRainfallMm = (() => {
    if (!weather || weatherStatus !== "live") return 0;
    const rain = Number(weather?.rain_mm ?? 0);
    const precip = Number(weather?.precipitation_mm ?? 0);
    const value = Math.max(Number.isFinite(rain) ? rain : 0, Number.isFinite(precip) ? precip : 0);
    return value >= 0 ? Math.min(200, Math.round(value)) : 0;
  })();

  useEffect(() => {
    if (!demoMode) {
      if (heavyRainTest) setHeavyRainTest(false);
      if (demoStep > 0) setDemoStep(0);
      setRainfall(liveRainfallMm);
    }
  }, [demoMode, liveRainfallMm, heavyRainTest, demoStep]);
  const [mapHintVisible, setMapHintVisible] = useState(() => readLocalValue("geodrain-map-hint-dismissed", false) !== true);

  useEffect(() => {
    const splashTimer = window.setTimeout(() => setShowSplash(false), 900);
    return () => window.clearTimeout(splashTimer);
  }, []);

  useEffect(() => {
    if (backendStatus === "connected") {
      setStatusStripVisible(true);
      const timeoutId = window.setTimeout(() => setStatusStripVisible(false), 2000);
      return () => window.clearTimeout(timeoutId);
    }
    setStatusStripVisible(true);
  }, [backendStatus]);

  useEffect(() => {
    const controller = new AbortController();
    fetch(`${API_BASE_URL}/api/health`, { signal: controller.signal })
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
    loadLiveWeatherWithFallback(selectedLocation.lat, selectedLocation.lng, controller.signal)
      .then((data) => {
        setWeather(data);
        setWeatherStatus(data?.weather_status === "LIVE" ? "live" : "offline");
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
      fetch(`${API_BASE_URL}/api/flood/scan?${query}`, { signal: controller.signal })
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
      fetch(`${API_BASE_URL}/api/route/safe?${query}`, { signal: controller.signal })
        .then((response) => {
          if (!response.ok) throw new Error("Route search failed");
          return response.json();
        })
        .then((data) => {
          setRouteData(data);
          setSelectedRouteIdx(0);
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
  }, [activeTool, routeStart, routeEnd, rainfall, reportRevision]);

  useEffect(() => {
    if (activeTool !== "planner") return undefined;
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => {
      setPlannerStatus("loading");
      setPlannerError("");
      fetch(`${API_BASE_URL}/api/planner/simulate`, {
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

  useEffect(() => {
    const onHashChange = () => {
      if (window.location.hash === "#staff") {
        setActiveTool("more");
        setMoreSubpage("staff");
        setMobileDrawerOpen(true);
      } else if (moreSubpage === "staff") {
        setMoreSubpage("");
      }
    };
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, [moreSubpage]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (activeTool === "more" && moreSubpage === "staff") {
      if (window.location.hash !== "#staff") window.history.replaceState(null, "", "#staff");
    } else if (window.location.hash === "#staff") {
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
    }
  }, [activeTool, moreSubpage]);

  useEffect(() => {
    if (!staffToken || activeTool !== "more") return;
    fetchStaffTickets(staffFilter, staffToken);
  }, [activeTool, staffToken, staffFilter, reportRevision]);

  useEffect(() => {
    if (activeTool !== "food") return undefined;
    const target = livePosition || selectedLocation;
    if (!target) return undefined;
    const controller = new AbortController();
    setCentersStatus("loading");
    const params = new URLSearchParams({
      lat: String(target.lat),
      lng: String(target.lng),
      radius_m: "3000",
      category: centerCategory,
    });
    fetch(`${API_BASE_URL}/api/centers/nearby?${params}`, { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error("Centers fetch failed"))))
      .then((data) => {
        setCentersData(data);
        setCentersStatus("ready");
      })
      .catch((err) => {
        if (err.name !== "AbortError") setCentersStatus("offline");
      });
    return () => controller.abort();
  }, [activeTool, selectedLocation.lat, selectedLocation.lng, livePosition?.lat, livePosition?.lng, centerCategory, centerRevision]);

  useEffect(() => {
    if (!gpsMessage) return undefined;
    const ms = gpsStatus === "error" ? 4500 : 2800;
    const timer = window.setTimeout(() => setGpsMessage(""), ms);
    return () => window.clearTimeout(timer);
  }, [gpsMessage, gpsStatus]);

  useEffect(() => () => {
    if (gpsWatchRef.current != null && navigator.geolocation) {
      navigator.geolocation.clearWatch(gpsWatchRef.current);
      gpsWatchRef.current = null;
    }
  }, []);

  useEffect(() => {
    document.documentElement.lang = language;
    window.localStorage.setItem("geodrain-language", language);
  }, [language]);

  useEffect(() => {
    const themeColor = document.querySelector('meta[name="theme-color"]');
    themeColor?.setAttribute("content", theme === "dark" ? "#0b1220" : "#f6f8f6");
  }, [theme]);

  useEffect(() => {
    window.localStorage.setItem("geodrain-commute-places", JSON.stringify(savedPlaces));
  }, [savedPlaces]);

  useEffect(() => {
    window.localStorage.setItem("geodrain-civic-points", String(civicPoints));
  }, [civicPoints]);

  useEffect(() => {
    window.localStorage.setItem("geodrain-community-pulses", JSON.stringify(communityPulses));
  }, [communityPulses]);

  useEffect(() => {
    if (!placeCard?.needsScan || !prediction?.zones?.length) return;
    if (Math.abs(Number(prediction.lat) - placeCard.lat) > 0.0001 || Math.abs(Number(prediction.lng) - placeCard.lng) > 0.0001) return;
    const nearest = prediction.zones.reduce((best, zone) => {
      const currentDistance = distanceMeters(placeCard, zone);
      const bestDistance = best ? distanceMeters(placeCard, best) : Infinity;
      return currentDistance < bestDistance ? zone : best;
    }, null);
    setPlaceCard((current) => current?.pointKey === placeCard.pointKey
      ? { ...current, ...nearest, name: nearest?.name || current.name, lat: current.lat, lng: current.lng, needsScan: false }
      : current);
  }, [prediction, placeCard]);

  function selectLocation(location, preserveRouteOrigin = false, skipFly = false) {
    if (!preserveRouteOrigin) setPlaceRouteOrigin(location);
    setSelectedLocation(location);
    if (!skipFly) setFlyRequest((count) => count + 1);
    setReportLocation(location);
    setScanEnabled(false);
    setPickMode(null);
  }

  function formatReversePlace(payload, point) {
    const address = payload?.address || {};
    const pick = (...keys) => {
      for (const k of keys) {
        const val = String(address[k] || "").trim();
        if (val) return val;
      }
      return "";
    };
    const locality = pick(
      "village", "town", "suburb", "hamlet", "neighbourhood",
      "quarter", "municipality", "city_district", "city", "locality", "isolated_dwelling"
    );
    const road = pick("road", "pedestrian");
    const county = pick("county");
    let district = pick("state_district", "county", "city_district", "city") || "Tamil Nadu";
    district = district.replace(/\s+district$/i, "").trim();
    const skip = new Set(["india", "tamil nadu", "tamilnadu", "\u0BA4\u0BAE\u0BBF\u0BB4\u0BCD\u0BA8\u0BBE\u0B9F\u0BC1", "unknown"]);
    const displayParts = String(payload?.display_name || "")
      .split(",")
      .map((s) => s.trim())
      .filter((s) => s && !/^\d+$/.test(s.replace(/\s+/g, "")) && !skip.has(s.toLowerCase()));
    let name = "";
    if (locality) {
      name = district && district.toLowerCase() !== locality.toLowerCase()
        ? `${locality}, ${district}`
        : locality;
    } else if (county) {
      name = district && district.toLowerCase() !== county.toLowerCase()
        ? `${county}, ${district}`
        : county;
    } else if (road) {
      name = district && district.toLowerCase() !== road.toLowerCase()
        ? `${road}, ${district}`
        : road;
    } else if (displayParts.length > 0) {
      name = displayParts.length > 1 && displayParts[1].toLowerCase() !== displayParts[0].toLowerCase()
        ? `${displayParts[0]}, ${displayParts[1]}`
        : displayParts[0];
    } else {
      const pName = String(payload?.name || "").trim();
      if (pName && !skip.has(pName.toLowerCase())) name = pName;
    }
    if (!name) return null;
    return { name, district: district || "Tamil Nadu", lat: point.lat, lng: point.lng };
  }

  function resolvePlaceName(point, pointKey = "") {
    const applyResolved = (resolved) => {
      setSelectedLocation((current) => distanceMeters(current, point) < 30 ? { ...current, ...resolved } : current);
      setReportLocation((current) => distanceMeters(current, point) < 30 ? { ...current, ...resolved } : current);
      setRouteStart((current) => distanceMeters(current, point) < 30 ? { ...current, ...resolved } : current);
      setRouteEnd((current) => distanceMeters(current, point) < 30 ? { ...current, ...resolved } : current);
      setSavedPlaces((current) => Object.fromEntries(
        Object.entries(current).map(([key, saved]) => [
          key,
          saved && distanceMeters(saved, point) < 30 ? { ...saved, ...resolved } : saved,
        ]),
      ));
      if (pointKey) {
        setPlaceCard((current) => current?.pointKey === pointKey
          ? { ...current, name: resolved.name, district: resolved.district, needsScan: false }
          : current);
      }
    };
    const isGenericName = (n) => {
      const s = String(n || "").trim().toLowerCase();
      return !s || s === "tamil nadu location" || s.startsWith("finding nearby") || s.startsWith("near ");
    };
    const directNominatimFallback = () =>
      fetch(
        `https://nominatim.openstreetmap.org/reverse?lat=${encodeURIComponent(point.lat.toFixed(6))}&lon=${encodeURIComponent(point.lng.toFixed(6))}&format=jsonv2&addressdetails=1&zoom=16&accept-language=en`,
      )
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => (data ? formatReversePlace(data, point) : null))
        .catch(() => null);

    const params = new URLSearchParams({ lat: String(point.lat), lng: String(point.lng) });
    fetch(`${API_BASE_URL}/api/locations/reverse?${params}`)
      .then((response) => (response.ok ? response.json() : null))
      .catch(() => null)
      .then(async (result) => {
        if (result && !isGenericName(result.name)) {
          applyResolved({
            name: result.name,
            district: result.district || "Tamil Nadu",
            lat: point.lat,
            lng: point.lng,
          });
          return;
        }
        const direct = await directNominatimFallback();
        if (direct) {
          applyResolved(direct);
          return;
        }
        const fallbackName = result?.name && result.name !== "Tamil Nadu location"
          ? result.name
          : result?.district && result.district !== "Tamil Nadu"
            ? result.district
            : `Area (${Number(point.lat).toFixed(3)}\u00B0N, ${Number(point.lng).toFixed(3)}\u00B0E)`;
        applyResolved({
          name: fallbackName,
          district: result?.district || "Tamil Nadu",
          lat: point.lat,
          lng: point.lng,
        });
      });
  }

  function savePreferredPlace(key) {
    setEditingCommutePlace(key);
  }

  function usePreferredPlace(key) {
    const saved = savedPlaces[key];
    if (saved) {
      selectLocation(saved);
      setPlaceCard(null);
      return;
    }
    setEditingCommutePlace(key);
  }

  function awardCivicPoints(amount) {
    setCivicPoints((points) => points + amount);
  }

  function getPulseKey(place) {
    return `${Number(place.lat).toFixed(3)},${Number(place.lng).toFixed(3)}`;
  }

  function registerCommunityPulse(kind) {
    if (!placeCard) return;
    const key = getPulseKey(placeCard);
    setCommunityPulses((current) => ({
      ...current,
      [key]: {
        ...(current[key] || { clear: 0, water: 0 }),
        [kind]: (current[key]?.[kind] || 0) + 1,
        last_reported: kind,
        updated_at: new Date().toISOString(),
      },
    }));
    awardCivicPoints(10);
  }

  function makePlaceCard(place, needsScan = false) {
    const pointKey = `${Number(place.lat).toFixed(5)},${Number(place.lng).toFixed(5)}`;
    setPlaceCard({
      name: place.name || `Road point ${Number(place.lat).toFixed(4)}, ${Number(place.lng).toFixed(4)}`,
      lat: Number(place.lat),
      lng: Number(place.lng),
      district: place.district || selectedLocation.district || "Tamil Nadu",
      elevation_m: place.elevation_m ?? null,
      flood_risk_score: place.flood_risk_score ?? null,
      risk_level: place.risk_level ?? null,
      estimated_water_depth_cm: place.estimated_water_depth_cm ?? null,
      pointKey,
      needsScan,
    });
  }

  function handleMapTap(point) {
    const nearestZone = zones.reduce((best, zone) => {
      const zoneDistance = distanceMeters(point, zone);
      const bestDistance = best ? distanceMeters(point, best) : Infinity;
      return zoneDistance < bestDistance ? zone : best;
    }, null);
    const pointName = nearestZone && distanceMeters(point, nearestZone) <= 180
      ? nearestZone.name
      : "Finding nearby place…";
    const location = {
      name: pointName,
      district: selectedLocation.district || "Tamil Nadu",
      lat: point.lat,
      lng: point.lng,
    };
    const pointKey = `${Number(point.lat).toFixed(5)},${Number(point.lng).toFixed(5)}`;
    makePlaceCard({ ...nearestZone, ...location }, !nearestZone || distanceMeters(point, nearestZone) > 180);
    selectLocation(location, false, true);
    resolvePlaceName(point, pointKey);
    setMobileDrawerOpen(false);
  }

  function handleZoneSelect(zone, skipFly = false) {
    const location = {
      name: zone.name,
      district: selectedLocation.district || "Tamil Nadu",
      lat: zone.lat,
      lng: zone.lng,
    };
    setPlaceRouteOrigin(selectedLocation);
    makePlaceCard({ ...zone, ...location });
    setSelectedLocation(location);
    if (!skipFly) setFlyRequest((count) => count + 1);
    setReportLocation(location);
    setMobileDrawerOpen(false);
  }

  function startSafeRouteToPlace() {
    if (!placeCard) return;
    setRouteStart(placeRouteOrigin || selectedLocation);
    setRouteEnd({
      name: placeCard.name,
      district: placeCard.district,
      lat: placeCard.lat,
      lng: placeCard.lng,
    });
    setActiveTool("route");
    setPanelOpen(true);
    setMobileDrawerOpen(true);
    setPlaceCard(null);
  }

  function reportWaterAtPlace() {
    if (!placeCard) return;
    const location = {
      name: placeCard.name,
      district: placeCard.district,
      lat: placeCard.lat,
      lng: placeCard.lng,
    };
    setReportLocation(location);
    setSelectedLocation(location);
    setFlyRequest((count) => count + 1);
    setActiveTool("report");
    setReportTab("citizen");
    setPickMode(null);
    setPanelOpen(true);
    setMobileDrawerOpen(true);
    setPlaceCard(null);
  }

  function shareAlert(place = placeCard, route = null) {
    if (!place) return;
    const depth = route?.safe_route?.max_water_depth_cm ?? place.estimated_water_depth_cm;
    const safety = depth == null
      ? "Flood conditions are being checked."
      : depth >= 15
        ? `Flooded — avoid; estimated water depth ${depth} cm.`
        : depth > 0
          ? `Caution: estimated water depth ${depth} cm.`
          : "Road appears dry based on the latest estimate.";
    const message = [
      `GeoDrain AI alert: ${place.name}, Tamil Nadu.`,
      `${rainfall} mm rainfall scenario. ${safety}`,
      route?.safe_route ? `Suggested safe route: ${route.safe_route.distance_km} km, estimated depth ${route.safe_route.max_water_depth_cm} cm.` : "",
      `${window.location.origin}/?lat=${place.lat}&lng=${place.lng}`,
    ].filter(Boolean).join(" ");
    const whatsappUrl = `https://wa.me/?text=${encodeURIComponent(message)}`;
    const opened = window.open(whatsappUrl, "_blank", "noopener,noreferrer");
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(message).then(() => {
        if (!opened) setGpsMessage("Alert copied. Paste it into WhatsApp to share.");
      }).catch(() => {
        if (!opened) window.location.href = `whatsapp://send?text=${encodeURIComponent(message)}`;
      });
      return;
    }
    if (!opened) window.location.href = `whatsapp://send?text=${encodeURIComponent(message)}`;
  }

  function toggleRainTest() {
    if (heavyRainTest) {
      setRainfall(Math.max(0, Math.round(Number(weather?.rain_mm) || 0)));
      setHeavyRainTest(false);
    } else {
      setRainfall(150);
      setHeavyRainTest(true);
    }
  }

  function runDailyShortcut(shortcut) {
    if (shortcut === "flood") {
      setActiveTool("flood");
      setPanelOpen(true);
      setMobileDrawerOpen(true);
    } else if (shortcut === "safe-route") {
      const startPoint = savedPlaces.home || selectedLocation;
      const distToChennaiCentral = distanceMeters(startPoint, QUICK_LOCATIONS[1]);
      const useChennaiCentral = distToChennaiCentral > 1500 && distToChennaiCentral < 25000;
      setRouteStart(startPoint);
      setRouteEnd(
        savedPlaces.work ||
          (useChennaiCentral
            ? QUICK_LOCATIONS[1]
            : {
                name: `${startPoint.district || "Local"} City Point`,
                district: startPoint.district || "Tamil Nadu",
                lat: Number((startPoint.lat + 0.018).toFixed(5)),
                lng: Number((startPoint.lng + 0.015).toFixed(5)),
              }),
      );
      setActiveTool("route");
      setPanelOpen(true);
      setMobileDrawerOpen(true);
    } else if (shortcut === "report") {
      if (placeCard) reportWaterAtPlace();
      else {
        setReportLocation(selectedLocation);
        setActiveTool("report");
        setReportTab("citizen");
        setPanelOpen(true);
        setMobileDrawerOpen(true);
      }
    } else if (shortcut === "fix") {
      setActiveTool("planner");
      setPanelOpen(true);
      setMobileDrawerOpen(true);
    }
  }

  function useMyGps(saveAs = "") {
    if (!navigator.geolocation) {
      setGpsStatus("error");
      setGpsMessage("Location is not available in this browser.");
      return;
    }
    setGpsStatus("loading");
    setGpsMessage("");
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        if (coords.latitude < 8 || coords.latitude > 14 || coords.longitude < 76 || coords.longitude > 81.5) {
          setGpsStatus("error");
          setGpsMessage("Current map coverage is focused on Tamil Nadu.");
          return;
        }
        setLivePosition({
          lat: coords.latitude,
          lng: coords.longitude,
          accuracy: Math.max(15, Math.min(250, Math.round(coords.accuracy || 25))),
        });
        const location = {
          name: saveAs === "routeStart" ? "My Live Location" : "Finding nearby place…",
          district: "Current position",
          lat: coords.latitude,
          lng: coords.longitude,
        };
        if (saveAs === "routeStart") {
          setRouteStart(location);
          setSelectedRouteIdx(0);
          setPickMode(null);
          setGpsStatus("ready");
          setGpsMessage("Start set to your live location.");
        } else {
          selectLocation(location, false, false);
          if (saveAs) {
            setSavedPlaces((current) => ({ ...current, [saveAs]: location }));
            setEditingCommutePlace("");
          }
          setGpsStatus("ready");
          setGpsMessage("Map centered on your location.");
        }
        resolvePlaceName({ lat: coords.latitude, lng: coords.longitude });
      },
      (error) => {
        setGpsStatus("error");
        setGpsMessage(
          error.code === error.PERMISSION_DENIED
            ? "Location permission was denied. Enable location access to continue."
            : error.code === error.TIMEOUT
              ? "Location timed out. Try again in an open area."
              : "Could not get your location. Try again.",
        );
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 },
    );
  }

  function stopLiveTracking() {
    if (gpsWatchRef.current != null && navigator.geolocation) {
      navigator.geolocation.clearWatch(gpsWatchRef.current);
      gpsWatchRef.current = null;
    }
    lastLivePosRef.current = null;
    setLiveFollowPaused(false);
    setIsLiveTracking(false);
  }

  function handleUserPanMap() {
    if (isLiveTracking) {
      setLiveFollowPaused(true);
    }
  }

  function recenterLiveMap() {
    setLiveFollowPaused(false);
    setLiveRecenterTick((count) => count + 1);
  }

  function toggleLiveTracking() {
    if (isLiveTracking) {
      stopLiveTracking();
      setGpsStatus("ready");
      setGpsMessage("Live tracking stopped.");
      return;
    }
    if (!navigator.geolocation) {
      setGpsStatus("error");
      setGpsMessage("Location is not available in this browser.");
      return;
    }
    let setInitialOrigin = false;
    lastLivePosRef.current = null;
    setLiveFollowPaused(false);
    setGpsStatus("loading");
    setIsLiveTracking(true);
    setActiveTool("route");
    setPickMode(null);
    setMobileDrawerOpen(true);
    gpsWatchRef.current = navigator.geolocation.watchPosition(
      ({ coords }) => {
        if (coords.latitude < 8 || coords.latitude > 14 || coords.longitude < 76 || coords.longitude > 81.5) {
          stopLiveTracking();
          setGpsStatus("error");
          setGpsMessage("Current map coverage is focused on Tamil Nadu.");
          return;
        }
        const pt = {
          lat: coords.latitude,
          lng: coords.longitude,
          accuracy: Math.max(15, Math.min(250, Math.round(coords.accuracy || 25))),
        };
        const prevPt = lastLivePosRef.current;
        if (prevPt) {
          const movedM = distanceMeters(prevPt, pt);
          const accImproved = (prevPt.accuracy || 999) - (pt.accuracy || 999) > 20;
          if (movedM < 8 && !accImproved) {
            return;
          }
        }
        lastLivePosRef.current = pt;
        setLivePosition(pt);
        setGpsStatus("ready");
        if (!setInitialOrigin) {
          setInitialOrigin = true;
          setRouteStart({
            name: "My Live Location",
            district: "Current position",
            lat: pt.lat,
            lng: pt.lng,
          });
          setSelectedRouteIdx(0);
          resolvePlaceName({ lat: pt.lat, lng: pt.lng });
          setGpsMessage("Live tracking started.");
        }
      },
      (error) => {
        stopLiveTracking();
        setGpsStatus("error");
        setGpsMessage(
          error.code === error.PERMISSION_DENIED
            ? "Allow location permission to start live tracking."
            : "Could not read live GPS signal. Try again.",
        );
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 4000 },
    );
  }

  function fetchWeather() {
    setWeatherStatus("loading");
    loadLiveWeatherWithFallback(selectedLocation.lat, selectedLocation.lng)
      .then((data) => {
        setWeather(data);
        setWeatherStatus(data?.weather_status === "LIVE" ? "live" : "offline");
      })
      .catch(() => {
        setWeather(null);
        setWeatherStatus("offline");
      });
  }

  function handleMapScan(location) {
    selectLocation(location, false, true);
  }

  async function updateCenterStatus(center, nextStatus) {
    setCenterBusyId(center.id);
    try {
      const isSavedDb = Boolean(center.db_id);
      const url = isSavedDb
        ? `${API_BASE_URL}/api/centers/${encodeURIComponent(center.db_id)}`
        : `${API_BASE_URL}/api/centers/status`;
      const body = isSavedDb
        ? { status: nextStatus }
        : {
            osm_ref: center.osm_ref,
            name: center.name,
            category: center.category,
            lat: center.lat,
            lng: center.lng,
            address: center.address || "",
            phone: center.phone || "",
            opening_hours: center.opening_hours || "",
            status: nextStatus,
            notes: center.notes || "",
          };
      const res = await fetch(url, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) throw new Error("Update failed");
      setCenterRevision((n) => n + 1);
      setGpsStatus("ready");
      setGpsMessage(`Marked ${center.name} as ${nextStatus}.`);
    } catch {
      setGpsStatus("error");
      setGpsMessage("Could not update center status.");
    } finally {
      setCenterBusyId("");
    }
  }

  async function submitNewCenter(event) {
    event.preventDefault();
    if (!newCenter.name.trim()) {
      setAddCenterStatus("Enter a center name.");
      return;
    }
    const target = livePosition || selectedLocation;
    setAddCenterStatus("saving");
    try {
      const res = await fetch(`${API_BASE_URL}/api/centers`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: newCenter.name.trim(),
          category: newCenter.category,
          lat: target.lat,
          lng: target.lng,
          phone: newCenter.phone.trim(),
          address: newCenter.address.trim(),
          notes: newCenter.notes.trim(),
          status: "OPEN",
        }),
      });
      if (!res.ok) throw new Error("Save failed");
      setNewCenter({ name: "", category: "food", phone: "", address: "", notes: "" });
      setShowAddCenter(false);
      setAddCenterStatus("");
      setCenterRevision((n) => n + 1);
      setGpsStatus("ready");
      setGpsMessage("Center added.");
    } catch {
      setAddCenterStatus("Could not save center. Check connection.");
    }
  }

  function routeToCenter(center) {
    if (livePosition) {
      setRouteStart({
        name: "My Live Location",
        district: "Current position",
        lat: livePosition.lat,
        lng: livePosition.lng,
      });
    } else {
      setRouteStart(selectedLocation);
    }
    setRouteEnd({
      name: center.name,
      district: center.address || center.sublabel || "Tamil Nadu",
      lat: center.lat,
      lng: center.lng,
    });
    setSelectedRouteIdx(0);
    setActiveTool("route");
    setMobileDrawerOpen(true);
  }

  async function fetchStaffTickets(filter = staffFilter, token = staffToken) {
    if (!token) return;
    try {
      const params = new URLSearchParams({ status: filter });
      const res = await fetch(`${API_BASE_URL}/api/staff/tickets?${params}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401 || res.status === 403) {
        staffLogout();
        return;
      }
      if (!res.ok) return;
      const data = await res.json();
      setStaffTickets(Array.isArray(data.reports) ? data.reports : []);
    } catch {
      // keep existing list
    }
  }

  async function staffLoginSubmit(event) {
    event.preventDefault();
    if (!staffPin.trim()) {
      setStaffError("Enter staff PIN.");
      return;
    }
    setStaffBusy(true);
    setStaffError("");
    try {
      const res = await fetch(`${API_BASE_URL}/api/staff/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pin: staffPin.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setStaffError(data.detail || "Incorrect PIN.");
        return;
      }
      setStaffToken(data.token);
      setStaffRole(data.role);
      setStaffPin("");
      try {
        window.localStorage.setItem("geodrain-staff-token", data.token);
        window.localStorage.setItem("geodrain-staff-role", data.role);
      } catch {
        // ignore storage errors
      }
      setGpsStatus("ready");
      setGpsMessage(`Signed in as ${data.role}.`);
      fetchStaffTickets(staffFilter, data.token);
    } catch {
      setStaffError("Could not reach server. Try again.");
    } finally {
      setStaffBusy(false);
    }
  }

  function staffLogout() {
    setStaffToken("");
    setStaffRole("");
    setStaffTickets([]);
    setStaffError("");
    try {
      window.localStorage.removeItem("geodrain-staff-token");
      window.localStorage.removeItem("geodrain-staff-role");
    } catch {
      // ignore
    }
  }

  async function updateStaffTicket(ticket, nextStatus) {
    if (!staffToken) return;
    setStaffTicketBusyId(ticket.id);
    const workerName = staffWorkerDraft[ticket.id] ?? ticket.assigned_worker ?? "";
    const workerNote = staffNoteDraft[ticket.id] ?? ticket.worker_note ?? "";
    try {
      const res = await fetch(`${API_BASE_URL}/api/staff/tickets/${encodeURIComponent(ticket.id)}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${staffToken}`,
        },
        body: JSON.stringify({ status: nextStatus, assigned_worker: workerName, worker_note: workerNote }),
      });
      if (!res.ok) throw new Error("Update failed");
      setReportRevision((n) => n + 1);
      refreshReports();
      fetchStaffTickets(staffFilter, staffToken);
      setGpsStatus("ready");
      setGpsMessage(`Updated ${ticket.ticket_code} to ${nextStatus}.`);
    } catch {
      setGpsStatus("error");
      setGpsMessage("Could not update ticket.");
    } finally {
      setStaffTicketBusyId("");
    }
  }

  async function toggleVerifyCenter(center) {
    if (!staffToken || staffRole !== "manager" || !center.db_id) return;
    setCenterBusyId(center.id);
    try {
      const res = await fetch(`${API_BASE_URL}/api/staff/centers/${encodeURIComponent(center.db_id)}/verify`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${staffToken}`,
        },
        body: JSON.stringify({ verified: !center.verified }),
      });
      if (!res.ok) throw new Error("Verify failed");
      setCenterRevision((n) => n + 1);
      setGpsStatus("ready");
      setGpsMessage(!center.verified ? `Verified ${center.name}.` : `Unverified ${center.name}.`);
    } catch {
      setGpsStatus("error");
      setGpsMessage("Could not verify center.");
    } finally {
      setCenterBusyId("");
    }
  }

  function openTicketRoute(ticket) {
    if (livePosition) {
      setRouteStart({
        name: "My Live Location",
        district: "Current position",
        lat: livePosition.lat,
        lng: livePosition.lng,
      });
    } else {
      setRouteStart(selectedLocation);
    }
    setRouteEnd({
      name: ticket.location_name || ticket.ticket_code,
      district: ticket.issue_type || "Drain report",
      lat: Number(ticket.lat),
      lng: Number(ticket.lng),
    });
    setSelectedRouteIdx(0);
    setMoreSubpage("");
    setActiveTool("route");
    setMobileDrawerOpen(true);
  }

  function exportStaffTicketsCsv(rows) {
    const headers = ["ticket_code", "status", "issue_type", "severity", "location_name", "assigned_worker", "worker_note", "lat", "lng"];
    const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const lines = [headers.join(","), ...rows.map((r) => headers.map((h) => esc(r[h])).join(","))];
    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `geodrain-ward-tickets-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function swapRouteEndpoints() {
    setRouteStart(routeEnd);
    setRouteEnd(routeStart);
    setSelectedRouteIdx(0);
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
    resolvePlaceName(point);
    setPickMode(null);
  }

  async function refreshReports() {
    try {
      const response = await fetch(`${API_BASE_URL}/api/reports`);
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
    setReportPhotoName("Tamil Nadu sample clogged drain");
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
      const response = await fetch(`${API_BASE_URL}/api/reports/submit`, {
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
      awardCivicPoints(25);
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
      const response = await fetch(`${API_BASE_URL}/api/reports/${report.id}/status`, {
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

  function finishWelcome() {
    window.localStorage.setItem("geodrain-welcome-seen", "true");
    setWelcomeCard(0);
  }

  function openWelcomeTour() {
    setWelcomeCard(1);
  }

  function startPitchDemo() {
    setWelcomeCard(0);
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
      setReportPhotoName("Tamil Nadu sample clogged drain");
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
  const tileUrl = mapStyle === "radar"
    ? "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
    : isSatellite
      ? "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"
      : "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png";
  const tileAttribution = mapStyle === "radar"
    ? '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
    : isSatellite
      ? 'Tiles &copy; Esri &mdash; Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community'
      : '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
  const routeOptions = Array.isArray(routeData?.alternate_routes) && routeData.alternate_routes.length > 0
    ? routeData.alternate_routes
    : routeData
      ? [
          { ...routeData.safe_route, route_id: "route-1", label: "Safest Route", is_recommended: true, route_reports: routeData.safe_route?.route_reports || [], active_report_count: routeData.safe_route?.active_report_count || 0 },
          ...(routeData.normal_route && Math.abs((routeData.normal_route.distance_km || 0) - (routeData.safe_route?.distance_km || 0)) >= 0.05
            ? [{ ...routeData.normal_route, route_id: "route-2", label: "Direct Route", is_recommended: false, route_reports: routeData.normal_route?.route_reports || [], active_report_count: routeData.normal_route?.active_report_count || 0 }]
            : []),
        ]
      : [];
  const safeRouteIdx = selectedRouteIdx < routeOptions.length ? selectedRouteIdx : 0;
  const activeRoute = routeOptions[safeRouteIdx] || routeData?.safe_route || null;
  const routeCoordinates = activeRoute?.coordinates || routeData?.safe_route?.coordinates || [];
  const routeReports = Array.isArray(activeRoute?.route_reports) ? activeRoute.route_reports : [];
  const rainTrend = getNextHoursTrend(weather?.hourly_forecast, 6);
  const currentTravelMode = TRAVEL_MODES.find((m) => m.id === travelMode) || TRAVEL_MODES[0];
  const gmapsRouteUrl = routeStart && routeEnd ? buildGoogleMapsUrl(livePosition || routeStart, routeEnd, travelMode) : "";
  const liveRemainingKm = livePosition && routeEnd ? Number((distanceMeters(livePosition, routeEnd) / 1000).toFixed(2)) : null;
  const liveEtaMin = liveRemainingKm != null
    ? Math.max(1, Math.round((liveRemainingKm / (travelMode === "walk" ? 4.5 : travelMode === "bike" ? 28 : 35)) * 60))
    : null;
  const nearbyLiveHazard = livePosition
    ? reports
        .filter((rep) => rep.status !== "CLEARED")
        .map((rep) => ({ ...rep, distM: Math.round(distanceMeters(livePosition, { lat: Number(rep.lat), lng: Number(rep.lng) })) }))
        .filter((rep) => rep.distM <= 300)
        .sort((a, b) => a.distM - b.distM)[0] || null
    : null;
  const activeToolConfig = tools.find((tool) => tool.id === activeTool);
  const activeMapZones = activeTool === "planner" ? plannerData?.zones || [] : zones;
  const plannerBaseline = plannerData?.baseline_summary;
  const plannerSimulated = plannerData?.simulated_summary;
  const validElevations = zones
    .filter((zone) => zone.elevation_m != null && zone.elevation_source !== "estimated fallback" && zone.elevation_source !== "unavailable")
    .map((zone) => Number(zone.elevation_m))
    .filter(Number.isFinite);
  const minElevation = validElevations.length ? Math.min(...validElevations) : null;
  const drainageLoad = zones.length ? Math.min(100, Math.round(15 + rainfall * 0.42)) : null;
  const rideCaution = (summary?.high_risk_count || 0) > 0 || rainfall >= 80;
  const civicRank = civicPoints >= 250 ? "Guardian" : civicPoints >= 75 ? "Watcher" : "Spotter";
  const placeDepth = placeCard?.estimated_water_depth_cm;
  const placeVerdict = placeDepth == null
    ? "Checking road conditions…"
    : placeDepth >= 15
      ? "Flooded — Avoid"
      : placeDepth > 0
        ? "Ankle-Deep Caution"
        : "Safe for Bikes & Cars";
  const placePulse = placeCard ? communityPulses[getPulseKey(placeCard)] || { clear: 0, water: 0 } : null;
  const uiText = UI_TEXT[language];
  const commuteText = {
    home: language === "ta" ? "வீடு" : "Home",
    work: uiText.work,
    flood: uiText.flood,
    route: uiText.route,
    report: uiText.report,
    fix: uiText.fix,
    smooth: uiText.dry,
    caution: uiText.risk,
  };
  const backendStatusText = backendStatus === "connected"
    ? "Live • Connected"
    : backendStatus === "offline"
      ? "Offline"
      : "Server waking up...";

  return (
    <div className={`app-shell antialiased theme-${theme} ${statusStripVisible ? "backend-strip-visible" : ""}`}>
      {showSplash && (
        <div className="geodrain-splash" aria-hidden="true">
          <img src="/icon-192.png" alt="" className="splash-logo" />
          <strong>GeoDrain <span>AI</span></strong>
          <small>Tamil Nadu Flood &amp; Road Resilience</small>
        </div>
      )}
      <header className="topbar">
        <a className="brand" href="#home" aria-label="GeoDrain AI home">
          <span className="brand-mark brand-mark-image" aria-hidden="true"><img src="/icon-192.png" alt="" /></span>
          <span className="brand-copy">
            <span className="brand-title">GeoDrain <span>AI</span></span>
            <span className="brand-subtitle">— Tamil Nadu Flood &amp; Road Resilience</span>
          </span>
        </a>
        <div className={`connection-status status-${backendStatus}`}>
          <button
            className="backend-status-dot"
            type="button"
            aria-label={backendStatusText}
            aria-expanded={statusPopoverOpen}
            title={backendStatusText}
            onClick={() => setStatusPopoverOpen((open) => !open)}
            onBlur={() => setStatusPopoverOpen(false)}
          >
            <span className="status-dot" aria-hidden="true" />
            <span className="status-pill-text">{backendStatus === "connected" ? "Live" : backendStatus === "offline" ? "Offline" : "Waking…"}</span>
          </button>
          {statusPopoverOpen && (
            <span className="backend-status-popover" role="tooltip">{backendStatusText}</span>
          )}
        </div>
        <div className="topbar-actions">
          <button className="theme-toggle desktop-theme-toggle" type="button" aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} theme`} onClick={() => setTheme((current) => current === "dark" ? "light" : "dark")}>{theme === "dark" ? <Sun size={15} /> : <Moon size={15} />}<span>{theme === "dark" ? "Light" : "Dark"}</span></button>
          <button className={`pitch-demo-button ${demoMode ? "demo-mode-active" : ""}`} type="button" aria-pressed={demoMode} onClick={() => { if (demoMode) { setDemoMode(false); setDemoStep(0); setHeavyRainTest(false); } else { setDemoMode(true); } }}><Compass size={15} />{demoMode ? "Exit Demo" : "Demo"}</button>
          <button className="download-report-button" type="button" onClick={downloadActionReport}><Download size={15} /><span>Download Action Report</span></button>
          <div className="civic-score-badge" title={`${civicPoints} local Civic Helper points`}><Shield size={13} aria-hidden="true" /><strong>{civicRank}</strong><small>{civicPoints}</small></div>
        </div>
      </header>
      {demoMode && (
        <div className="demo-mode-banner" role="status" aria-live="polite">
          <span><strong>DEMO MODE</strong> — Presentation simulation only (rain slider, sample photo &amp; tour)</span>
          <div className="demo-mode-banner-actions">
            <button type="button" onClick={openWelcomeTour}>{uiText.quickTour}</button>
            <button type="button" onClick={() => { setDemoMode(false); setDemoStep(0); setHeavyRainTest(false); }}>Exit Demo</button>
          </div>
        </div>
      )}
      {statusStripVisible && (
        <div className={`backend-status-strip status-strip-${backendStatus}`} role="status" aria-live="polite">
          <span className="status-strip-dot" aria-hidden="true" />
          {backendStatusText}
        </div>
      )}

      <nav className="location-toolbar" aria-label="Tamil Nadu locations">
        <div className="location-search-row">
          <div className="unified-search-pill">
            <LocationSearch
              id="city-search"
              value={selectedLocation}
              onSelect={selectLocation}
              placeholder={uiText.search}
              label="Search any Tamil Nadu village, town or road"
            />
            <button
              className={`inside-gps-button ${gpsStatus === "loading" ? "gps-loading" : ""}`}
              type="button"
              aria-label={uiText.gps}
              title={uiText.gps}
              onClick={() => useMyGps()}
              disabled={gpsStatus === "loading"}
            >
              {gpsStatus === "loading" ? <LoaderCircle size={17} className="loading-icon" /> : <LocateFixed size={17} />}
            </button>
          </div>
          <button
            className="language-toggle desktop-lang-toggle"
            type="button"
            aria-label="Switch interface language"
            onClick={() => setLanguage((current) => current === "en" ? "ta" : "en")}
          >
            <Globe size={13} aria-hidden="true" />
            <span>{language === "en" ? "EN / தமிழ்" : "தமிழ் / EN"}</span>
          </button>
          {gpsMessage && <span className={`gps-message gps-${gpsStatus}`} role="status">{gpsMessage}</span>}
        </div>
        <div className="commute-shortcuts" aria-label="Saved places and road status">
          <div className="saved-place-chip">
            <button type="button" title={savedPlaces.home ? `Go to ${savedPlaces.home.name}` : "Choose a Home location"} onClick={() => usePreferredPlace("home")}><House size={14} aria-hidden="true" /><span>{savedPlaces.home?.name || commuteText.home}</span></button>
            <button className="saved-place-set" type="button" aria-label="Set Home" title="Choose or update Home" onClick={() => savePreferredPlace("home")}><MapPin size={12} /></button>
          </div>
          <div className="saved-place-chip">
            <button type="button" title={savedPlaces.work ? `Go to ${savedPlaces.work.name}` : "Choose a College or Work location"} onClick={() => usePreferredPlace("work")}><GraduationCap size={14} aria-hidden="true" /><span>{savedPlaces.work?.name || commuteText.work}</span></button>
            <button className="saved-place-set" type="button" aria-label="Set College or Work" title="Choose or update College / Work" onClick={() => savePreferredPlace("work")}><MapPin size={12} /></button>
          </div>
          <span className={`ride-status-pill ${rideCaution ? "ride-caution" : "ride-smooth"}`} role="status">
            {rideCaution ? <CircleAlert size={13} aria-hidden="true" /> : <ShieldCheck size={13} aria-hidden="true" />}
            <span>{rideCaution ? uiText.risk : uiText.dry}</span>
          </span>
        </div>
        {editingCommutePlace && (
          <div className="saved-place-picker" role="dialog" aria-label={`Set ${editingCommutePlace === "home" ? "Home" : "Work or College"} location`}>
            <div className="saved-picker-heading"><strong>Set {editingCommutePlace === "home" ? "Home" : "Work / College"}</strong><button type="button" aria-label="Close saved place picker" onClick={() => setEditingCommutePlace("")}>×</button></div>
            <LocationSearch
              id={`saved-place-search-${editingCommutePlace}`}
              value={savedPlaces[editingCommutePlace] || selectedLocation}
              onSelect={(location) => {
                setSavedPlaces((current) => ({ ...current, [editingCommutePlace]: location }));
                setEditingCommutePlace("");
              }}
              placeholder="Search college, hospital, mall, mosque or area"
              label={`Search ${editingCommutePlace} location`}
            />
            <div className="saved-picker-actions">
              <button type="button" onClick={() => useMyGps(editingCommutePlace)}><LocateFixed size={14} />Use current location</button>
              <button type="button" onClick={() => { setSavedPlaces((current) => ({ ...current, [editingCommutePlace]: selectedLocation })); setEditingCommutePlace(""); }}>Use map location</button>
            </div>
          </div>
        )}
      </nav>

      <main className={`workspace ${panelOpen ? "" : "workspace-panel-collapsed"}`} id="home">
        <nav className="gd-bottom-nav" aria-label="Main navigation">
          {[
            { id: "flood", label: uiText.navMap, icon: MapIcon },
            { id: "route", label: uiText.navRoute, icon: Route },
            { id: "food", label: uiText.navFood, icon: Utensils },
            { id: "report", label: uiText.navReport, icon: Camera },
            { id: "more", label: uiText.navMore, icon: Menu },
          ].map((item) => {
            const NavIcon = item.icon;
            const isActive = activeTool === item.id || (item.id === "more" && activeTool === "planner");
            return (
              <button
                key={item.id}
                type="button"
                className={`gd-nav-item ${isActive ? "gd-nav-active" : ""}`}
                aria-current={isActive ? "page" : undefined}
                onClick={() => {
                  setActiveTool(item.id);
                  if (item.id === "flood") {
                    setMobileDrawerOpen(false);
                    if (window.innerWidth >= 768) setPanelOpen(true);
                  } else {
                    setPanelOpen(true);
                    setMobileDrawerOpen(true);
                  }
                }}
              >
                <NavIcon size={20} strokeWidth={isActive ? 2.4 : 1.9} aria-hidden="true" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
        <aside className={`sidebar ${panelOpen ? "desktop-panel-open" : "desktop-panel-closed"} ${mobileDrawerOpen ? "mobile-drawer-open" : "mobile-drawer-collapsed"} ${isLiveTracking && activeTool === "route" ? "mobile-live-trip-drawer" : ""}`} aria-label="Active tool panel">
          <div className="mobile-drawer-head">
            <span><strong>{selectedLocation.name}</strong><small>{prediction ? `${summary?.high_risk_count || 0} high-risk zones · ${rainfall} mm` : "City resilience controls"}</small></span>
            <button type="button" aria-label={mobileDrawerOpen ? "Collapse control drawer" : "Expand control drawer"} onClick={() => { if (mobileDrawerOpen) { stopLiveTracking(); setMobileDrawerOpen(false); setActiveTool("flood"); } else { setMobileDrawerOpen(true); } }}>{mobileDrawerOpen ? <ChevronDown size={18} /> : <ChevronUp size={18} />}</button>
          </div>
          <div className="active-panel-header">
            <span><small>{selectedLocation.district || "Tamil Nadu"} · Tamil Nadu</small><strong>{activeTool === "flood" ? uiText.toolFlood : activeTool === "route" ? uiText.toolRoute : activeTool === "food" ? uiText.toolFood : activeTool === "report" ? uiText.toolReport : activeTool === "more" ? uiText.toolMore : uiText.toolPlanner}</strong></span>
            <button className="panel-collapse-button" type="button" aria-label={panelOpen ? "Collapse tool panel" : "Expand tool panel"} title={panelOpen ? "Collapse panel" : "Expand panel"} onClick={() => setPanelOpen((open) => !open)}>{panelOpen ? "«" : "»"}</button>
          </div>

          {activeTool === "flood" ? (
            <section className="simulator-panel" id="flood-panel" aria-label="Flood risk simulator">
              <div className="weather-card-single" aria-live="polite">
                <div className="weather-card-head">
                  <span className="simulator-heading-icon"><CloudSun size={16} /></span>
                  <div className="weather-card-title">
                    <h2>Live weather</h2>
                    <p>{selectedLocation.name}</p>
                  </div>
                  <button
                    className="weather-refresh-btn"
                    type="button"
                    aria-label={uiText.checkWeather}
                    title={uiText.checkWeather}
                    onClick={fetchWeather}
                    disabled={weatherStatus === "loading"}
                  >
                    {weatherStatus === "loading" ? <LoaderCircle size={15} className="loading-icon" /> : <RefreshCw size={15} />}
                  </button>
                </div>
                <div className="weather-summary-strip">
                  <div className="weather-strip-item">
                    <span><Thermometer size={12} aria-hidden="true" />Temp</span>
                    <strong>{formatWeatherValue(weather?.temperature_c, "°C", 1)}</strong>
                  </div>
                  <div className="weather-strip-item">
                    <span><CloudRain size={12} aria-hidden="true" />Rain</span>
                    <strong>{formatWeatherValue(weather?.rain_mm, " mm", 1)}</strong>
                  </div>
                  <div className="weather-strip-item">
                    <span><Droplets size={12} aria-hidden="true" />Humidity</span>
                    <strong>{formatWeatherValue(weather?.humidity_percent, "%")}</strong>
                  </div>
                </div>
                <p className={`weather-note weather-${weatherStatus}`} role="status">
                  {weatherStatus === "live" ? "Live • Open-Meteo" : weatherStatus === "offline" ? "Live weather temporarily unavailable" : "Loading live weather…"}
                </p>
                {rainTrend.items.length > 0 && (
                  <div className="rain-trend-card" aria-label="Next 6 hours rain outlook">
                    <div className="rain-trend-head">
                      <span>Next 3h: <strong>{rainTrend.next3Mm.toFixed(1)} mm</strong></span>
                      <span className={`rain-trend-badge trend-${rainTrend.trend}`}>
                        {rainTrend.trend === "rising" ? "Rising" : rainTrend.trend === "clearing" ? "Easing" : rainTrend.trend === "steady" ? "Light rain" : "Dry"}
                      </span>
                    </div>
                    <div className="rain-trend-bars">
                      {rainTrend.items.map((item) => {
                        const pct = rainTrend.peakMm > 0 ? Math.max(10, Math.round((item.rainMm / Math.max(rainTrend.peakMm, 2)) * 100)) : 5;
                        return (
                          <div className="rain-trend-col" key={item.time} title={`${item.label}: ${item.rainMm.toFixed(1)} mm`}>
                            <div className="rain-trend-bar-wrap">
                              <span className={`rain-trend-bar ${item.rainMm > 0 ? "rain-bar-wet" : ""}`} style={{ height: `${pct}%` }} />
                            </div>
                            <small>{item.label}</small>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
              {demoMode && (
                <div className="demo-slider-card">
                  <RainfallControl rainfall={rainfall} onChange={setRainfall} />
                </div>
              )}
              <div className="risk-summary-card" aria-live="polite">
                <div className="risk-summary-title"><span>Zone risk summary</span>{predictionStatus === "loading" && <LoaderCircle size={13} className="loading-icon" />}{predictionStatus === "offline" && <span className="risk-error">Unavailable</span>}</div>
                <div className="risk-counts">
                  <div className={`risk-count risk-high ${predictionStatus === "loading" ? "shimmer-block" : ""}`}><strong>{predictionStatus === "loading" ? " " : (summary?.high_risk_count ?? "—")}</strong><span>High</span></div>
                  <div className={`risk-count risk-medium ${predictionStatus === "loading" ? "shimmer-block" : ""}`}><strong>{predictionStatus === "loading" ? " " : (summary?.medium_risk_count ?? "—")}</strong><span>Medium</span></div>
                  <div className={`risk-count risk-low ${predictionStatus === "loading" ? "shimmer-block" : ""}`}><strong>{predictionStatus === "loading" ? " " : (summary?.low_risk_count ?? "—")}</strong><span>Safe</span></div>
                </div>
                <div className="average-risk"><span>Average flood risk</span><strong>{summary ? `${summary.avg_risk_score}%` : "—"}</strong></div>
                {safeGround && highRiskDetected && <div className="safe-ground-note"><ShieldCheck size={14} /><span>Nearest high ground<br /><strong>{safeGround.name} · {safeGround.elevation_m} m</strong></span></div>}
              </div>
              <ForecastChart forecast={weather?.hourly_forecast} />
            </section>
          ) : activeTool === "route" ? (
            <section className="route-panel" id="route-panel" aria-label="Safe route finder">
              <div className="route-head-row">
                <div className="simulator-section-heading">
                  <span className="simulator-heading-icon"><Navigation size={16} /></span>
                  <div><h2>Safe routes</h2><p>Compare flood risk &amp; active reports</p></div>
                </div>
              </div>
              <div className="route-search-row">
                <span className="route-stop-dot route-stop-a">A</span>
                <LocationSearch id="route-start-search" value={routeStart} onSelect={setRouteStart} placeholder="Search start location" label="Route start location" />
                <button className="pick-map-icon-btn route-gps-btn" type="button" aria-label="Use my live location as start" title="Use my live location" onClick={() => useMyGps("routeStart")} disabled={gpsStatus === "loading"}>
                  {gpsStatus === "loading" ? <LoaderCircle size={16} className="loading-icon" /> : <LocateFixed size={16} />}
                </button>
                <button className={`pick-map-icon-btn ${pickMode === "start" ? "pick-map-active" : ""}`} type="button" aria-label="Pick start on map" title="Pick start on map" onClick={() => { setPickMode(pickMode === "start" ? null : "start"); setScanEnabled(false); }}><MapPinned size={16} /></button>
              </div>
              <div className="route-search-row">
                <span className="route-stop-dot route-stop-b">B</span>
                <LocationSearch id="route-end-search" value={routeEnd} onSelect={setRouteEnd} placeholder="Search destination" label="Route destination" />
                <button className="pick-map-icon-btn route-swap-inline-btn" type="button" aria-label="Swap start and destination" title="Swap A and B" onClick={swapRouteEndpoints}><ArrowUpDown size={15} /></button>
                <button className={`pick-map-icon-btn ${pickMode === "destination" ? "pick-map-active" : ""}`} type="button" aria-label="Pick destination on map" title="Pick destination on map" onClick={() => { setPickMode(pickMode === "destination" ? null : "destination"); setScanEnabled(false); }}><MapPinned size={16} /></button>
              </div>
              <div className="travel-mode-tabs" role="group" aria-label="Travel mode">
                {TRAVEL_MODES.map((mode) => {
                  const ModeIcon = mode.icon;
                  return (
                    <button
                      key={mode.id}
                      type="button"
                      className={`travel-mode-btn ${travelMode === mode.id ? "travel-mode-active" : ""}`}
                      aria-pressed={travelMode === mode.id}
                      onClick={() => setTravelMode(mode.id)}
                    >
                      <ModeIcon size={14} aria-hidden="true" />
                      <span>{language === "ta" ? mode.labelTa : mode.label}</span>
                    </button>
                  );
                })}
              </div>
              {rainTrend.next3Mm >= 0.2 && (
                <div className="route-rain-alert" role="status">
                  <CloudRain size={14} aria-hidden="true" />
                  <span>Next 3h rain: <strong>{rainTrend.next3Mm.toFixed(1)} mm</strong> ({rainTrend.trend === "rising" ? "rising" : rainTrend.trend === "clearing" ? "easing" : "steady"})</span>
                </div>
              )}
              {demoMode && <RainfallControl rainfall={rainfall} onChange={setRainfall} />}
              <div className="route-comparison-card" aria-live="polite">
                <div className="route-comparison-heading">
                  <strong>{routeOptions.length > 1 ? `${routeOptions.length} route options` : "Route overview"}</strong>
                  {routeStatus === "loading" && <LoaderCircle size={13} className="loading-icon" />}
                  {routeStatus === "offline" && <span className="risk-error">Unavailable</span>}
                </div>
                {routeOptions.length > 0 ? (
                  <>
                    <div className="alt-route-list">
                      {routeOptions.map((option, idx) => {
                        const isSelected = idx === safeRouteIdx;
                        const etaMin = estimateModeDuration(option, travelMode);
                        const repCount = option.active_report_count || 0;
                        const modeNote = getModeSafetyNote(option.max_water_depth_cm, currentTravelMode, repCount);
                        return (
                          <button
                            key={option.route_id || idx}
                            type="button"
                            className={`alt-route-card ${isSelected ? "alt-route-selected" : ""}`}
                            aria-pressed={isSelected}
                            onClick={() => setSelectedRouteIdx(idx)}
                          >
                            <div className="alt-route-top">
                              <span className="alt-route-title">
                                {option.is_recommended && <ShieldCheck size={13} aria-hidden="true" />}
                                <strong>{option.label || (idx === 0 ? "Safest Route" : `Alternate ${idx + 1}`)}</strong>
                              </span>
                              <span className="alt-route-badges">
                                {repCount > 0 && <em className="route-report-pill">{repCount} report{repCount > 1 ? "s" : ""}</em>}
                                <em className={`route-risk-pill route-risk-${String(option.risk_level || "LOW").toLowerCase()}`}>{option.risk_level || "LOW"}</em>
                              </span>
                            </div>
                            <div className="alt-route-stats">
                              <span>{option.distance_km} km</span>
                              <span>{travelMode === "car" ? "" : "~"}{etaMin} min</span>
                              <span>{option.max_water_depth_cm} cm</span>
                            </div>
                            {(modeNote || (isSelected && option.avoided_risk_summary)) && (
                              <small className="alt-route-note">{option.avoided_risk_summary || modeNote}</small>
                            )}
                          </button>
                        );
                      })}
                    </div>
                    {routeReports.length > 0 && (
                      <div className="route-hazards-box">
                        <strong>Reports near selected route</strong>
                        <div className="route-hazards-list">
                          {routeReports.slice(0, 4).map((rep) => (
                            <span key={`${rep.id}-${rep.ticket_code}`} className={`hazard-chip hazard-${String(rep.severity || "MODERATE").toLowerCase()}`}>
                              <b>{rep.ticket_code}</b> {rep.distance_m}m \u00B7 {rep.issue_type}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                    <button className={`live-trip-btn ${isLiveTracking ? "live-trip-active" : ""}`} type="button" onClick={toggleLiveTracking}>
                      {isLiveTracking ? <Square size={14} aria-hidden="true" /> : <LocateFixed size={14} aria-hidden="true" />}
                      <span>{isLiveTracking ? "Stop Live Trip" : "Start Live Trip (From GPS)"}</span>
                    </button>
                    {isLiveTracking && livePosition && (
                      <div className="live-trip-bar" role="status">
                        <span><strong>~{liveRemainingKm} km</strong> left · ~{liveEtaMin} min</span>
                        {nearbyLiveHazard ? (
                          <em className="live-hazard-warn">{nearbyLiveHazard.issue_type} {nearbyLiveHazard.distM}m ahead</em>
                        ) : (
                          <em className="live-hazard-clear">No reports within 300m</em>
                        )}
                      </div>
                    )}
                    <div className="route-action-row">
                      <a className="route-gmaps-btn" href={gmapsRouteUrl} target="_blank" rel="noopener noreferrer">
                        <ExternalLink size={14} aria-hidden="true" />
                        <span>Google Maps</span>
                      </a>
                      <button className="route-share-alert-button route-share-secondary" type="button" onClick={() => shareAlert(routeEnd, { safe_route: activeRoute })}>
                        <Share2 size={14} aria-hidden="true" />
                        <span>Share</span>
                      </button>
                    </div>
                  </>
                ) : (
                  <p className="route-empty-state">{routeStatus === "offline" ? "Routes are currently unavailable." : "Choose start and destination to compare routes."}</p>
                )}
              </div>
              {routeData && activeRoute && <RouteProfileChart normalRoute={routeData.normal_route} safeRoute={activeRoute} />}
            </section>
          ) : activeTool === "report" ? (
            <section className="report-panel" id="report-panel" aria-label="Citizen drain report and worker tracker">
              <div className="report-panel-heading">
                <span className="simulator-heading-icon"><ClipboardList size={16} /></span>
                <div><h2>Drain maintenance</h2><p>Community reports · {selectedLocation.district} response</p></div>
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
                      {demoMode && <button className="sample-photo-button" type="button" onClick={useSamplePhoto}><CloudRain size={14} />Use Sample Clogged Drain Photo</button>}
                    </div>
                    {reportPhoto && (
                      <div className="report-photo-preview">
                        <img src={reportPhoto} alt="Drain report evidence preview" />
                        <span><strong>{reportPhotoName}</strong><small>Ready to submit</small></span>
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
                      <div className="ai-verification-heading"><span><CircleCheck size={16} />Photo Format Check (Demo)</span><strong>CHECKED</strong></div>
                      <div className="ai-verification-detail"><span>Detected issue</span><strong>{reportResult.ai_detected_label}</strong></div>
                      <div className="ai-result-footer"><span>Demo score <strong>{Number(reportResult.ai_confidence).toFixed(1)}%</strong></span><span>Ticket <strong>{reportResult.ticket_code}</strong></span></div>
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
                          <div className="worker-ticket-meta"><span>Check score (demo)</span><strong>{Number(report.ai_confidence).toFixed(1)}%</strong><span className={`severity-tag severity-${report.severity.toLowerCase()}`}>{report.severity}</span></div>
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
          ) : activeTool === "food" ? (
            <section className="food-panel" id="food-panel" aria-label="Safe centers and emergency food">
              <div className="food-head-row">
                <div className="simulator-section-heading">
                  <span className="simulator-heading-icon"><Utensils size={16} /></span>
                  <div>
                    <h2>Safe Centers &amp; Food</h2>
                    <p>Within 3 km · {centersData.summary?.total || 0} found</p>
                  </div>
                </div>
                <div className="food-head-actions">
                  <button
                    className="pick-map-icon-btn"
                    type="button"
                    aria-label="Refresh centers"
                    title="Refresh"
                    onClick={() => setCenterRevision((n) => n + 1)}
                  >
                    <RefreshCw size={15} className={centersStatus === "loading" ? "loading-icon" : ""} />
                  </button>
                  <button
                    className={`pick-map-icon-btn ${showAddCenter ? "pick-map-active" : ""}`}
                    type="button"
                    aria-label="Add a center"
                    title="Add center"
                    onClick={() => { setShowAddCenter((open) => !open); setAddCenterStatus(""); }}
                  >
                    {showAddCenter ? <X size={15} /> : <Plus size={15} />}
                  </button>
                </div>
              </div>

              <div className="helpline-strip" aria-label="Tamil Nadu emergency helplines">
                <a href="tel:1070" className="helpline-chip"><Phone size={12} />1070 Flood</a>
                <a href="tel:108" className="helpline-chip"><HeartPulse size={12} />108 Med</a>
                <a href="tel:100" className="helpline-chip"><Shield size={12} />100 Police</a>
              </div>

              <div className="center-cat-tabs" role="tablist" aria-label="Center categories">
                {CENTER_CATEGORIES.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    role="tab"
                    aria-selected={centerCategory === cat.id}
                    className={`center-cat-chip ${centerCategory === cat.id ? "center-cat-active" : ""}`}
                    onClick={() => setCenterCategory(cat.id)}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>

              {showAddCenter && (
                <form className="add-center-form" onSubmit={submitNewCenter}>
                  <strong>Add relief / food center at selected pin</strong>
                  <input
                    type="text"
                    placeholder="Center name (e.g. Community Hall)"
                    value={newCenter.name}
                    maxLength={120}
                    onChange={(e) => setNewCenter((c) => ({ ...c, name: e.target.value }))}
                  />
                  <div className="add-center-row">
                    <select
                      value={newCenter.category}
                      onChange={(e) => setNewCenter((c) => ({ ...c, category: e.target.value }))}
                    >
                      <option value="food">Food / Meals</option>
                      <option value="shelter">Shelter</option>
                      <option value="medical">Medical</option>
                      <option value="water">Water</option>
                    </select>
                    <input
                      type="tel"
                      placeholder="Phone (optional)"
                      value={newCenter.phone}
                      maxLength={40}
                      onChange={(e) => setNewCenter((c) => ({ ...c, phone: e.target.value }))}
                    />
                  </div>
                  <input
                    type="text"
                    placeholder="Address / landmark (optional)"
                    value={newCenter.address}
                    maxLength={200}
                    onChange={(e) => setNewCenter((c) => ({ ...c, address: e.target.value }))}
                  />
                  {addCenterStatus && addCenterStatus !== "saving" && (
                    <small className="add-center-err">{addCenterStatus}</small>
                  )}
                  <button className="submit-center-btn" type="submit" disabled={addCenterStatus === "saving"}>
                    {addCenterStatus === "saving" ? "Saving…" : "Save Center"}
                  </button>
                </form>
              )}

              {centersStatus === "loading" && centersData.centers.length === 0 ? (
                <div className="centers-empty-box">
                  <LoaderCircle size={18} className="loading-icon" />
                  <span>Finding nearby shelters &amp; food…</span>
                </div>
              ) : centersStatus === "offline" ? (
                <div className="centers-empty-box">
                  <span>Could not load centers right now. Tap refresh to retry.</span>
                </div>
              ) : centersData.centers.length === 0 ? (
                <div className="centers-empty-box">
                  <span>
                    {centersData.overpass_available === false
                      ? "Map directory is busy. Tap refresh or add a local center."
                      : "No centers listed within 3 km for this filter. Use + to add one."}
                  </span>
                </div>
              ) : (
                <div className="center-card-list">
                  {centersData.centers.map((center) => (
                    <article key={center.id} className="center-card">
                      <div className="center-card-top">
                        <div className="center-card-title">
                          <strong>{center.name}</strong>
                          <small>
                            {center.sublabel} · {formatDistanceLabel(center.distance_m)}
                            {center.is_amma_unavagam ? " · Amma Unavagam" : ""}
                          </small>
                        </div>
                        <span className={`center-status-pill center-status-${String(center.status || "UNKNOWN").toLowerCase()}`}>
                          {center.status || "UNKNOWN"}
                        </span>
                      </div>
                      {center.address && <p className="center-address">{center.address}</p>}
                      {center.notes && <p className="center-note">{center.notes}</p>}
                      <div className="center-actions-row">
                        {center.phone_tel ? (
                          <a className="center-call-btn" href={`tel:${center.phone_tel}`}>
                            <Phone size={13} />Call
                          </a>
                        ) : (
                          <span className="center-no-phone">No phone</span>
                        )}
                        <button className="center-route-btn" type="button" onClick={() => routeToCenter(center)}>
                          <Navigation size={13} />Route
                        </button>
                      </div>
                      {staffRole === "manager" && center.db_id && (
                        <button
                          type="button"
                          disabled={centerBusyId === center.id}
                          className={`center-verify-btn ${center.verified ? "is-verified" : ""}`}
                          onClick={() => toggleVerifyCenter(center)}
                        >
                          <ShieldCheck size={13} />{center.verified ? "Verified Center" : "Mark Verified"}
                        </button>
                      )}
                      <div className="center-status-row" role="group" aria-label={`Update status for ${center.name}`}>
                        {["OPEN", "LIMITED", "CLOSED"].map((st) => (
                          <button
                            key={st}
                            type="button"
                            disabled={centerBusyId === center.id}
                            className={`center-quick-status ${center.status === st ? "quick-active-" + st.toLowerCase() : ""}`}
                            onClick={() => updateCenterStatus(center, st)}
                          >
                            {st === "OPEN" ? "Open" : st === "LIMITED" ? "Limited" : "Closed"}
                          </button>
                        ))}
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </section>
          ) : activeTool === "more" ? (
            <section className="gd-more-panel" id="more-panel" aria-label="Settings and extra tools">
              <div className="gd-more-list">
                <button type="button" className="gd-more-item" onClick={() => setLanguage((current) => current === "en" ? "ta" : "en")}>
                  <span className="gd-more-icon"><Globe size={18} /></span>
                  <span className="gd-more-copy"><strong>Language</strong><small>{language === "en" ? "English (தமிழ்-க்கு மாற்ற)" : "தமிழ் (Switch to English)"}</small></span>
                  <span className="gd-more-pill">{language === "en" ? "EN" : "தமிழ்"}</span>
                </button>
                <button type="button" className="gd-more-item" onClick={() => { if (demoMode) { setDemoMode(false); setDemoStep(0); setHeavyRainTest(false); } else { setDemoMode(true); setActiveTool("flood"); } }}>
                  <span className="gd-more-icon"><Compass size={18} /></span>
                  <span className="gd-more-copy"><strong>Demo Mode</strong><small>{demoMode ? "Simulation active (rain slider & sample photo)" : "Try simulated rain scenarios"}</small></span>
                  <span className={`gd-more-pill ${demoMode ? "gd-pill-warn" : ""}`}>{demoMode ? "ON" : "OFF"}</span>
                </button>
                <button type="button" className="gd-more-item" onClick={() => { setActiveTool("planner"); setPanelOpen(true); setMobileDrawerOpen(true); }}>
                  <span className="gd-more-icon"><Building2 size={18} /></span>
                  <span className="gd-more-copy"><strong>City Planner Mode</strong><small>Test drain upgrades, permeable paving &amp; tree canopy</small></span>
                  <ArrowUpRight size={16} className="gd-more-arrow" />
                </button>
                <button type="button" className="gd-more-item" onClick={openWelcomeTour}>
                  <span className="gd-more-icon"><CircleHelp size={18} /></span>
                  <span className="gd-more-copy"><strong>Quick Tour</strong><small>3-step overview of GeoDrain AI</small></span>
                  <ArrowUpRight size={16} className="gd-more-arrow" />
                </button>
                <button type="button" className="gd-more-item" onClick={downloadActionReport}>
                  <span className="gd-more-icon"><Download size={18} /></span>
                  <span className="gd-more-copy"><strong>Download Action Report</strong><small>Save printable flood summary</small></span>
                  <ArrowUpRight size={16} className="gd-more-arrow" />
                </button>
                <button type="button" className="gd-more-item" onClick={() => setTheme((current) => current === "dark" ? "light" : "dark")}>
                  <span className="gd-more-icon">{theme === "dark" ? <Sun size={18} /> : <Moon size={18} />}</span>
                  <span className="gd-more-copy"><strong>Map Card Theme</strong><small>{theme === "dark" ? "Dark cards" : "Light cards"}</small></span>
                  <span className="gd-more-pill">{theme === "dark" ? "Dark" : "Light"}</span>
                </button>
                <div className="gd-more-item gd-more-disabled" aria-disabled="true">
                  <span className="gd-more-icon"><Lock size={18} /></span>
                  <span className="gd-more-copy"><strong>Manager &amp; Field Worker Login</strong><small>Staff portal (Manager / Worker)</small></span>
                  <span className="gd-pill-badge gd-pill-active">{staffToken ? (staffRole === "manager" ? "Manager" : "Worker") : "Open"}</span>
                </div>
              </div>
              {moreSubpage === "staff" ? (
                <div className="staff-subpage-shell">
                  <div className="staff-subpage-topbar">
                    <button type="button" className="staff-back-btn" onClick={() => setMoreSubpage("")}>
                      &larr; Back to More
                    </button>
                    {staffToken && (
                      <button type="button" className="staff-export-btn" onClick={() => exportStaffTicketsCsv(staffTickets)}>
                        Export CSV
                      </button>
                    )}
                  </div>
                  <div className="staff-portal-card">
                <div className="staff-portal-head">
                  <strong>{staffToken ? `Staff Portal · ${staffRole === "manager" ? "Manager" : "Field Worker"}` : "Staff Portal Login"}</strong>
                  {staffToken && (
                    <button type="button" className="staff-logout-btn" onClick={staffLogout}>Sign out</button>
                  )}
                </div>
                {!staffToken ? (
                  <form className="staff-login-form" onSubmit={staffLoginSubmit}>
                    <input
                      type="password"
                      inputMode="numeric"
                      placeholder="Enter staff PIN"
                      value={staffPin}
                      onChange={(e) => setStaffPin(e.target.value)}
                    />
                    <button type="submit" disabled={staffBusy}>{staffBusy ? "Signing in\u2026" : "Sign in"}</button>
                    {staffError && <small className="staff-err">{staffError}</small>}
                  </form>
                ) : (
                  <div className="staff-tickets-wrap">
                    <div className="staff-kpi-grid">
                      <div><strong>{staffTickets.filter((x) => x.status === "REPORTED").length}</strong><span>New</span></div>
                      <div><strong>{staffTickets.filter((x) => x.status === "WORKER_ASSIGNED").length}</strong><span>Assigned</span></div>
                      <div><strong>{staffTickets.filter((x) => x.status === "CLEANING_IN_PROGRESS").length}</strong><span>Working</span></div>
                      <div><strong>{staffTickets.filter((x) => x.status === "CLEARED").length}</strong><span>Cleared</span></div>
                    </div>
                    <div className="staff-subfilter-row">
                      {staffRole === "worker" && (
                        <button type="button" className={`staff-filter-chip ${staffMyTasksOnly ? "staff-filter-active" : ""}`} onClick={() => setStaffMyTasksOnly((v) => !v)}>My Tasks</button>
                      )}
                      <input type="text" className="staff-worker-search" placeholder="Filter by worker name..." value={staffWorkerFilterName} onChange={(e) => setStaffWorkerFilterName(e.target.value)} />
                    </div>
                    <div className="staff-filter-row">
                      {["ALL", "REPORTED", "WORKER_ASSIGNED", "CLEANING_IN_PROGRESS", "CLEARED"].map((st) => (
                        <button
                          key={st}
                          type="button"
                          className={`staff-filter-chip ${staffFilter === st ? "staff-filter-active" : ""}`}
                          onClick={() => setStaffFilter(st)}
                        >
                          {st === "ALL" ? "All" : st === "REPORTED" ? "New" : st === "WORKER_ASSIGNED" ? "Assigned" : st === "CLEANING_IN_PROGRESS" ? "Working" : "Cleared"}
                        </button>
                      ))}
                    </div>
                    {staffTickets.length === 0 ? (
                      <p className="staff-empty">No tickets for this filter.</p>
                    ) : (
                      <div className="staff-ticket-list">
                        {staffTickets.filter((t) => {
                          const q = staffWorkerFilterName.trim().toLowerCase();
                          if (q && !String(t.assigned_worker || "").toLowerCase().includes(q)) return false;
                          if (staffMyTasksOnly && !String(t.assigned_worker || "").trim()) return false;
                          return true;
                        }).slice(0, 15).map((t) => (
                          <article key={t.id} className="staff-ticket-card">
                            <div className="staff-ticket-top">
                              <strong>{t.ticket_code}</strong>
                              <span>{t.status}</span>
                            </div>
                            <small>{t.issue_type} \u00B7 {t.location_name}</small>
                            <input
                              type="text"
                              placeholder="Assign worker name"
                              value={staffWorkerDraft[t.id] ?? t.assigned_worker ?? ""}
                              onChange={(e) => setStaffWorkerDraft((d) => ({ ...d, [t.id]: e.target.value }))}
                            />
                            <input
                              type="text"
                              placeholder="Work note (e.g. Silt cleared)"
                              value={staffNoteDraft[t.id] ?? t.worker_note ?? ""}
                              onChange={(e) => setStaffNoteDraft((d) => ({ ...d, [t.id]: e.target.value }))}
                            />
                            <div className="staff-ticket-actions">
                              {["WORKER_ASSIGNED", "CLEANING_IN_PROGRESS", "CLEARED"].map((st) => (
                                <button
                                  key={st}
                                  type="button"
                                  disabled={staffTicketBusyId === t.id}
                                  className={t.status === st ? "staff-st-active" : ""}
                                  onClick={() => updateStaffTicket(t, st)}
                                >
                                  {st === "WORKER_ASSIGNED" ? "Assign" : st === "CLEANING_IN_PROGRESS" ? "Start" : "Clear"}
                                </button>
                              ))}
                              <button type="button" className="staff-route-btn" onClick={() => openTicketRoute(t)}>
                                Route
                              </button>
                            </div>
                          </article>
                        ))}
                      </div>
                    )}
                  </div>
                )}
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  className="staff-open-banner"
                  onClick={() => setMoreSubpage("staff")}
                >
                  <div>
                    <strong>Staff Portal &middot; {staffToken ? (staffRole === "manager" ? "Manager" : "Field Worker") : "Sign in"}</strong>
                    <small>{staffToken ? "Open ward tickets, worker assignment & CSV export" : "Separate screen with Back & refresh support"}</small>
                  </div>
                  <span>Open &rarr;</span>
                </button>
              )}
              <div className="gd-more-stats"><Shield size={14} aria-hidden="true" /><span>{civicRank}</span><strong>{civicPoints} pts</strong></div>
              <p className="gd-more-note">Risk and elevation values are estimates.</p>
            </section>
          ) : (
            <section className="planner-panel" id="planner-panel" aria-label="City planner what-if simulator">
              <button type="button" className="gd-back-link" onClick={() => setActiveTool("more")}><ArrowLeft size={14} />Back to More</button>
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
        </aside>
        {!panelOpen && (
          <button className="panel-edge-toggle" type="button" aria-label="Expand tool panel" title="Expand tool panel" onClick={() => setPanelOpen(true)}>»</button>
        )}

        <section className={`map-panel ${scanEnabled || pickMode ? "map-pick-mode" : ""}`} aria-label="Interactive map of Tamil Nadu">
          <MapContainer center={DEFAULT_MAP_CENTER} tap={false} touchZoom={true} dragging={true} doubleClickZoom={false} zoom={13} zoomControl={false} className={`leaflet-map ${mapStyle === "radar" ? "dark-radar-map" : ""}`} scrollWheelZoom>
            <TileLayer key={mapStyle} attribution={tileAttribution} url={tileUrl} maxNativeZoom={isSatellite ? 16 : 17} maxZoom={19} />
            <MapBehavior
              location={selectedLocation}
              scanEnabled={scanEnabled}
              pickMode={pickMode}
              onScan={handleMapScan}
              onPick={handleMapPick}
              onTap={handleMapTap}
              routeCoordinates={activeTool === "route" ? routeCoordinates : []}
              panelOpen={panelOpen}
              mobileDrawerOpen={mobileDrawerOpen}
              flyRequest={flyRequest}
              livePosition={livePosition}
              followLive={isLiveTracking && activeTool === "route"}
              followPaused={liveFollowPaused}
              recenterTick={liveRecenterTick}
              onUserPan={handleUserPanMap}
            />
            <RiskZones zones={activeMapZones} onZoneClick={handleZoneSelect} rainfall={rainfall} showLow={activeTool === "planner"} />
            {activeTool === "flood" && highRiskDetected && safeGround && (
              <Marker position={[safeGround.lat, safeGround.lng]} icon={safeGroundIcon} title="Nearest high-ground safe zone">
                <Popup><div className="safe-popup"><ShieldCheck size={17} /><span><strong>Nearest High-Ground Safe Zone</strong><small>{safeGround.name} · {safeGround.elevation_m} m elevation</small></span></div></Popup>
              </Marker>
            )}
            {activeTool === "route" && routeData && (
              <>
                {routeOptions.map((option, idx) => idx === safeRouteIdx ? null : (
                  <Polyline
                    key={option.route_id || `alt-${idx}`}
                    positions={option.coordinates}
                    eventHandlers={{ click: () => setSelectedRouteIdx(idx) }}
                    pathOptions={{
                      color: (option.active_report_count || 0) > 0 || option.risk_level === "HIGH" ? "#ef4444" : "#94a3b8",
                      weight: 4,
                      opacity: 0.72,
                      dashArray: "8 8",
                    }}
                  />
                ))}
                {activeRoute?.coordinates && (
                  <Polyline
                    key={activeRoute.route_id || "selected-route"}
                    positions={activeRoute.coordinates}
                    pathOptions={{
                      color: activeRoute.risk_level === "HIGH" ? "#dc2626" : activeRoute.risk_level === "MEDIUM" ? "#f59e0b" : "#0ea5e9",
                      weight: 6,
                      opacity: 0.95,
                    }}
                  />
                )}
                {routeReports.map((rep) => (
                  <Circle
                    key={`hazard-ring-${rep.id || rep.ticket_code}`}
                    center={[rep.lat, rep.lng]}
                    radius={180}
                    interactive={false}
                    pathOptions={{
                      color: rep.severity === "CRITICAL" ? "#ef4444" : "#f59e0b",
                      fillColor: rep.severity === "CRITICAL" ? "#ef4444" : "#f59e0b",
                      fillOpacity: 0.16,
                      weight: 2,
                      dashArray: "4 5",
                    }}
                  />
                ))}
                <Marker position={[routeStart.lat, routeStart.lng]} icon={startIcon}><Popup>Route start: {routeStart.name}</Popup></Marker>
                <Marker position={[routeEnd.lat, routeEnd.lng]} icon={endIcon}><Popup>Destination: {routeEnd.name}</Popup></Marker>
              </>
            )}
            <DrainReportMarkers reports={reports} />
            {activeTool === "food" && centersData.centers.map((center) => (
              <Marker key={`map-${center.id}`} position={[center.lat, center.lng]} icon={makeCenterIcon(center.category)}>
                <Popup>
                  <strong>{center.name}</strong><br />
                  {center.sublabel} · {center.status}<br />
                  {formatDistanceLabel(center.distance_m)}
                  {center.phone_tel && (<><br /><a href={`tel:${center.phone_tel}`}>Call {center.phone}</a></>)}
                </Popup>
              </Marker>
            ))}
            {livePosition && (
              <>
                <Circle
                  center={[livePosition.lat, livePosition.lng]}
                  radius={livePosition.accuracy || 30}
                  interactive={false}
                  pathOptions={{ color: "#38bdf8", fillColor: "#38bdf8", fillOpacity: 0.14, weight: 1.5 }}
                />
                <Marker position={[livePosition.lat, livePosition.lng]} icon={liveLocationIcon} zIndexOffset={1200}>
                  <Popup>Your live location</Popup>
                </Marker>
              </>
            )}
            {demoMode && activeTool === "flood" && selectedLocation.name === DEFAULT_LOCATION.name && (
              <Marker position={DEFAULT_MAP_CENTER}><Popup>GeoDrain AI Demo Zone: Chennai, Tamil Nadu</Popup></Marker>
            )}
          </MapContainer>

          <div className="map-toolbar">
            <div className="map-heading">
              <span className="map-heading-icon"><MapPin size={16} /></span>
              <span><strong>{activeTool === "route" ? "Safe route view" : activeTool === "planner" ? `${selectedLocation.name} · plan view` : selectedLocation.name}</strong><small>{selectedLocation.lat.toFixed(4)}° N&nbsp; · &nbsp;{selectedLocation.lng.toFixed(4)}° E</small></span>
            </div>
            <div className="layer-switcher" role="group" aria-label="Map layer">
              <Layers3 size={16} aria-hidden="true" />
              <button className={mapStyle === "radar" ? "layer-active" : ""} type="button" aria-pressed={mapStyle === "radar"} onClick={() => setMapStyle("radar")}>Dark Radar</button>
              <button className={mapStyle === "street" ? "layer-active" : ""} type="button" aria-pressed={mapStyle === "street"} onClick={() => setMapStyle("street")}>Street Map</button>
              <span className="layer-divider" />
              <button className={isSatellite ? "layer-active" : ""} type="button" aria-pressed={isSatellite} onClick={() => setMapStyle("satellite")}>Satellite View</button>
            </div>
          </div>
          <div className="telemetry-strip" aria-label="Live area telemetry">
            <article><span><CloudRain size={13} />{uiText.liveRain}</span><strong>{formatWeatherValue(weather?.rain_mm, " mm", 1)} <small>· {formatWeatherValue(weather?.humidity_percent, "%")}</small></strong></article>
            <article><span><Activity size={13} />{uiText.floodProne}</span><strong>{summary?.high_risk_count ?? "—"}</strong></article>
            <article><span><MapPin size={13} />{uiText.lowestGround}</span><strong>{minElevation === null ? "—" : `${minElevation.toFixed(1)} m`}</strong></article>
            <article><span><Waves size={13} />{uiText.drainStatus}</span><strong>{drainageLoad === null ? "—" : `${drainageLoad}%`}</strong></article>
          </div>
          <div className={`map-attribution-note ${pickMode ? "map-instruction" : ""}`}>
            <span className="map-live-dot" />
            {pickMode ? `Click the map to set ${pickMode === "start" ? "start" : pickMode === "destination" ? "destination" : "report location"}` : activeTool === "route" ? "Flood-aware route comparison" : activeTool === "report" ? `${reports.length} drain tickets · hazard pins on map` : activeTool === "planner" ? `${rainfall} mm · baseline vs. intervention map` : prediction ? `${rainfall} mm · ${zones.length} ${prediction.location_name || "local"} zones` : "Loading flood scan"}
          </div>
          {activeTool === "flood" || activeTool === "planner" || activeTool === "food" || activeTool === "more" ? (
            <div className="risk-legend" aria-label="Flood risk legend"><strong>Flood risk</strong><span><i className="legend-high" />High</span><span><i className="legend-medium" />Medium</span><span><i className="legend-low" />Low</span></div>
          ) : activeTool === "route" ? (
            <>
            {isLiveTracking && liveFollowPaused && livePosition && (
              <button className="live-recenter-pill" type="button" onClick={recenterLiveMap}>
                <LocateFixed size={15} aria-hidden="true" />
                <span>Re-center</span>
              </button>
            )}
            <div className="route-map-legend"><span><i className="safe-route-key" />Selected</span><span><i className="alt-route-key" />Alternate</span><span><i className="report-active-key" />Report</span></div>
          </>
          ) : (
            <div className="report-map-legend"><span><i className="report-active-key" />Active report</span><span><i className="report-cleared-key" />Cleared</span></div>
          )}
          <div className="map-commute-controls">
            {demoMode ? (
                <button className={`rain-mode-toggle ${heavyRainTest ? "rain-mode-heavy" : ""}`} type="button" aria-pressed={heavyRainTest} onClick={toggleRainTest}>
              {heavyRainTest ? <CloudRain size={14} aria-hidden="true" /> : weatherStatus === "live" ? <Sun size={14} aria-hidden="true" /> : weatherStatus === "offline" ? <CloudSun size={14} aria-hidden="true" /> : <LoaderCircle size={14} className="loading-icon" aria-hidden="true" />}
              <span>{heavyRainTest ? "Heavy Rain Test (150mm)" : weatherStatus === "live" ? "Live Weather" : weatherStatus === "offline" ? "Weather Offline" : "Live Weather"}</span>
            </button>
              ) : (
                <span className="rain-mode-toggle rain-mode-live-only" role="status">
                  {weatherStatus === "live" ? `Live Weather · ${liveRainfallMm} mm` : weatherStatus === "offline" ? "Weather Offline" : "Loading Weather"}
                </span>
              )}
            {mapHintVisible && (
              <div className="map-first-use-hint">
                <span>Tap any road on the map to check water depth or get safe directions</span>
                <button type="button" aria-label="Dismiss map hint" onClick={() => { setMapHintVisible(false); window.localStorage.setItem("geodrain-map-hint-dismissed", "true"); }}><X size={14} /></button>
              </div>
            )}
          </div>
          {placeCard && !mobileDrawerOpen && (
            <article className="commuter-place-card" aria-label="Selected place and road safety">
              <div className="commuter-place-heading">
                <span><MapPin size={16} /><strong>{placeCard.name}</strong></span>
                <button type="button" aria-label="Close place card" onClick={() => setPlaceCard(null)}><X size={17} /></button>
              </div>
              {placeCard.nearest_road_name && placeCard.nearest_road_name !== placeCard.name && <small className="place-nearest-road">Nearest scanned road: {placeCard.nearest_road_name}</small>}
              <div className="commuter-place-metrics">
                <div><span>Elevation (Open-Meteo)</span><strong>{placeCard.elevation_m == null ? (placeCard.needsScan ? "Scanning\u2026" : "\u2014") : `${Number(placeCard.elevation_m).toFixed(1)} m`}</strong></div>
                <div><span>Estimated water</span><strong>{placeDepth == null ? "—" : `${Number(placeDepth).toFixed(1)} cm`}</strong></div>
              </div>
              <div className={`place-safety-verdict ${placeDepth == null ? "place-verdict-loading" : placeDepth >= 15 ? "place-verdict-danger" : placeDepth > 0 ? "place-verdict-caution" : "place-verdict-safe"}`}>
                <span>{placeDepth == null ? <LoaderCircle size={14} className="loading-icon" /> : placeDepth >= 15 ? <CircleAlert size={14} /> : placeDepth > 0 ? <CircleAlert size={14} /> : <ShieldCheck size={14} />}</span>
                <strong>{placeVerdict}</strong>
                {placeCard.flood_risk_score != null && <small>{placeCard.flood_risk_score}% flood risk</small>}
              </div>
              <div className="place-primary-actions">
                <button type="button" onClick={startSafeRouteToPlace}><Compass size={14} aria-hidden="true" />Safe Route Here</button>
                <button type="button" onClick={reportWaterAtPlace}><Camera size={14} aria-hidden="true" />Report Water</button>
              </div>
              <div className="community-pulse-row">
                <span>Community pulse</span>
                <button type="button" onClick={() => registerCommunityPulse("clear")}><ThumbsUp size={13} aria-hidden="true" />Road Clear <b>{placePulse?.clear || 0}</b></button>
                <button type="button" onClick={() => registerCommunityPulse("water")}><Waves size={13} aria-hidden="true" />Waterlogged <b>{placePulse?.water || 0}</b></button>
              </div>
              <button className="place-share-button" type="button" onClick={() => shareAlert(placeCard, routeData)}><Share2 size={14} />Share Alert</button>
            </article>
          )}
        </section>
      </main>
      {welcomeCard > 0 && (
        <div className="welcome-tour-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) finishWelcome(); }}>
        <aside className="welcome-tour-card" aria-live="polite" aria-label="GeoDrain welcome tour">
          <div className="welcome-tour-topline">
            <span>{language === "ta" ? "விரைவு தொடக்கம்" : "QUICK START"}</span>
            <strong>{welcomeCard} / 3</strong>
          </div>
          <h2>{language === "ta" ? [
            "",
            "எந்தத் தெருவையும் சோதிக்கவும்",
            "பாதுகாப்பான வழியைத் தேர்க",
            "உங்கள் பகுதியில் உதவுங்கள்",
          ][welcomeCard] : [
            "",
            "Check any road",
            "Find a safer route",
            "Help your neighborhood",
          ][welcomeCard]}</h2>
          <p>{language === "ta" ? [
            "",
            "ஒரு தெருவைத் தேடுங்கள் அல்லது தட்டினால் மழை மற்றும் வெள்ள ஆபத்தைப் பார்க்கலாம்.",
            "வெள்ளத்தில் மூழ்கிய பகுதிகளைத் தவிர்க்க பாதுகாப்பான வழியைப் பயன்படுத்துங்கள்.",
            "மழை நீர் தேக்கம் அல்லது அடைபட்ட வடிகால்களை உடனே புகார் செய்யுங்கள்.",
          ][welcomeCard] : [
            "",
            "Search or tap a street to see rain and flood risk.",
            "Use Safe Route to avoid waterlogged areas.",
            "Report waterlogging or blocked drains quickly.",
          ][welcomeCard]}</p>
          <div className="welcome-tour-actions">
            <button type="button" className="welcome-tour-skip" onClick={finishWelcome}>{language === "ta" ? "தவிர்" : "Skip"}</button>
            {welcomeCard < 3 ? (
              <button type="button" className="welcome-tour-next" onClick={() => setWelcomeCard((card) => card + 1)}>{language === "ta" ? "அடுத்து" : "Next"}</button>
            ) : (
              <button type="button" className="welcome-tour-next" onClick={finishWelcome}>{language === "ta" ? "சரி" : "Got it"}</button>
            )}
          </div>
        </aside>
        </div>
      )}
      {demoStep > 0 && (
        <aside className="pitch-demo-card" aria-live="polite" aria-label="GeoDrain quick tour">
          <div className="pitch-demo-topline"><span><Compass size={14} />{language === "ta" ? "விரைவு வழிகாட்டி" : "QUICK TOUR"}</span><strong>{language === "ta" ? "அடி" : "STEP"} {demoStep} / 4</strong></div>
          <h2>{[
            "",
            "Monsoon stress test",
            "Flood-aware safe routing",
            "AI drain reports and crew response",
            "Plan a more resilient city",
          ][demoStep]}</h2>
          <p>{[
            "",
            "Chennai is showing a 150 mm monsoon scenario. Red zones identify streets with the highest estimated flood exposure.",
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
