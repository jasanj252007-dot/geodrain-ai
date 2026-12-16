# GeoDrain AI

GeoDrain AI is a pure-software predictive urban waterlogging application. The repository contains a FastAPI backend and a React + Vite dashboard with an interactive Avadi map.

## Run locally

Install Python 3.10 or newer and Node.js 20.19 or newer. Open two terminals at the repository root and keep both servers running.

### Windows PowerShell

**Terminal 1 - Backend**

```powershell
cd backend
py -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
python -m uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

If PowerShell blocks virtual environment activation, run `Set-ExecutionPolicy -ExecutionPolicy RemoteSigned -Scope CurrentUser` once, then activate the environment again.

**Terminal 2 - Frontend**

```powershell
cd frontend
npm install
Copy-Item .env.example .env
npm run dev
```

### macOS / Linux

**Terminal 1 - Backend**

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
python -m uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

**Terminal 2 - Frontend**

```bash
cd frontend
npm install
cp .env.example .env
npm run dev
```

The dashboard will be available at `http://localhost:5173`, and the API at `http://localhost:8000`. The frontend defaults to `http://127.0.0.1:8000` if its local `.env` file is absent. Its health badge checks `GET /api/health` on load.

Check that the backend is running by opening `http://localhost:8000/api/health`; the response should be:

```json
{
  "status": "ok",
  "app": "GeoDrain AI",
  "message": "Backend is running smoothly"
}
```

Interactive API documentation is available at `http://localhost:8000/docs`.

## Configuration

The backend's root `.env.example` contains server configuration placeholders. The frontend's `frontend/.env.example` sets `VITE_API_URL=http://127.0.0.1:8000`. Copy each example to `.env` in its own directory when configuring local values. `.env` files are ignored by Git; the examples are safe to commit.
