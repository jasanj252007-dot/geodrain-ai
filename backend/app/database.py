import os
import sqlite3
import uuid
from datetime import datetime, timedelta, timezone

DB_PATH = os.path.join(
    os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
    "geodrain.db",
)
REPORT_STATUSES = ("REPORTED", "WORKER_ASSIGNED", "CLEANING_IN_PROGRESS", "CLEARED")
CENTER_CATEGORIES = ("shelter", "food", "medical", "water")
CENTER_STATUSES = ("OPEN", "LIMITED", "CLOSED", "UNKNOWN")
_initialized_targets = set()


def _get_database_url():
    url = os.getenv("DATABASE_URL", "").strip()
    if url.startswith("postgres://"):
        url = "postgresql://" + url[len("postgres://"):]
    return url


def _is_postgres():
    return _get_database_url().startswith("postgresql://")


def database_backend():
    return "postgres" if _is_postgres() else "sqlite"


def _sql(query, using_pg):
    return query.replace("?", "%s") if using_pg else query


def _connect():
    if _is_postgres():
        import psycopg
        from psycopg.rows import dict_row

        return psycopg.connect(_get_database_url(), row_factory=dict_row), True
    connection = sqlite3.connect(DB_PATH)
    connection.row_factory = sqlite3.Row
    return connection, False


def _safe_rollback(connection):
    try:
        connection.rollback()
    except Exception:
        pass


def _serialize(row):
    report = dict(row)
    report["ai_verified"] = bool(report["ai_verified"])
    return report


def initialize_database(force=False):
    using_pg_env = _is_postgres()
    target = _get_database_url() if using_pg_env else DB_PATH
    if not force and target in _initialized_targets:
        return

    connection, using_pg = _connect()
    try:
        float_type = "DOUBLE PRECISION" if using_pg else "REAL"
        if using_pg:
            connection.execute("SELECT pg_advisory_xact_lock(1042000)")
        connection.execute(
            f"""CREATE TABLE IF NOT EXISTS drain_reports (
                id TEXT PRIMARY KEY,
                ticket_code TEXT NOT NULL UNIQUE,
                location_name TEXT NOT NULL,
                lat {float_type} NOT NULL,
                lng {float_type} NOT NULL,
                issue_type TEXT NOT NULL CHECK (issue_type IN (
                    'Plastic/Garbage Clog', 'Overflowing Storm Drain',
                    'Stagnant Road Water', 'Damaged Grating'
                )),
                description TEXT NOT NULL DEFAULT '',
                photo_data TEXT NOT NULL,
                ai_verified INTEGER NOT NULL CHECK (ai_verified IN (0, 1)),
                ai_detected_label TEXT NOT NULL,
                ai_confidence {float_type} NOT NULL CHECK (ai_confidence >= 0 AND ai_confidence <= 100),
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
        connection.execute(
            f"""CREATE TABLE IF NOT EXISTS safe_centers (
                id TEXT PRIMARY KEY,
                osm_ref TEXT UNIQUE,
                name TEXT NOT NULL,
                category TEXT NOT NULL CHECK (category IN ('shelter', 'food', 'medical', 'water')),
                lat {float_type} NOT NULL,
                lng {float_type} NOT NULL,
                address TEXT NOT NULL DEFAULT '',
                phone TEXT NOT NULL DEFAULT '',
                opening_hours TEXT NOT NULL DEFAULT '',
                status TEXT NOT NULL CHECK (status IN ('OPEN', 'LIMITED', 'CLOSED', 'UNKNOWN')),
                notes TEXT NOT NULL DEFAULT '',
                verified INTEGER NOT NULL DEFAULT 0 CHECK (verified IN (0, 1)),
                source TEXT NOT NULL DEFAULT 'community',
                updated_at TEXT NOT NULL
            )"""
        )
        connection.execute(
            "CREATE INDEX IF NOT EXISTS idx_safe_centers_category ON safe_centers(category)"
        )
        count = connection.execute(
            "SELECT COUNT(*) AS total FROM drain_reports"
        ).fetchone()["total"]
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
            insert_sql = _sql(
                """INSERT INTO drain_reports (
                    id, ticket_code, location_name, lat, lng, issue_type, description,
                    photo_data, ai_verified, ai_detected_label, ai_confidence, severity,
                    status, assigned_crew, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                using_pg,
            )
            for (
                ticket_code, location_name, lat, lng, issue_type, description,
                photo_data, ai_verified, label, confidence, severity, status, crew,
                created_at,
            ) in reports:
                connection.execute(
                    insert_sql,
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
                    ),
                )
        connection.commit()
        _initialized_targets.add(target)
    except Exception:
        _safe_rollback(connection)
        raise
    finally:
        connection.close()


