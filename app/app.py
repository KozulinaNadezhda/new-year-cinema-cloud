import json
import os
import threading
import uuid
from pathlib import Path

from flask import Flask, jsonify, render_template, request

app = Flask(__name__, static_folder="../static", static_url_path="/static")

STATIC_BASE_URL = os.environ.get("STATIC_BASE_URL", "/static").rstrip("/")
YDB_ENDPOINT = os.environ.get("YDB_ENDPOINT", "").strip()
YDB_DATABASE = os.environ.get("YDB_DATABASE", "").strip()
LOCAL_DB_FILE = Path(__file__).with_name("movies.json")
LOCAL_LOCK = threading.Lock()

_ydb_pool = None
_ydb_lock = threading.Lock()


def normalize_movie_input(data, existing=None):
    base = existing or {}
    title = str(data.get("title", base.get("title", ""))).strip()
    if not title:
        raise ValueError("Название фильма не может быть пустым")

    genre = str(data.get("genre", base.get("genre", "")) or "").strip()[:60]
    mood = str(data.get("mood", base.get("mood", "")) or "").strip()[:180]

    raw_year = data.get("year", base.get("year"))
    year = None
    if raw_year not in (None, "", False):
        try:
            y = int(raw_year)
            if 1895 <= y <= 2100:
                year = y
        except (TypeError, ValueError):
            year = None

    raw_rating = data.get("rating", base.get("rating", 8))
    try:
        rating = max(1, min(10, int(raw_rating)))
    except (TypeError, ValueError):
        rating = 8

    raw_watched = data.get("watched", base.get("watched", False))
    watched = raw_watched in (True, 1, "true", "True", "1")

    return {
        "title": title[:120],
        "genre": genre,
        "year": year,
        "rating": rating,
        "mood": mood,
        "watched": watched,
    }


# ---------- Локальное хранилище (movies.json на ноутбуке) ----------
def local_read_all():
    with LOCAL_LOCK:
        if not LOCAL_DB_FILE.exists():
            return []
        try:
            return json.loads(LOCAL_DB_FILE.read_text(encoding="utf-8"))
        except Exception:
            return []


def local_write_all(items):
    with LOCAL_LOCK:
        LOCAL_DB_FILE.write_text(
            json.dumps(items, ensure_ascii=False, indent=2),
            encoding="utf-8",
        )


# ---------- Облачное хранилище (Yandex Serverless YDB) ----------
def get_ydb_pool():
    global _ydb_pool
    if _ydb_pool is not None:
        return _ydb_pool

    with _ydb_lock:
        if _ydb_pool is not None:
            return _ydb_pool

        import ydb

        driver_config = ydb.DriverConfig(
            endpoint=YDB_ENDPOINT,
            database=YDB_DATABASE,
            credentials=ydb.iam.MetadataUrlCredentials(),
        )
        driver = ydb.Driver(driver_config)
        driver.wait(timeout=15, fail_fast=True)
        pool = ydb.QuerySessionPool(driver)

        # Создаём таблицу movies при первом запуске
        pool.execute_with_retries(
            """
            CREATE TABLE IF NOT EXISTS movies (
                id Utf8 NOT NULL,
                title Utf8 NOT NULL,
                genre Utf8,
                year Int32,
                rating Int32,
                mood Utf8,
                watched Bool,
                PRIMARY KEY (id)
            );
            """
        )
        _ydb_pool = pool
        return _ydb_pool


def row_to_dict(row):
    return {
        "id": row["id"],
        "title": row["title"],
        "genre": row["genre"] or "",
        "year": row["year"],
        "rating": row["rating"],
        "mood": row["mood"] or "",
        "watched": bool(row["watched"]),
    }


def ydb_list():
    pool = get_ydb_pool()
    result_sets = pool.execute_with_retries(
        "SELECT id, title, genre, year, rating, mood, watched FROM movies;"
    )
    items = []
    for rs in result_sets:
        for row in rs.rows:
            items.append(row_to_dict(row))
    return items


def ydb_get(movie_id):
    import ydb

    pool = get_ydb_pool()
    result_sets = pool.execute_with_retries(
        """
        DECLARE $id AS Utf8;
        SELECT id, title, genre, year, rating, mood, watched
        FROM movies WHERE id = $id;
        """,
        {"$id": (movie_id, ydb.PrimitiveType.Utf8)},
    )
    for rs in result_sets:
        if rs.rows:
            return row_to_dict(rs.rows[0])
    return None


