import sqlite3
import uuid
from datetime import datetime, timedelta, timezone

DB_PATH = __file__.replace("/app/database.py", "/geodrain.db").replace(
    "\\app\\database.py", "\\geodrain.db"
)
REPORT_STATUSES = ("REPORTED", "WORKER_ASSIGNED", "CLEANING_IN_PROGRESS", "CLEARED")


def _connect():
    connection = sqlite3.connect(DB_PATH)
    connection.row_factory = sqlite3.Row
    return connection


def _serialize(row):
    report = dict(row)
    report["ai_verified"] = bool(report["ai_verified"])
    return report


def initialize_database():
    connection = _connect()
    try:
        connection.execute(
            """CREATE TABLE IF NOT EXISTS drain_reports (
                id TEXT PRIMARY KEY,
                ticket_code TEXT NOT NULL UNIQUE,
                location_name TEXT NOT NULL,
                lat REAL NOT NULL,
                lng REAL NOT NULL,
                issue_type TEXT NOT NULL CHECK (issue_type IN (
                    'Plastic/Garbage Clog', 'Overflowing Storm Drain',
                    'Stagnant Road Water', 'Damaged Grating'
                )),
                description TEXT NOT NULL DEFAULT '',
                photo_data TEXT NOT NULL,
                ai_verified INTEGER NOT NULL CHECK (ai_verified IN (0, 1)),
                ai_detected_label TEXT NOT NULL,
                ai_confidence REAL NOT NULL CHECK (ai_confidence >= 0 AND ai_confidence <= 100),
                severity TEXT NOT NULL CHECK (severity IN ('CRITICAL', 'MODERATE')),
                status TEXT NOT NULL CHECK (status IN (
                    'REPORTED', 'WORKER_ASSIGNED', 'CLEANING_IN_PROGRESS', 'CLEARED'
                )),
                assigned_crew TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL
            )"""
        )
        connection.execute(
            "CREATE INDEX IF NOT EXISTS idx_drain_reports_created_at ON drain_reports(created_at DESC)"
        )
        count = connection.execute("SELECT COUNT(*) FROM drain_reports").fetchone()[0]
        if count == 0:
            now = datetime.now(timezone.utc)
            reports = [
                (
                    "GD-1042", "T. Nagar Bus Terminus Road, Chennai", 13.0418, 80.2341,
                    "Plastic/Garbage Clog", "Plastic and leaves covering the roadside drain inlet.",
                    "sample:blocked-drain", 1, "Blocked Storm Drain & Surface Waterlogging",
                    94.2, "CRITICAL", "REPORTED", "", now - timedelta(minutes=18),
                ),
                (
                    "GD-1041", "Palayamkottai High Ground Road, Tirunelveli", 8.7139, 77.7567,
                    "Overflowing Storm Drain", "Water is backing up near the lake bund after rainfall.",
                    "sample:overflowing-drain", 1, "Overflowing Storm Drain & Road Water",
                    91.7, "CRITICAL", "CLEANING_IN_PROGRESS", "Rapid Drain Response Crew #1",
                    now - timedelta(hours=2, minutes=12),
                ),
                (
                    "GD-1040", "Simmakkal Main Road, Madurai", 9.9252, 78.1198,
                    "Damaged Grating", "A damaged grate was replaced and the drain cleared.",
                    "sample:cleared-drain", 1, "Damaged Drain Grating",
                    88.6, "MODERATE", "CLEARED", "Desilting Unit #3",
                    now - timedelta(days=1, hours=3),
                ),
            ]
            connection.executemany(
                """INSERT INTO drain_reports (
                    id, ticket_code, location_name, lat, lng, issue_type, description,
                    photo_data, ai_verified, ai_detected_label, ai_confidence, severity,
                    status, assigned_crew, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                [
                    (
                        uuid.uuid4().hex,
                        ticket_code,
                        location_name,
                        lat,
                        lng,
                        issue_type,
                        description,
                        photo_data,
                        ai_verified,
                        label,
                        confidence,
                        severity,
                        status,
                        crew,
                        created_at.isoformat(),
                    )
                    for (
                        ticket_code, location_name, lat, lng, issue_type, description,
                        photo_data, ai_verified, label, confidence, severity, status, crew,
                        created_at,
                    ) in reports
                ],
            )
        connection.commit()
    finally:
        connection.close()


def create_report(report):
    initialize_database()
    connection = _connect()
    try:
        connection.execute("BEGIN IMMEDIATE")
        next_number = connection.execute(
            "SELECT COALESCE(MAX(CAST(SUBSTR(ticket_code, 4) AS INTEGER)), 1041) + 1 FROM drain_reports"
        ).fetchone()[0]
        ticket_code = f"GD-{next_number}"
        report_id = uuid.uuid4().hex
        created_at = datetime.now(timezone.utc).isoformat()
        connection.execute(
            """INSERT INTO drain_reports (
                id, ticket_code, location_name, lat, lng, issue_type, description,
                photo_data, ai_verified, ai_detected_label, ai_confidence, severity,
                status, assigned_crew, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (
                report_id,
                ticket_code,
                report["location_name"],
                report["lat"],
                report["lng"],
                report["issue_type"],
                report["description"],
                report["photo_data"],
                int(report["ai_verified"]),
                report["ai_detected_label"],
                report["ai_confidence"],
                report["severity"],
                "REPORTED",
                "",
                created_at,
            ),
        )
        connection.commit()
        row = connection.execute("SELECT * FROM drain_reports WHERE id = ?", (report_id,)).fetchone()
        return _serialize(row)
    finally:
        connection.close()


def list_reports():
    initialize_database()
    connection = _connect()
    try:
        rows = connection.execute(
            "SELECT * FROM drain_reports ORDER BY created_at DESC, ticket_code DESC"
        ).fetchall()
        return [_serialize(row) for row in rows]
    finally:
        connection.close()


def get_report(report_id):
    initialize_database()
    connection = _connect()
    try:
        row = connection.execute("SELECT * FROM drain_reports WHERE id = ?", (report_id,)).fetchone()
        return None if row is None else _serialize(row)
    finally:
        connection.close()


def update_report(report_id, status=None, assigned_crew=None):
    initialize_database()
    connection = _connect()
    try:
        current = connection.execute(
            "SELECT * FROM drain_reports WHERE id = ?", (report_id,)
        ).fetchone()
        if current is None:
            return None
        next_status = status if status is not None else current["status"]
        next_crew = assigned_crew if assigned_crew is not None else current["assigned_crew"]
        connection.execute(
            "UPDATE drain_reports SET status = ?, assigned_crew = ? WHERE id = ?",
            (next_status, next_crew, report_id),
        )
        connection.commit()
        updated = connection.execute(
            "SELECT * FROM drain_reports WHERE id = ?", (report_id,)
        ).fetchone()
        return _serialize(updated)
    finally:
        connection.close()


def report_summary(reports):
    return {
        "open_count": sum(report["status"] in ("REPORTED", "WORKER_ASSIGNED") for report in reports),
        "in_progress_count": sum(report["status"] == "CLEANING_IN_PROGRESS" for report in reports),
        "cleared_count": sum(report["status"] == "CLEARED" for report in reports),
    }