def create_report(report):
    initialize_database()
    connection, using_pg = _connect()
    try:
        if using_pg:
            connection.execute("SELECT pg_advisory_xact_lock(1042001)")
        else:
            connection.execute("BEGIN IMMEDIATE")
        next_number = connection.execute(
            "SELECT COALESCE(MAX(CAST(SUBSTR(ticket_code, 4) AS INTEGER)), 1041) + 1 AS next_num FROM drain_reports"
        ).fetchone()["next_num"]
        ticket_code = f"GD-{next_number}"
        report_id = uuid.uuid4().hex
        created_at = datetime.now(timezone.utc).isoformat()
        insert_sql = _sql(
            """INSERT INTO drain_reports (
                id, ticket_code, location_name, lat, lng, issue_type, description,
                photo_data, ai_verified, ai_detected_label, ai_confidence, severity,
                status, assigned_crew, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            using_pg,
        )
        connection.execute(
            insert_sql,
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
        row = connection.execute(
            _sql("SELECT * FROM drain_reports WHERE id = ?", using_pg),
            (report_id,),
        ).fetchone()
        return _serialize(row)
    except Exception:
        _safe_rollback(connection)
        raise
    finally:
        connection.close()


def list_reports():
    initialize_database()
    connection, _ = _connect()
    try:
        rows = connection.execute(
            "SELECT * FROM drain_reports ORDER BY created_at DESC, ticket_code DESC"
        ).fetchall()
        return [_serialize(row) for row in rows]
    finally:
        connection.close()


def get_report(report_id):
    initialize_database()
    connection, using_pg = _connect()
    try:
        row = connection.execute(
            _sql("SELECT * FROM drain_reports WHERE id = ?", using_pg),
            (report_id,),
        ).fetchone()
        return None if row is None else _serialize(row)
    finally:
        connection.close()


def update_report(report_id, status=None, assigned_crew=None):
    initialize_database()
    connection, using_pg = _connect()
    try:
        current = connection.execute(
            _sql("SELECT * FROM drain_reports WHERE id = ?", using_pg),
            (report_id,),
        ).fetchone()
        if current is None:
            return None
        next_status = status if status is not None else current["status"]
        next_crew = assigned_crew if assigned_crew is not None else current["assigned_crew"]
        connection.execute(
            _sql(
                "UPDATE drain_reports SET status = ?, assigned_crew = ? WHERE id = ?",
                using_pg,
            ),
            (next_status, next_crew, report_id),
        )
        connection.commit()
        updated = connection.execute(
            _sql("SELECT * FROM drain_reports WHERE id = ?", using_pg),
            (report_id,),
        ).fetchone()
        return _serialize(updated)
    except Exception:
        _safe_rollback(connection)
        raise
    finally:
        connection.close()


def report_summary(reports):
    return {
        "open_count": sum(report["status"] in ("REPORTED", "WORKER_ASSIGNED") for report in reports),
        "in_progress_count": sum(report["status"] == "CLEANING_IN_PROGRESS" for report in reports),
        "cleared_count": sum(report["status"] == "CLEARED" for report in reports),
    }


def _serialize_center(row):
    center = dict(row)
    center["verified"] = bool(center["verified"])
    return center


def list_safe_centers():
    initialize_database()
    connection, _ = _connect()
    try:
        rows = connection.execute(
            "SELECT * FROM safe_centers ORDER BY verified DESC, updated_at DESC"
        ).fetchall()
        return [_serialize_center(row) for row in rows]
    finally:
        connection.close()


def create_safe_center(center):
    initialize_database()
    connection, using_pg = _connect()
    try:
        osm_ref = center.get("osm_ref") or None
        updated_at = datetime.now(timezone.utc).isoformat()
        if osm_ref:
            existing = connection.execute(
                _sql("SELECT * FROM safe_centers WHERE osm_ref = ?", using_pg),
                (osm_ref,),
            ).fetchone()
            if existing:
                connection.execute(
                    _sql(
                        """UPDATE safe_centers
                           SET name = ?, category = ?, lat = ?, lng = ?, address = ?,
                               phone = ?, opening_hours = ?, status = ?, notes = ?,
                               updated_at = ?
                           WHERE id = ?""",
                        using_pg,
                    ),
                    (
                        center["name"],
                        center["category"],
                        center["lat"],
                        center["lng"],
                        center.get("address") or existing["address"],
                        center.get("phone") or existing["phone"],
                        center.get("opening_hours") or existing["opening_hours"],
                        center.get("status", "OPEN"),
                        center.get("notes") if center.get("notes") != "" else existing["notes"],
                        updated_at,
                        existing["id"],
                    ),
                )
                connection.commit()
                row = connection.execute(
                    _sql("SELECT * FROM safe_centers WHERE id = ?", using_pg),
                    (existing["id"],),
                ).fetchone()
                return _serialize_center(row)

        center_id = uuid.uuid4().hex
        connection.execute(
            _sql(
                """INSERT INTO safe_centers (
                    id, osm_ref, name, category, lat, lng, address, phone,
                    opening_hours, status, notes, verified, source, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                using_pg,
            ),
            (
                center_id, osm_ref, center["name"], center["category"],
                center["lat"], center["lng"], center.get("address", ""),
                center.get("phone", ""), center.get("opening_hours", ""),
                center.get("status", "OPEN"), center.get("notes", ""),
                int(bool(center.get("verified", False))),
                center.get("source", "community"), updated_at,
            ),
        )
        connection.commit()
        row = connection.execute(
            _sql("SELECT * FROM safe_centers WHERE id = ?", using_pg),
            (center_id,),
        ).fetchone()
        return _serialize_center(row)
    except Exception:
        _safe_rollback(connection)
        raise
    finally:
        connection.close()