def ydb_upsert(movie):
    import ydb

    pool = get_ydb_pool()
    pool.execute_with_retries(
        """
        DECLARE $id AS Utf8;
        DECLARE $title AS Utf8;
        DECLARE $genre AS Utf8;
        DECLARE $year AS Int32?;
        DECLARE $rating AS Int32;
        DECLARE $mood AS Utf8;
        DECLARE $watched AS Bool;
        UPSERT INTO movies (id, title, genre, year, rating, mood, watched)
        VALUES ($id, $title, $genre, $year, $rating, $mood, $watched);
        """,
        {
            "$id": (movie["id"], ydb.PrimitiveType.Utf8),
            "$title": (movie["title"], ydb.PrimitiveType.Utf8),
            "$genre": (movie["genre"], ydb.PrimitiveType.Utf8),
            "$year": (movie["year"], ydb.OptionalType(ydb.PrimitiveType.Int32)),
            "$rating": (movie["rating"], ydb.PrimitiveType.Int32),
            "$mood": (movie["mood"], ydb.PrimitiveType.Utf8),
            "$watched": (movie["watched"], ydb.PrimitiveType.Bool),
        },
    )


def ydb_delete(movie_id):
    import ydb

    pool = get_ydb_pool()
    pool.execute_with_retries(
        """
        DECLARE $id AS Utf8;
        DELETE FROM movies WHERE id = $id;
        """,
        {"$id": (movie_id, ydb.PrimitiveType.Utf8)},
    )


def use_ydb():
    return bool(YDB_ENDPOINT and YDB_DATABASE)


# ---------- Маршруты (страница, здоровье, CRUD API) ----------
@app.get("/")
def index():
    return render_template("index.html", static_base_url=STATIC_BASE_URL)


@app.get("/health")
def health():
    return "ok", 200


@app.get("/api/movies")
def get_movies():
    if use_ydb():
        return jsonify(ydb_list()), 200
    return jsonify(local_read_all()), 200


@app.post("/api/movies")
def create_movie():
    data = request.get_json(silent=True) or {}
    try:
        fields = normalize_movie_input(data)
    except ValueError as e:
        return jsonify({"error": str(e)}), 400

    movie = {"id": str(uuid.uuid4()), **fields}
    if use_ydb():
        ydb_upsert(movie)
    else:
        items = local_read_all()
        items.append(movie)
        local_write_all(items)
    return jsonify(movie), 201


@app.put("/api/movies/<movie_id>")
def update_movie(movie_id):
    data = request.get_json(silent=True) or {}
    if use_ydb():
        existing = ydb_get(movie_id)
        if not existing:
            return jsonify({"error": "Фильм не найден"}), 404
        try:
            fields = normalize_movie_input(data, existing)
        except ValueError as e:
            return jsonify({"error": str(e)}), 400
        updated = {"id": movie_id, **fields}
        ydb_upsert(updated)
        return jsonify(updated), 200

    items = local_read_all()
    for idx, item in enumerate(items):
        if item["id"] == movie_id:
            try:
                fields = normalize_movie_input(data, item)
            except ValueError as e:
                return jsonify({"error": str(e)}), 400
            updated = {"id": movie_id, **fields}
            items[idx] = updated
            local_write_all(items)
            return jsonify(updated), 200
    return jsonify({"error": "Фильм не найден"}), 404


@app.delete("/api/movies/<movie_id>")
def remove_movie(movie_id):
    if use_ydb():
        existing = ydb_get(movie_id)
        if not existing:
            return jsonify({"error": "Фильм не найден"}), 404
        ydb_delete(movie_id)
        return jsonify({"deleted": True, "id": movie_id}), 200

    items = local_read_all()
    new_items = [item for item in items if item["id"] != movie_id]
    if len(new_items) == len(items):
        return jsonify({"error": "Фильм не найден"}), 404
    local_write_all(new_items)
    return jsonify({"deleted": True, "id": movie_id}), 200


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=int(os.environ.get("PORT", 8000)), debug=True)