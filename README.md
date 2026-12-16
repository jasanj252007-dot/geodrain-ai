# GeoDrain AI

**Urban Waterlogging & Micro-Climate Resilience**

GeoDrain AI is a portable, open-access software demonstration for exploring localized flood exposure, weather, safer routes, citizen drain reports, and municipal resilience planning across Tamil Nadu. It combines a FastAPI service, a React dashboard, OpenStreetMap/OSRM/Open-Meteo data, and a local SQLite report store.

> Risk, elevation fallback, image verification, cooling, and route-depth values are estimates for demonstration. They are not a substitute for surveyed engineering data, emergency instructions, or a trained computer-vision model.

## Project Overview

The dashboard opens at Avadi / Vel Tech and can search or jump to cities across Tamil Nadu. Users can inspect rainfall scenarios on a Leaflet map, compare flood-aware routes, submit drain reports without an account, and use the worker tracker to assign crews and record clearance. City Planner Mode estimates how drainage upgrades, permeable surfaces, and tree canopy could change modeled zone risk.

Reports and demo tickets are stored locally in `backend/geodrain.db`. The database and its three initial Avadi examples are created automatically when the backend starts; no database setup or credentials are required.

## SDG Alignment

- **UN SDG 11: Sustainable Cities and Communities.** The app demonstrates urban resilience planning, citizen reporting, drain maintenance workflows, and flood-aware route exploration.
- **UN SDG 13: Climate Action.** Rainfall scenarios and green-canopy planning help communicate climate adaptation options and urban heat mitigation.

These are project goals and educational alignments, not claims of measured SDG impact.

## Tech Stack

- **Frontend:** React, Vite, Tailwind CSS, Leaflet, React Leaflet, Lucide icons
- **Backend:** Python 3, FastAPI, Uvicorn, Python standard library
- **Local persistence:** SQLite through Python's built-in `sqlite3`
- **Open data services:** Open-Meteo Forecast, Geocoding and Elevation; OpenStreetMap Overpass; OSRM public routing
- **Map layers:** OpenStreetMap tiles and Esri World Imagery

No login, password, API key, or additional Python package is required for the project features. Internet access is used for live map tiles and external open-data services; local fallback behavior is provided where supported.

## Features

- Tamil Nadu city search, quick locations, map-click scans, and dynamic weather
- Flood-risk zones, rainfall simulation, heat-island estimates, and high-ground hints
- Normal and lower-risk route comparison with map-pickable endpoints
- Citizen drain photo reports with deterministic image-signature verification
- Worker crew assignment, ticket progression, and local SQLite persistence
- City Planner intervention sliders, before/after impacts, and prioritized zone recommendations
- VISAI guided pitch walkthrough and downloadable municipal action report

## Setup: Windows

Use Python 3.10+ and Node.js 20.19+ (Node.js 22 LTS is recommended). Open two PowerShell terminals at the repository root and leave both running.

**Step 1: Start the backend (Terminal 1)**

```powershell
cd backend
py -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
python -m uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

If PowerShell prevents environment activation, run `Set-ExecutionPolicy -ExecutionPolicy RemoteSigned -Scope CurrentUser` once, then activate the environment again.

**Step 2: Start the frontend (Terminal 2)**

```powershell
cd frontend
npm install
Copy-Item .env.example .env
npm run dev
```

**Step 3: Open the app**

Visit `http://localhost:5173`. The API documentation is at `http://localhost:8000/docs`; its health check is `http://localhost:8000/api/health`.

## Setup: macOS / Linux

Use Python 3.10+ and Node.js 20.19+ (Node.js 22 LTS is recommended). Open two terminals at the repository root and leave both running.

**Step 1: Start the backend (Terminal 1)**

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
python -m uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

**Step 2: Start the frontend (Terminal 2)**

```bash
cd frontend
npm install
cp .env.example .env
npm run dev
```

**Step 3: Open the app**

Visit `http://localhost:5173`. The API documentation is at `http://localhost:8000/docs`; its health check is `http://localhost:8000/api/health`.

## Configuration and Data

The frontend defaults to `http://127.0.0.1:8000` if `frontend/.env` is absent. Copy `frontend/.env.example` to `frontend/.env` only when changing that local API address. The backend's root `.env.example` documents its starter settings. Environment files, virtual environments, build output, and local database files are ignored by Git.