def upsert_osm_center_status(osm_ref, name, category, lat, lng, status, address="", phone="", opening_hours="", notes=""):
    return create_safe_center(
        {
            "osm_ref": osm_ref,
            "name": name,
            "category": category,
            "lat": lat,
            "lng": lng,
            "address": address,
            "phone": phone,
            "opening_hours": opening_hours,
            "status": status,
            "notes": notes,
            "verified": False,
            "source": "osm_update",
        }
    )


def update_safe_center_by_id(center_id, status=None, phone=None, notes=None, opening_hours=None):
    initialize_database()
    connection, using_pg = _connect()
    try:
        current = connection.execute(
            _sql("SELECT * FROM safe_centers WHERE id = ?", using_pg),
            (center_id,),
        ).fetchone()
        if current is None:
            return None
        next_status = status if status is not None else current["status"]
        next_phone = phone if phone is not None else current["phone"]
        next_notes = notes if notes is not None else current["notes"]
        next_hours = opening_hours if opening_hours is not None else current["opening_hours"]
        updated_at = datetime.now(timezone.utc).isoformat()
        connection.execute(
            _sql(
                """UPDATE safe_centers
                   SET status = ?, phone = ?, notes = ?, opening_hours = ?, updated_at = ?
                   WHERE id = ?""",
                using_pg,
            ),
            (next_status, next_phone, next_notes, next_hours, updated_at, center_id),
        )
        connection.commit()
        updated = connection.execute(
            _sql("SELECT * FROM safe_centers WHERE id = ?", using_pg),
            (center_id,),
        ).fetchone()
        return _serialize_center(updated)
    except Exception:
        _safe_rollback(connection)
        raise
    finally:
        connection.close()


def verify_safe_center(center_id, verified=True):
    initialize_database()
    connection, using_pg = _connect()
    try:
        current = connection.execute(
            _sql("SELECT * FROM safe_centers WHERE id = ?", using_pg),
            (center_id,),
        ).fetchone()
        if current is None:
            return None
        updated_at = datetime.now(timezone.utc).isoformat()
        connection.execute(
            _sql(
                "UPDATE safe_centers SET verified = ?, updated_at = ? WHERE id = ?",
                using_pg,
            ),
            (int(bool(verified)), updated_at, center_id),
        )
        connection.commit()
        updated = connection.execute(
            _sql("SELECT * FROM safe_centers WHERE id = ?", using_pg),
            (center_id,),
        ).fetchone()
        return _serialize_center(updated)
    except Exception:
        _safe_rollback(connection)
        raise
    finally:
        connection.close()
