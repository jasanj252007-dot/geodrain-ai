import { useEffect, useState } from "react";
import L from "leaflet";
import {
  MapContainer,
  Marker,
  Circle,
  Polyline,
  Popup,
  TileLayer,
  useMap,
} from "react-leaflet";
import {
  Activity,
  ArrowUpRight,
  Building2,
  Check,
  CircleHelp,
  CloudRain,
  CloudSun,
  Compass,
  Droplets,
  LoaderCircle,
  Layers3,
  MapPin,
  Route,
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
const CAMPUS_CENTER = [13.177, 80.0975];
const CAMPUS_ZOOM = 14;

L.Icon.Default.mergeOptions({
  iconRetinaUrl: markerIconRetinaUrl,
  iconUrl: markerIconUrl,
  shadowUrl: markerShadowUrl,
});

const tools = [
  {
    number: "01",
    label: "Flood Risk Simulator",
    description: "Explore rainfall scenarios",
    icon: CloudRain,
  },
  {
    number: "02",
    label: "Safe Route Finder",
    description: "Find safer ways across the city",
    icon: Route,
  },
  {
    number: "03",
    label: "Report Blocked Drain",
    description: "Flag an issue for the community",
    icon: Waves,
  },
  {
    number: "04",
    label: "City Planner Mode",
    description: "Review resilience priorities",
    icon: Building2,
  },
];

const rainfallPresets = [
  { label: "Light (20mm)", value: 20 },
  { label: "Heavy (80mm)", value: 80 },
  { label: "Cyclone (160mm)", value: 160 },
];

const riskColors = {
  HIGH: "#d84b45",
  MEDIUM: "#d99a22",
  LOW: "#27845b",
};

function formatWeatherValue(value, unit, decimals = 0) {
  return Number.isFinite(value) ? `${Number(value).toFixed(decimals)}${unit}` : "—";
}

function RecenterMap({ request }) {
  const map = useMap();

  useEffect(() => {
    if (request > 0) {
      map.flyTo(CAMPUS_CENTER, CAMPUS_ZOOM, { duration: 0.8 });
    }
  }, [map, request]);

  return null;
}

function RiskZones({ zones }) {
  if (zones.length === 0) return null;

  return (
    <>
      {zones.length > 1 && (
        <Polyline
          positions={zones.map((zone) => [zone.lat, zone.lng])}
          pathOptions={{ color: "#496b59", weight: 2, opacity: 0.48, dashArray: "5 7" }}
          interactive={false}
        />
      )}
      {zones.map((zone) => {
        const color = riskColors[zone.risk_level] || riskColors.LOW;
        return (
          <Circle
            key={zone.name}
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
                  <span>{zone.risk_level} RISK</span>
                  <strong>{zone.flood_risk_score}%</strong>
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

function App() {
  const [backendStatus, setBackendStatus] = useState("checking");
  const [mapStyle, setMapStyle] = useState("street");
  const [recenterRequest, setRecenterRequest] = useState(0);
  const [rainfall, setRainfall] = useState(50);
  const [prediction, setPrediction] = useState(null);
  const [predictionStatus, setPredictionStatus] = useState("loading");
  const [weather, setWeather] = useState(null);
  const [weatherStatus, setWeatherStatus] = useState("idle");

  useEffect(() => {
    const controller = new AbortController();

    fetch(`${API_URL}/api/health`, { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error("Health check failed");
        return response.json();
      })
      .then((data) => {
        setBackendStatus(data.status === "ok" ? "connected" : "offline");
      })
      .catch((error) => {
        if (error.name !== "AbortError") setBackendStatus("offline");
      });

    return () => controller.abort();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => {
      setPredictionStatus("loading");
      fetch(`${API_URL}/api/flood/predict?rainfall_mm=${rainfall}`, {
        signal: controller.signal,
      })
        .then((response) => {
          if (!response.ok) throw new Error("Risk prediction failed");
          return response.json();
        })
        .then((data) => {
          setPrediction(data);
          setPredictionStatus("ready");
        })
        .catch((error) => {
          if (error.name !== "AbortError") setPredictionStatus("offline");
        });
    }, 140);

    return () => {
      window.clearTimeout(timeoutId);
      controller.abort();
    };
  }, [rainfall]);

  async function fetchWeather() {
    setWeatherStatus("loading");
    try {
      const response = await fetch(`${API_URL}/api/weather/live`);
      if (!response.ok) throw new Error("Weather request failed");
      const data = await response.json();
      setWeather(data);
      setWeatherStatus(data.weather_status === "LIVE" ? "live" : "offline");
    } catch {
      setWeather({
        temperature_c: null,
        rain_mm: null,
        humidity_percent: null,
      });
      setWeatherStatus("offline");
    }
  }

  const isSatellite = mapStyle === "satellite";
  const tileUrl = isSatellite
    ? "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"
    : "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png";
  const tileAttribution = isSatellite
    ? 'Tiles &copy; Esri &mdash; Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community'
    : '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
  const zones = prediction?.zones || [];
  const summary = prediction?.summary;

  return (
    <div className="app-shell antialiased">
      <header className="topbar">
        <a className="brand" href="#home" aria-label="GeoDrain AI home">
          <span className="brand-mark" aria-hidden="true">
            <Activity size={21} strokeWidth={2.2} />
          </span>
          <span className="brand-copy">
            <span className="brand-title">GeoDrain <span>AI</span></span>
            <span className="brand-subtitle">
              Urban Waterlogging &amp; Micro-Climate Resilience
            </span>
          </span>
        </a>
        <div
          className={`connection-status status-${backendStatus}`}
          role="status"
          aria-live="polite"
        >
          <span className="status-dot" />
          {backendStatus === "connected" && <Check size={14} />}
          {backendStatus === "offline" && <WifiOff size={14} />}
          {backendStatus === "checking"
            ? "Checking backend"
            : backendStatus === "connected"
              ? "Backend Connected"
              : "Backend Offline"}
        </div>
      </header>

      <main className="workspace" id="home">
        <aside className="sidebar" aria-label="Dashboard tools">
          <div className="sidebar-heading">
            <div>
              <p className="eyebrow">AVADI, CHENNAI</p>
              <h1>Resilience dashboard</h1>
            </div>
            <span className="location-icon" aria-hidden="true">
              <MapPin size={17} />
            </span>
          </div>

          <section className="location-panel" aria-label="Selected map area">
            <div className="location-panel-icon"><Compass size={18} /></div>
            <div className="location-details">
              <span className="location-label">FOCUS AREA</span>
              <strong>Vel Tech campus</strong>
              <span>Avadi · Tamil Nadu</span>
            </div>
            <span className="focus-indicator" title="Current map focus" />
          </section>

          <div className="tools-heading">
            <h2>Resilience tools</h2>
            <span>04</span>
          </div>
          <div className="tool-list">
            {tools.map(({ number, label, description, icon: Icon }) =>
              number === "01" ? (
                <button
                  className="tool-item tool-button tool-active"
                  key={number}
                  type="button"
                  aria-controls="simulator-panel"
                  aria-expanded="true"
                  onClick={() => document.getElementById("simulator-panel")?.scrollIntoView({ behavior: "smooth", block: "nearest" })}
                >
                  <span className="tool-icon"><Icon size={18} strokeWidth={1.8} /></span>
                  <span className="tool-copy">
                    <span className="tool-name">{label}</span>
                    <span className="tool-description">{description}</span>
                  </span>
                  <span className="active-label">ACTIVE</span>
                </button>
              ) : (
                <article className="tool-item" key={number}>
                  <span className="tool-icon"><Icon size={18} strokeWidth={1.8} /></span>
                  <span className="tool-copy">
                    <span className="tool-name">{label}</span>
                    <span className="tool-description">{description}</span>
                  </span>
                  <span className="coming-label">Coming in<br />Next Steps</span>
                </article>
              ),
            )}
          </div>

          <section className="simulator-panel" id="simulator-panel" aria-label="Flood risk simulator">
            <div className="simulator-section-heading">
              <span className="simulator-heading-icon"><CloudSun size={16} /></span>
              <div>
                <h2>Live Avadi weather</h2>
                <p>Current local conditions</p>
              </div>
            </div>
            <button
              className="weather-fetch-button"
              type="button"
              onClick={fetchWeather}
              disabled={weatherStatus === "loading"}
            >
              {weatherStatus === "loading" ? (
                <LoaderCircle size={15} className="loading-icon" />
              ) : (
                <CloudSun size={15} />
              )}
              {weatherStatus === "loading" ? "Fetching weather..." : "Fetch Live Avadi Weather"}
            </button>
            <div className="weather-metrics" aria-live="polite">
              <div className="weather-metric">
                <Thermometer size={14} />
                <span>Temperature</span>
                <strong>{formatWeatherValue(weather?.temperature_c, "°C", 1)}</strong>
              </div>
              <div className="weather-metric">
                <CloudRain size={14} />
                <span>Rainfall</span>
                <strong>{formatWeatherValue(weather?.rain_mm, " mm", 1)}</strong>
              </div>
              <div className="weather-metric">
                <Droplets size={14} />
                <span>Humidity</span>
                <strong>{formatWeatherValue(weather?.humidity_percent, "%")}</strong>
              </div>
            </div>
            <p className={`weather-note weather-${weatherStatus}`} role="status">
              {weatherStatus === "live"
                ? "Live data from Open-Meteo"
                : weatherStatus === "offline"
                  ? "Live weather is currently unavailable"
                  : "Fetch current conditions when needed"}
            </p>

            <div className="simulator-divider" />
            <div className="rainfall-heading">
              <div>
                <h2>Rainfall simulator</h2>
                <p>Adjust rainfall to update zone risk</p>
              </div>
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
              onChange={(event) => setRainfall(Number(event.target.value))}
            />
            <div className="slider-scale"><span>0 mm</span><span>200 mm</span></div>
            <div className="rainfall-presets" aria-label="Rainfall presets">
              {rainfallPresets.map((preset) => (
                <button
                  className={rainfall === preset.value ? "preset-active" : ""}
                  key={preset.value}
                  type="button"
                  aria-pressed={rainfall === preset.value}
                  onClick={() => setRainfall(preset.value)}
                >
                  {preset.label}
                </button>
              ))}
            </div>

            <div className="risk-summary-card" aria-live="polite">
              <div className="risk-summary-title">
                <span>Zone risk summary</span>
                {predictionStatus === "loading" && <LoaderCircle size={13} className="loading-icon" />}
                {predictionStatus === "offline" && <span className="risk-error">Unavailable</span>}
              </div>
              <div className="risk-counts">
                <div className="risk-count risk-high"><strong>{summary?.high_risk_count ?? "—"}</strong><span>High</span></div>
                <div className="risk-count risk-medium"><strong>{summary?.medium_risk_count ?? "—"}</strong><span>Medium</span></div>
                <div className="risk-count risk-low"><strong>{summary?.low_risk_count ?? "—"}</strong><span>Safe</span></div>
              </div>
              <div className="average-risk">
                <span>Average flood risk</span>
                <strong>{summary ? `${summary.avg_risk_score}%` : "—"}</strong>
              </div>
            </div>
          </section>

          <div className="sidebar-spacer" />
          <button
            className="recenter-button"
            type="button"
            onClick={() => setRecenterRequest((request) => request + 1)}
          >
            <Compass size={17} />
            <span>Recenter to Vel Tech / Avadi</span>
            <ArrowUpRight className="button-arrow" size={15} />
          </button>
          <div className="sidebar-footnote">
            <CircleHelp size={14} />
            <span>Map data is for demonstration purposes.</span>
          </div>
        </aside>

        <section className="map-panel" aria-label="Interactive map of Avadi">
          <MapContainer
            center={CAMPUS_CENTER}
            zoom={CAMPUS_ZOOM}
            zoomControl={false}
            className="leaflet-map"
            scrollWheelZoom
          >
            <TileLayer
              key={mapStyle}
              attribution={tileAttribution}
              url={tileUrl}
              maxZoom={19}
            />
            <RecenterMap request={recenterRequest} />
            <RiskZones zones={zones} />
            <Marker position={CAMPUS_CENTER}>
              <Popup>GeoDrain AI Demo Zone: Avadi, Chennai</Popup>
            </Marker>
          </MapContainer>

          <div className="map-toolbar">
            <div className="map-heading">
              <span className="map-heading-icon"><MapPin size={16} /></span>
              <span>
                <strong>Avadi, Chennai</strong>
                <small>13.1770° N&nbsp; · &nbsp;80.0975° E</small>
              </span>
            </div>
            <div className="layer-switcher" role="group" aria-label="Map layer">
              <Layers3 size={16} aria-hidden="true" />
              <button
                className={!isSatellite ? "layer-active" : ""}
                type="button"
                aria-pressed={!isSatellite}
                onClick={() => setMapStyle("street")}
              >
                Street Map
              </button>
              <span className="layer-divider" />
              <button
                className={isSatellite ? "layer-active" : ""}
                type="button"
                aria-pressed={isSatellite}
                onClick={() => setMapStyle("satellite")}
              >
                Satellite View
              </button>
            </div>
          </div>

          <div className="map-attribution-note">
            <span className="map-live-dot" />
            {prediction ? `${rainfall} mm scenario · ${zones.length} zones` : "Loading zone risk"}
          </div>

          <div className="risk-legend" aria-label="Flood risk legend">
            <strong>Flood risk</strong>
            <span><i className="legend-high" />High</span>
            <span><i className="legend-medium" />Medium</span>
            <span><i className="legend-low" />Low</span>
          </div>
        </section>
      </main>
    </div>
  );
}

export default App;
