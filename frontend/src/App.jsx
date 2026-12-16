import { useEffect, useState } from "react";
import L from "leaflet";
import {
  MapContainer,
  Marker,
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
  Compass,
  Layers3,
  MapPin,
  Route,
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

function RecenterMap({ request }) {
  const map = useMap();

  useEffect(() => {
    if (request > 0) {
      map.flyTo(CAMPUS_CENTER, CAMPUS_ZOOM, { duration: 0.8 });
    }
  }, [map, request]);

  return null;
}

function App() {
  const [backendStatus, setBackendStatus] = useState("checking");
  const [mapStyle, setMapStyle] = useState("street");
  const [recenterRequest, setRecenterRequest] = useState(0);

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

  const isSatellite = mapStyle === "satellite";
  const tileUrl = isSatellite
    ? "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"
    : "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png";
  const tileAttribution = isSatellite
    ? 'Tiles &copy; Esri &mdash; Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community'
    : '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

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
            {tools.map(({ number, label, description, icon: Icon }) => (
              <article className="tool-item" key={number}>
                <span className="tool-icon"><Icon size={18} strokeWidth={1.8} /></span>
                <span className="tool-copy">
                  <span className="tool-name">{label}</span>
                  <span className="tool-description">{description}</span>
                </span>
                <span className="coming-label">Coming in<br />Next Steps</span>
              </article>
            ))}
          </div>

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
            Demo zone selected
          </div>
        </section>
      </main>
    </div>
  );
}

export default App;
