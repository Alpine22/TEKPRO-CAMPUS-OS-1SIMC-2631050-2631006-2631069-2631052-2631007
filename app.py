import importlib.util
import json
import math
import os
import re
import secrets
import smtplib
import sqlite3
import time
import urllib.error
import urllib.request
from datetime import date, datetime, timedelta, timezone
from email.message import EmailMessage

from flask import (Flask, flash, g, get_flashed_messages, jsonify, redirect,
                   render_template, request, session, url_for)
from itsdangerous import BadSignature, URLSafeTimedSerializer
from werkzeug.security import check_password_hash, generate_password_hash

try:
    from dotenv import load_dotenv

    load_dotenv(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".env"))
except ImportError:
    pass

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DB_PATH = os.getenv("CAMPUS_OS_DB", os.path.join(BASE_DIR, "campus_os.db"))
AI_MODEL = os.getenv("AI_MODEL", "claude-sonnet-5-5")
RESET_BERLAKU_MENIT = 30
STATUS = ("belum", "proses", "selesai")
EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


def muat_secret_key():
    if os.getenv("SECRET_KEY"):
        return os.getenv("SECRET_KEY")
    path = os.path.join(BASE_DIR, ".secret_key")
    if os.path.exists(path):
        with open(path, encoding="utf-8") as f:
            kunci = f.read().strip()
        if kunci:
            return kunci
    kunci = secrets.token_hex(32)
    with open(path, "w", encoding="utf-8") as f:
        f.write(kunci)
    return kunci


app = Flask(__name__)
app.config.update(
    SECRET_KEY=muat_secret_key(),
    SESSION_COOKIE_HTTPONLY=True,
    SESSION_COOKIE_SAMESITE="Lax",
    PERMANENT_SESSION_LIFETIME=timedelta(days=30),
)


def get_db():
    if "db" not in g:
        g.db = sqlite3.connect(DB_PATH)
        g.db.row_factory = sqlite3.Row
    return g.db


@app.teardown_appcontext
def close_db(_exc):
    db = g.pop("db", None)
    if db is not None:
        db.close()


def tambah_kolom(db, tabel, kolom, definisi):
    if kolom in {row[1] for row in db.execute(f"PRAGMA table_info({tabel})")}:
        return False
    db.execute(f"ALTER TABLE {tabel} ADD COLUMN {kolom} {definisi}")
    return True


def init_db():
    db = sqlite3.connect(DB_PATH)
    db.executescript(
        """
        CREATE TABLE IF NOT EXISTS users (
            id                   INTEGER PRIMARY KEY AUTOINCREMENT,
            nama                 TEXT NOT NULL,
            panggilan            TEXT DEFAULT '',
            email                TEXT NOT NULL UNIQUE,
            password_hash        TEXT NOT NULL,
            jam_belajar_per_hari REAL DEFAULT 3,
            dibuat               TEXT DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE IF NOT EXISTS tasks (
            id           INTEGER PRIMARY KEY AUTOINCREMENT,
            judul        TEXT    NOT NULL,
            matkul       TEXT    DEFAULT '',
            deskripsi    TEXT    DEFAULT '',
            deadline     TEXT    NOT NULL,
            prioritas    INTEGER DEFAULT 2,
            estimasi_jam REAL    DEFAULT 2,
            selesai      INTEGER DEFAULT 0,
            dibuat       TEXT    DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE IF NOT EXISTS fokus (
            id       INTEGER PRIMARY KEY AUTOINCREMENT,
            task_id  INTEGER,
            menit    REAL NOT NULL,
            tanggal  TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS settings (
            key   TEXT PRIMARY KEY,
            value TEXT
        );
        """
    )
    tambah_kolom(db, "tasks", "selesai_pada", "TEXT")
    tambah_kolom(db, "tasks", "dihapus", "INTEGER DEFAULT 0")
    tambah_kolom(db, "tasks", "jam_deadline", "TEXT DEFAULT '23:59'")
    if tambah_kolom(db, "tasks", "status", "TEXT DEFAULT 'belum'"):
        db.execute("UPDATE tasks SET status = CASE WHEN selesai = 1 THEN 'selesai' ELSE 'belum' END")
    tambah_kolom(db, "tasks", "user_id", "INTEGER")
    tambah_kolom(db, "fokus", "user_id", "INTEGER")
    tambah_kolom(db, "tasks", "tautan", "TEXT DEFAULT ''")
    for kolom, definisi in [("universitas", "TEXT DEFAULT ''"), ("program", "TEXT DEFAULT ''"),
                            ("pengingat_deadline", "INTEGER DEFAULT 1"), ("pengingat_harian", "TEXT DEFAULT ''"),
                            ("tema", "TEXT DEFAULT 'system'"), ("durasi_fokus", "INTEGER DEFAULT 25"),
                            ("istirahat_pendek", "INTEGER DEFAULT 5"), ("istirahat_panjang", "INTEGER DEFAULT 15")]:
        tambah_kolom(db, "users", kolom, definisi)
    db.execute(
        """CREATE TABLE IF NOT EXISTS langkah (
            id       INTEGER PRIMARY KEY AUTOINCREMENT,
            task_id  INTEGER NOT NULL,
            user_id  INTEGER NOT NULL,
            teks     TEXT NOT NULL,
            selesai  INTEGER DEFAULT 0,
            urutan   INTEGER DEFAULT 0
        )"""
    )
    db.execute("DELETE FROM tasks WHERE dihapus = 1")
    db.commit()
    db.close()


def klaim_data_lama(db, user_id):
    db.execute("UPDATE tasks SET user_id = ? WHERE user_id IS NULL", (user_id,))
    db.execute("UPDATE fokus SET user_id = ? WHERE user_id IS NULL", (user_id,))
    lama = {r["key"]: r["value"] for r in db.execute("SELECT key, value FROM settings")}
    if lama.get("jam_belajar_per_hari"):
        db.execute("UPDATE users SET jam_belajar_per_hari = ? WHERE id = ?", (float(lama["jam_belajar_per_hari"]), user_id))
    if lama.get("nama"):
        db.execute("UPDATE users SET panggilan = ? WHERE id = ?", (lama["nama"], user_id))


HALAMAN_PUBLIK = {"masuk", "daftar", "lupa_password", "reset_password", "static"}
GAGAL_MASUK = {}
BATAS_GAGAL, JENDELA_DETIK = 5, 600


def pengguna():
    if "pengguna" not in g:
        user = None
        if session.get("uid"):
            user = get_db().execute("SELECT * FROM users WHERE id = ?", (session["uid"],)).fetchone()
            if user and session.get("ph") != user["password_hash"][-16:]:
                user = None
        g.pengguna = user
    return g.pengguna


def panggilan(user):
    return user["panggilan"] or user["nama"].split()[0]


def mulai_sesi(user, ingat):
    session.clear()
    session["uid"] = user["id"]
    session["ph"] = user["password_hash"][-16:]
    session.permanent = ingat


@app.before_request
def wajib_masuk():
    if request.endpoint in HALAMAN_PUBLIK or request.endpoint is None:
        return None
    if pengguna() is None:
        session.pop("uid", None)
        if request.path.startswith("/api/"):
            return jsonify({"error": "Your session has expired. Please sign in again.", "perlu_masuk": True}), 401
        return redirect(url_for("masuk"))
    return None


def csrf_token():
    if "csrf" not in session:
        session["csrf"] = secrets.token_urlsafe(32)
    return session["csrf"]


app.jinja_env.globals["csrf_token"] = csrf_token


def csrf_valid():
    kiriman = request.form.get("csrf", "")
    return bool(kiriman) and secrets.compare_digest(kiriman, session.get("csrf", ""))


PESAN_CSRF = "This page was open for too long. Please submit again."


def cek_password(password, konfirmasi, errors):
    if len(password) < 8:
        errors["password"] = "Password must be at least 8 characters."
    elif password != konfirmasi:
        errors["konfirmasi"] = "Passwords do not match."


_HASH_PALSU = generate_password_hash("tidak-dipakai")


@app.route("/masuk", methods=["GET", "POST"])
def masuk():
    if pengguna():
        return redirect(url_for("index"))
    errors, email = {}, request.args.get("email", "")
    if request.method == "POST":
        email = request.form.get("email", "").strip().lower()
        password = request.form.get("password", "")
        sekarang = time.time()
        gagal = [t for t in GAGAL_MASUK.get(email, []) if sekarang - t < JENDELA_DETIK]
        GAGAL_MASUK[email] = gagal
        if not csrf_valid():
            errors["umum"] = PESAN_CSRF
        elif len(gagal) >= BATAS_GAGAL:
            menit = math.ceil((JENDELA_DETIK - (sekarang - gagal[0])) / 60)
            errors["umum"] = f"Too many failed attempts. Try again in {menit} min, or reset your password."
        else:
            if not email:
                errors["email"] = "Email is required."
            if not password:
                errors["password"] = "Password is required."
            if not errors:
                user = get_db().execute("SELECT * FROM users WHERE email = ?", (email,)).fetchone()
                if check_password_hash(user["password_hash"] if user else _HASH_PALSU, password) and user:
                    GAGAL_MASUK.pop(email, None)
                    mulai_sesi(user, ingat=bool(request.form.get("ingat")))
                    return redirect(url_for("index"))
                gagal.append(sekarang)
                errors["umum"] = "Incorrect email or password."
    return render_template("masuk.html", errors=errors, email=email)


@app.route("/daftar", methods=["GET", "POST"])
def daftar():
    if pengguna():
        return redirect(url_for("index"))
    errors, isian = {}, {"nama": "", "email": ""}
    if request.method == "POST":
        isian = {"nama": " ".join(request.form.get("nama", "").split())[:80],
                 "email": request.form.get("email", "").strip().lower()}
        password = request.form.get("password", "")
        if not csrf_valid():
            errors["umum"] = PESAN_CSRF
        if not isian["nama"]:
            errors["nama"] = "Full name is required."
        if not isian["email"]:
            errors["email"] = "Email is required."
        elif not EMAIL_RE.match(isian["email"]):
            errors["email"] = "Enter a valid email, e.g. you@university.ac.id"
        cek_password(password, request.form.get("konfirmasi", ""), errors)
        db = get_db()
        if "email" not in errors and db.execute("SELECT 1 FROM users WHERE email = ?", (isian["email"],)).fetchone():
            errors["email"] = "This email is already registered."
            errors["email_terdaftar"] = True
        if not errors:
            pertama = db.execute("SELECT COUNT(*) FROM users").fetchone()[0] == 0
            try:
                cur = db.execute(
                    "INSERT INTO users (nama, panggilan, email, password_hash) VALUES (?, ?, ?, ?)",
                    (isian["nama"], isian["nama"].split()[0][:40], isian["email"], generate_password_hash(password)),
                )
            except sqlite3.IntegrityError:
                errors["email"] = "This email is already registered."
                errors["email_terdaftar"] = True
            else:
                if pertama:
                    klaim_data_lama(db, cur.lastrowid)
                db.commit()
                user = db.execute("SELECT * FROM users WHERE id = ?", (cur.lastrowid,)).fetchone()
                mulai_sesi(user, ingat=False)
                flash(f"Account created. Welcome, {panggilan(user)}!")
                return redirect(url_for("index"))
    return render_template("daftar.html", errors=errors, isian=isian)


def _serializer():
    return URLSafeTimedSerializer(app.config["SECRET_KEY"], salt="reset-password")


def buat_token_reset(user):
    return _serializer().dumps({"uid": user["id"], "h": user["password_hash"][-16:]})


def baca_token_reset(token):
    try:
        data = _serializer().loads(token, max_age=RESET_BERLAKU_MENIT * 60)
    except BadSignature:
        return None
    user = get_db().execute("SELECT * FROM users WHERE id = ?", (data.get("uid"),)).fetchone()
    if user is None or user["password_hash"][-16:] != data.get("h"):
        return None
    return user


def smtp_aktif():
    return bool(os.getenv("SMTP_HOST"))


def kirim_email(ke, subjek, isi, html=None):
    pesan = EmailMessage()
    pesan["Subject"] = subjek
    pesan["From"] = os.getenv("SMTP_FROM") or os.getenv("SMTP_USER")
    pesan["To"] = ke
    pesan.set_content(isi)
    if html:
        pesan.add_alternative(html, subtype="html")
    host, port = os.getenv("SMTP_HOST"), int(os.getenv("SMTP_PORT") or 587)
    user = os.getenv("SMTP_USER")
    sandi = (os.getenv("SMTP_PASSWORD") or "").replace(" ", "")
    if port == 465:
        server = smtplib.SMTP_SSL(host, port, timeout=20)
    else:
        server = smtplib.SMTP(host, port, timeout=20)
        server.starttls()
    with server:
        if user:
            server.login(user, sandi)
        server.send_message(pesan)


@app.route("/lupa-password", methods=["GET", "POST"])
def lupa_password():
    errors, email, terkirim, link_dev = {}, request.args.get("email", ""), False, None
    if request.method == "POST":
        email = request.form.get("email", "").strip().lower()
        if not csrf_valid():
            errors["umum"] = PESAN_CSRF
        elif not EMAIL_RE.match(email):
            errors["email"] = "Enter a valid email, e.g. you@university.ac.id"
        elif not smtp_aktif() and not app.debug:
            errors["umum"] = "Password reset is unavailable because email sending has not been set up yet."
        else:
            terkirim = True
            user = get_db().execute("SELECT * FROM users WHERE email = ?", (email,)).fetchone()
            if user:
                link = url_for("reset_password", token=buat_token_reset(user), _external=True)
                if smtp_aktif():
                    isi = (f"Hi {panggilan(user)},\n\n"
                           "We received a request to reset the password for your Campus OS account.\n"
                           f"Open this link to choose a new password (valid for {RESET_BERLAKU_MENIT} minutes):\n\n"
                           f"{link}\n\n"
                           "If you didn't ask for this, you can ignore this email. Your password stays the same.\n\nCampus OS")
                    html = render_template("email_reset.html", nama=panggilan(user), link=link, berlaku=RESET_BERLAKU_MENIT)
                    try:
                        kirim_email(email, "Reset your Campus OS password", isi, html)
                    except Exception as e:
                        app.logger.exception("Gagal mengirim email reset password")
                        if isinstance(e, smtplib.SMTPAuthenticationError):
                            app.logger.error("Login SMTP ditolak. Untuk Gmail, SMTP_PASSWORD harus App Password "
                                             "16 huruf (bukan password Gmail biasa) dan SMTP_USER harus alamat Gmail yang sama.")
                        terkirim = False
                        errors["umum"] = "The email could not be sent. Check the SMTP settings in .env (details are in the terminal)."
                else:
                    print(f"\n[Campus OS] Link reset password untuk {email}:\n{link}\n", flush=True)
                    link_dev = link
    return render_template("lupa_password.html", errors=errors, email=email, terkirim=terkirim,
                           link_dev=link_dev, smtp=smtp_aktif(), berlaku=RESET_BERLAKU_MENIT)


@app.route("/reset-password/<token>", methods=["GET", "POST"])
def reset_password(token):
    user = baca_token_reset(token)
    if user is None:
        return render_template("reset_password.html", tidak_berlaku=True, errors={}, berlaku=RESET_BERLAKU_MENIT)
    errors = {}
    if request.method == "POST":
        password = request.form.get("password", "")
        if not csrf_valid():
            errors["umum"] = PESAN_CSRF
        cek_password(password, request.form.get("konfirmasi", ""), errors)
        if not errors:
            db = get_db()
            db.execute("UPDATE users SET password_hash = ? WHERE id = ?", (generate_password_hash(password), user["id"]))
            db.commit()
            GAGAL_MASUK.pop(user["email"], None)
            flash("Password updated. Sign in with your new password.")
            return redirect(url_for("masuk", email=user["email"]))
    return render_template("reset_password.html", tidak_berlaku=False, errors=errors, email=user["email"])


@app.post("/keluar")
def keluar():
    if csrf_valid():
        session.clear()
        flash("You have been signed out.")
    return redirect(url_for("masuk"))


def parse_tanggal(teks):
    return datetime.strptime(str(teks)[:10], "%Y-%m-%d").date()


def deadline_lengkap(t):
    try:
        jam = datetime.strptime(t.get("jam_deadline") or "23:59", "%H:%M").time()
    except ValueError:
        jam = datetime.strptime("23:59", "%H:%M").time()
    return datetime.combine(parse_tanggal(t["deadline"]), jam)


def hitung_urgensi(t, sekarang=None):
    sekarang = sekarang or datetime.now()
    dl = deadline_lengkap(t)
    sisa_hari = (dl.date() - sekarang.date()).days
    lewat = sekarang > dl
    prioritas = t["prioritas"] or 2
    if lewat:
        skor_waktu = 100 + max(-sisa_hari, 0) * 5
    else:
        skor_waktu = 60 / ((dl - sekarang).total_seconds() / 86400 + 1)
    skor = round(skor_waktu + prioritas * 10 + min(t["sisa_jam"], 10) * 1.5, 1)

    if lewat:
        label = "terlambat"
    elif sisa_hari <= 1 or (sisa_hari <= 2 and prioritas == 3) or t["sisa_jam"] > (sisa_hari + 1) * 3:
        label = "mendesak"
    elif sisa_hari <= 6:
        label = "penting"
    else:
        label = "santai"
    return skor, sisa_hari, lewat, label


def task_to_dict(row):
    t = dict(row)
    est = float(t.get("estimasi_jam") or 0)
    fokus = float(t.get("fokus_menit") or 0)
    t["jam_deadline"] = t.get("jam_deadline") or "23:59"
    t["status"] = t.get("status") or ("selesai" if t["selesai"] else "belum")
    t["fokus_menit"] = round(fokus)
    t["sisa_jam"] = round(max(est - fokus / 60, 0), 1)
    t["progres"] = round(min(fokus / (est * 60), 1), 2) if est > 0 else 0
    skor, sisa_hari, lewat, label = hitung_urgensi(t)
    t.update(skor=skor, sisa_hari=sisa_hari, lewat=lewat, urgensi="selesai" if t["selesai"] else label)
    return t


TASK_SELECT = """
    SELECT t.*,
           COALESCE((SELECT SUM(f.menit) FROM fokus f WHERE f.task_id = t.id), 0) AS fokus_menit,
           (SELECT COUNT(*) FROM langkah l WHERE l.task_id = t.id) AS langkah_total,
           (SELECT COUNT(*) FROM langkah l WHERE l.task_id = t.id AND l.selesai = 1) AS langkah_selesai
    FROM tasks t
    WHERE t.dihapus = 0 AND t.user_id = ?
"""


def ambil_task(task_id):
    row = get_db().execute(TASK_SELECT + " AND t.id = ?", (pengguna()["id"], task_id)).fetchone()
    return task_to_dict(row) if row else None


def ambil_tugas(status="aktif"):
    q = TASK_SELECT
    if status == "aktif":
        q += " AND t.selesai = 0"
    elif status == "selesai":
        q += " AND t.selesai = 1"
    tasks = [task_to_dict(r) for r in get_db().execute(q, (pengguna()["id"],)).fetchall()]
    if status == "selesai":
        tasks.sort(key=lambda t: t.get("selesai_pada") or "", reverse=True)
    else:
        tasks.sort(key=lambda t: (t["selesai"], -t["skor"]))
    return tasks


def susun_jadwal(tasks, jam_per_hari, jumlah_hari=7):
    hari_ini = date.today()
    hari_akhir = hari_ini + timedelta(days=jumlah_hari - 1)
    sisa_jam = {t["id"]: float(t["sisa_jam"]) for t in tasks}
    hari = []

    for i in range(jumlah_hari):
        tanggal = hari_ini + timedelta(days=i)
        kapasitas = float(jam_per_hari)
        sesi = []
        for t in tasks:
            if kapasitas <= 0:
                break
            sisa = sisa_jam[t["id"]]
            if sisa <= 0:
                continue
            deadline = parse_tanggal(t["deadline"])
            if tanggal > deadline and not t["lewat"]:
                continue
            hari_tersisa = max((deadline - tanggal).days + 1, 1)
            if hari_tersisa == 1:
                porsi = min(sisa, kapasitas)
            else:
                porsi = min(sisa, kapasitas, max(sisa / hari_tersisa, 1))
                porsi = min(max(math.ceil(porsi * 2) / 2, 0.5), sisa, kapasitas)
            sesi.append({"task_id": t["id"], "judul": t["judul"], "matkul": t["matkul"],
                         "jam": round(porsi, 1), "urgensi": t["urgensi"]})
            sisa_jam[t["id"]] = round(sisa - porsi, 2)
            kapasitas = round(kapasitas - porsi, 2)
        hari.append({"tanggal": tanggal.isoformat(), "sesi": sesi,
                     "total_jam": round(float(jam_per_hari) - kapasitas, 1)})

    kurang = [
        {"task_id": t["id"], "judul": t["judul"], "deadline": t["deadline"],
         "kurang_jam": round(sisa_jam[t["id"]], 1)}
        for t in tasks
        if sisa_jam[t["id"]] > 0.05 and parse_tanggal(t["deadline"]) <= hari_akhir
    ]
    return hari, kurang


@app.route("/")
def index():
    u = pengguna()
    kata = u["nama"].split()
    inisial = (kata[0][0] + (kata[1][0] if len(kata) > 1 else "")).upper()
    return render_template("index.html", me=profil_saya(), inisial=inisial, pesan=get_flashed_messages())


def bersihkan(data, wajib=False):
    out = {}
    try:
        if "judul" in data or wajib:
            judul = str(data.get("judul") or "").strip()
            if not judul:
                return None, "Task title is required."
            out["judul"] = judul[:200]
        if "matkul" in data:
            out["matkul"] = str(data.get("matkul") or "").strip()[:80]
        if "tautan" in data:
            tautan = str(data.get("tautan") or "").strip()[:500]
            if tautan and not re.match(r"^https?://\S+$", tautan):
                return None, "The assignment link must start with http:// or https://"
            out["tautan"] = tautan
        if "deskripsi" in data:
            out["deskripsi"] = str(data.get("deskripsi") or "")[:10000]
        if "deadline" in data or wajib:
            try:
                out["deadline"] = parse_tanggal(data.get("deadline")).isoformat()
            except (TypeError, ValueError):
                return None, "Due date must be a date (YYYY-MM-DD)."
        if "jam_deadline" in data:
            jam = str(data.get("jam_deadline") or "23:59")[:5]
            try:
                datetime.strptime(jam, "%H:%M")
            except ValueError:
                return None, "Due time must be HH:MM, e.g. 23:59."
            out["jam_deadline"] = jam
        if "prioritas" in data:
            out["prioritas"] = min(max(int(data["prioritas"]), 1), 3)
        if "estimasi_jam" in data:
            out["estimasi_jam"] = min(max(float(data["estimasi_jam"]), 0.5), 100)
        if "status" in data:
            if data["status"] not in STATUS:
                return None, "Unknown status."
            out["status"] = data["status"]
        if "selesai" in data:
            out["selesai"] = 1 if data["selesai"] else 0
    except (TypeError, ValueError):
        return None, "Invalid task data."
    return out, None


def sekarang_iso():
    return datetime.now().isoformat(timespec="seconds")


@app.get("/api/tasks")
def list_tasks():
    return jsonify(ambil_tugas(request.args.get("status", "aktif")))


@app.post("/api/tasks")
def create_task():
    data, err = bersihkan(request.get_json(silent=True) or {}, wajib=True)
    if err:
        return jsonify({"error": err}), 400
    data.setdefault("prioritas", 2)
    data.setdefault("estimasi_jam", 2)
    data.setdefault("jam_deadline", "23:59")
    data["status"] = data.get("status") or ("selesai" if data.get("selesai") else "belum")
    data["selesai"] = 1 if data["status"] == "selesai" else 0
    data["selesai_pada"] = sekarang_iso() if data["selesai"] else None
    data["user_id"] = pengguna()["id"]
    kolom = list(data.keys())
    db = get_db()
    cur = db.execute(
        f"INSERT INTO tasks ({', '.join(kolom)}) VALUES ({', '.join('?' * len(kolom))})",
        [data[k] for k in kolom],
    )
    db.commit()
    return jsonify(ambil_task(cur.lastrowid)), 201


@app.patch("/api/tasks/<int:task_id>")
def update_task(task_id):
    data, err = bersihkan(request.get_json(silent=True) or {})
    if err:
        return jsonify({"error": err}), 400
    if not data:
        return jsonify({"error": "Nothing to update."}), 400
    lama = ambil_task(task_id)
    if lama is None:
        return jsonify({"error": "Task not found."}), 404
    if "status" in data or "selesai" in data:
        if "status" not in data:
            data["status"] = "selesai" if data["selesai"] else ("proses" if lama["fokus_menit"] > 0 else "belum")
        data["selesai"] = 1 if data["status"] == "selesai" else 0
        if data["selesai"] and not lama["selesai"]:
            data["selesai_pada"] = sekarang_iso()
        elif not data["selesai"]:
            data["selesai_pada"] = None
    db = get_db()
    db.execute(
        f"UPDATE tasks SET {', '.join(k + ' = ?' for k in data)} WHERE id = ? AND user_id = ?",
        [*data.values(), task_id, pengguna()["id"]],
    )
    db.commit()
    return jsonify(ambil_task(task_id))


@app.post("/api/tasks/<int:task_id>/mulai")
def mulai_task(task_id):
    db = get_db()
    db.execute("UPDATE tasks SET status = 'proses' WHERE id = ? AND user_id = ? AND status = 'belum'",
               (task_id, pengguna()["id"]))
    db.commit()
    return jsonify({"ok": True})


@app.delete("/api/tasks/<int:task_id>")
def delete_task(task_id):
    db = get_db()
    db.execute("UPDATE tasks SET dihapus = 1 WHERE id = ? AND user_id = ?", (task_id, pengguna()["id"]))
    db.commit()
    return jsonify({"ok": True})


@app.post("/api/tasks/<int:task_id>/pulihkan")
def restore_task(task_id):
    db = get_db()
    db.execute("UPDATE tasks SET dihapus = 0 WHERE id = ? AND user_id = ?", (task_id, pengguna()["id"]))
    db.commit()
    t = ambil_task(task_id)
    if t is None:
        return jsonify({"error": "Task not found."}), 404
    return jsonify(t)


@app.get("/api/jadwal")
def jadwal():
    jam = pengguna()["jam_belajar_per_hari"]
    hari, kurang = susun_jadwal(ambil_tugas("aktif"), jam)
    return jsonify({"jam_per_hari": jam, "hari": hari, "kurang": kurang})


@app.post("/api/fokus")
def simpan_fokus():
    data = request.get_json(silent=True) or {}
    try:
        menit = float(data.get("menit") or 0)
        task_id = int(data["task_id"]) if data.get("task_id") else None
    except (TypeError, ValueError):
        return jsonify({"error": "Invalid focus session data."}), 400
    if menit < 1:
        return jsonify({"ok": False})
    if task_id and ambil_task(task_id) is None:
        task_id = None
    db = get_db()
    db.execute(
        "INSERT INTO fokus (task_id, menit, tanggal, user_id) VALUES (?, ?, ?, ?)",
        (task_id, min(menit, 240), date.today().isoformat(), pengguna()["id"]),
    )
    if task_id:
        db.execute("UPDATE tasks SET status = 'proses' WHERE id = ? AND status = 'belum'", (task_id,))
    db.commit()
    return jsonify({"ok": True})


@app.get("/api/stats")
def stats():
    db, u = get_db(), pengguna()
    hari_ini = date.today()
    hi = hari_ini.isoformat()
    selesai_hari_ini = db.execute(
        "SELECT COUNT(*) FROM tasks WHERE user_id = ? AND dihapus = 0 AND selesai = 1 AND substr(selesai_pada, 1, 10) = ?",
        (u["id"], hi),
    ).fetchone()[0]
    fokus_hari_ini = db.execute(
        "SELECT COALESCE(SUM(menit), 0) FROM fokus WHERE user_id = ? AND tanggal = ?", (u["id"], hi)
    ).fetchone()[0]

    hari_aktif = {
        r[0]
        for r in db.execute(
            "SELECT substr(selesai_pada, 1, 10) FROM tasks "
            "WHERE user_id = ? AND selesai = 1 AND selesai_pada IS NOT NULL AND dihapus = 0 "
            "UNION SELECT tanggal FROM fokus WHERE user_id = ?",
            (u["id"], u["id"]),
        )
    }
    d = hari_ini if hi in hari_aktif else hari_ini - timedelta(days=1)
    streak = 0
    while d.isoformat() in hari_aktif:
        streak += 1
        d -= timedelta(days=1)

    aktif = ambil_tugas("aktif")
    sesi_hari_ini = db.execute("SELECT COUNT(*) FROM fokus WHERE user_id = ? AND tanggal = ?", (u["id"], hi)).fetchone()[0]
    return jsonify({
        "nama": panggilan(u),
        "sesi_hari_ini": sesi_hari_ini,
        "jam_belajar_per_hari": u["jam_belajar_per_hari"],
        "streak": streak,
        "aktif_hari_ini": hi in hari_aktif,
        "selesai_hari_ini": selesai_hari_ini,
        "fokus_menit_hari_ini": round(fokus_hari_ini),
        "jumlah_aktif": len(aktif),
        "jumlah_mepet": sum(1 for t in aktif if t["urgensi"] in ("terlambat", "mendesak")),
        "ai_aktif": ai_tersedia(),
    })


@app.post("/api/settings")
def save_settings():
    data = request.get_json(silent=True) or {}
    db, uid = get_db(), pengguna()["id"]
    ubah = {}
    try:
        if "jam_belajar_per_hari" in data:
            ubah["jam_belajar_per_hari"] = min(max(float(data["jam_belajar_per_hari"]), 0.5), 16)
        if "nama" in data:
            ubah["panggilan"] = str(data["nama"] or "").strip()[:40]
        if "pengingat_deadline" in data:
            ubah["pengingat_deadline"] = 1 if data["pengingat_deadline"] else 0
        if "pengingat_harian" in data:
            jam = str(data["pengingat_harian"] or "")[:5]
            if jam:
                datetime.strptime(jam, "%H:%M")
            ubah["pengingat_harian"] = jam
        if "tema" in data:
            if data["tema"] not in ("light", "dark", "system"):
                raise ValueError
            ubah["tema"] = data["tema"]
        for kunci, batas in [("durasi_fokus", (5, 120)), ("istirahat_pendek", (1, 30)), ("istirahat_panjang", (5, 60))]:
            if kunci in data:
                ubah[kunci] = min(max(int(data[kunci]), batas[0]), batas[1])
    except (TypeError, ValueError):
        return jsonify({"error": "Invalid settings."}), 400
    if ubah:
        db.execute(f"UPDATE users SET {', '.join(k + ' = ?' for k in ubah)} WHERE id = ?", [*ubah.values(), uid])
        db.commit()
    return jsonify(profil_saya())


def profil_saya():
    u = get_db().execute("SELECT * FROM users WHERE id = ?", (pengguna()["id"],)).fetchone()
    kunci = ("nama", "email", "universitas", "program", "jam_belajar_per_hari", "pengingat_deadline",
             "pengingat_harian", "tema", "durasi_fokus", "istirahat_panjang", "istirahat_pendek")
    return {"panggilan": panggilan(u), **{k: u[k] for k in kunci}}


@app.get("/api/me")
def read_me():
    return jsonify(profil_saya())


@app.post("/api/profil")
def save_profil():
    data = request.get_json(silent=True) or {}
    nama = " ".join(str(data.get("nama") or "").split())[:80]
    if not nama:
        return jsonify({"error": "Full name is required."}), 400
    db = get_db()
    db.execute(
        "UPDATE users SET nama = ?, panggilan = ?, universitas = ?, program = ? WHERE id = ?",
        (nama, str(data.get("panggilan") or "").strip()[:40] or nama.split()[0][:40],
         str(data.get("universitas") or "").strip()[:120], str(data.get("program") or "").strip()[:120],
         pengguna()["id"]),
    )
    db.commit()
    return jsonify(profil_saya())


def ambil_langkah(task_id):
    rows = get_db().execute(
        "SELECT id, teks, selesai FROM langkah WHERE task_id = ? AND user_id = ? ORDER BY urutan, id",
        (task_id, pengguna()["id"]),
    ).fetchall()
    return [dict(r) for r in rows]


def tambah_langkah(task_id, daftar_teks):
    db = get_db()
    urutan = db.execute("SELECT COALESCE(MAX(urutan), 0) FROM langkah WHERE task_id = ?", (task_id,)).fetchone()[0]
    for i, teks in enumerate(daftar_teks, start=1):
        db.execute("INSERT INTO langkah (task_id, user_id, teks, urutan) VALUES (?, ?, ?, ?)",
                   (task_id, pengguna()["id"], teks[:300], urutan + i))
    db.commit()


@app.get("/api/tasks/<int:task_id>")
def detail_task(task_id):
    t = ambil_task(task_id)
    if t is None:
        return jsonify({"error": "Task not found."}), 404
    t["langkah"] = ambil_langkah(task_id)
    return jsonify(t)


@app.post("/api/tasks/<int:task_id>/langkah")
def buat_langkah(task_id):
    teks = str((request.get_json(silent=True) or {}).get("teks") or "").strip()
    if not teks:
        return jsonify({"error": "Write the step first."}), 400
    if ambil_task(task_id) is None:
        return jsonify({"error": "Task not found."}), 404
    tambah_langkah(task_id, [teks])
    return jsonify(ambil_langkah(task_id)), 201


@app.patch("/api/langkah/<int:langkah_id>")
def ubah_langkah(langkah_id):
    data = request.get_json(silent=True) or {}
    db, uid = get_db(), pengguna()["id"]
    if "selesai" in data:
        db.execute("UPDATE langkah SET selesai = ? WHERE id = ? AND user_id = ?", (1 if data["selesai"] else 0, langkah_id, uid))
    if str(data.get("teks") or "").strip():
        db.execute("UPDATE langkah SET teks = ? WHERE id = ? AND user_id = ?", (str(data["teks"]).strip()[:300], langkah_id, uid))
    db.commit()
    return jsonify({"ok": True})


@app.delete("/api/langkah/<int:langkah_id>")
def hapus_langkah(langkah_id):
    db = get_db()
    db.execute("DELETE FROM langkah WHERE id = ? AND user_id = ?", (langkah_id, pengguna()["id"]))
    db.commit()
    return jsonify({"ok": True})


def _ics_teks(s):
    return str(s).replace("\\", "\\\\").replace(";", "\\;").replace(",", "\\,").replace("\r", "").replace("\n", "\\n")


def _ics_lipat(baris):
    hasil, sisa = [], baris.encode("utf-8")
    while len(sisa) > 75:
        potong = 75 if not hasil else 74
        while potong > 0 and (sisa[potong] & 0xC0) == 0x80:
            potong -= 1
        hasil.append(sisa[:potong].decode("utf-8"))
        sisa = sisa[potong:]
    hasil.append(sisa.decode("utf-8"))
    return "\r\n ".join(hasil)


def buat_ics(tasks, sekarang=None):
    stamp = (sekarang or datetime.now(timezone.utc)).strftime("%Y%m%dT%H%M%SZ")
    baris = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Campus OS//Deadlines//EN", "CALSCALE:GREGORIAN",
             "X-WR-CALNAME:Campus OS deadlines"]
    for t in tasks:
        mulai = deadline_lengkap(t)
        catatan = "\n".join(x for x in [t["matkul"] and f"Subject: {t['matkul']}", t["deskripsi"], t.get("tautan")] if x)
        baris += [
            "BEGIN:VEVENT",
            f"UID:task-{t['id']}@campus-os",
            f"DTSTAMP:{stamp}",
            f"DTSTART:{mulai.strftime('%Y%m%dT%H%M%S')}",
            "DURATION:PT30M",
            f"SUMMARY:{_ics_teks('Deadline: ' + t['judul'])}",
            f"DESCRIPTION:{_ics_teks(catatan)}",
        ]
        for pemicu, teks in [("-P1D", "Due tomorrow"), ("-PT2H", "Due in 2 hours")]:
            baris += ["BEGIN:VALARM", "ACTION:DISPLAY", f"TRIGGER:{pemicu}",
                      f"DESCRIPTION:{_ics_teks(teks + ': ' + t['judul'])}", "END:VALARM"]
        baris.append("END:VEVENT")
    baris.append("END:VCALENDAR")
    return "\r\n".join(_ics_lipat(b) for b in baris) + "\r\n"


@app.get("/kalender.ics")
def ekspor_kalender():
    isi = buat_ics(ambil_tugas("aktif"))
    return isi, 200, {"Content-Type": "text/calendar; charset=utf-8",
                      "Content-Disposition": 'attachment; filename="campus-os-deadlines.ics"'}


SYSTEM_PROMPT = (
    "You are the study assistant inside Campus OS, an app for university students in Indonesia. "
    "Be friendly, clear and concise, like a senior student who explains things well. "
    "Your job is to help students UNDERSTAND their assignments: what is being asked, the concepts "
    "they need, the steps to do it, and how to split the time until the deadline. Never do the whole "
    "assignment for them; guide them so they can do it themselves. Reply in the language the student "
    "writes in; if that is unclear, reply in Indonesian. Use simple Markdown (small headings, **bold**, "
    "bulleted or numbered lists) when it helps."
)


def ai_tersedia():
    claude = bool(os.getenv("ANTHROPIC_API_KEY")) and importlib.util.find_spec("anthropic") is not None
    return claude or bool(os.getenv("GEMINI_API_KEY"))


def panggil_gemini(pesan):
    utama = os.getenv("GEMINI_MODEL", "gemini-3.8-flash")
    daftar_model = list(dict.fromkeys([utama, "gemini-3.1-flash-lite", "gemini-3.8-flash"]))
    body = json.dumps({
        "system_instruction": {"parts": [{"text": SYSTEM_PROMPT}]},
        "contents": [{"role": "model" if m["role"] == "assistant" else "user", "parts": [{"text": m["content"]}]}
                     for m in pesan],
    }).encode()
    gagal, data = [], None
    for model in daftar_model:
        req = urllib.request.Request(
            f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
            data=body,
            headers={"Content-Type": "application/json", "x-goog-api-key": os.getenv("GEMINI_API_KEY")},
        )
        try:
            with urllib.request.urlopen(req, timeout=40) as res:
                data = json.load(res)
            break
        except urllib.error.HTTPError as e:
            try:
                detail = json.load(e).get("error", {}).get("message", "")
            except ValueError:
                detail = ""
            gagal.append(f"{model} ({e.code}): {detail}".strip())
            if e.code not in (429, 500, 503, 504):
                break
        except (TimeoutError, urllib.error.URLError) as e:
            gagal.append(f"{model}: {getattr(e, 'reason', e)}")
    if data is None:
        raise RuntimeError("Gemini is busy right now. Try again in a few minutes. Details: " + " | ".join(gagal))
    bagian = (data.get("candidates") or [{}])[0].get("content", {}).get("parts", [])
    return "".join(p.get("text", "") for p in bagian) or "Gemini returned no answer. Try asking again."


def panggil_ai(pesan):
    if not os.getenv("ANTHROPIC_API_KEY"):
        if os.getenv("GEMINI_API_KEY"):
            return panggil_gemini(pesan)
        return ("The assistant is not set up yet: no API key found. Add **ANTHROPIC_API_KEY** (Claude) "
                "or **GEMINI_API_KEY** (Gemini) to the `.env` file (see README), then restart the server.")
    try:
        import anthropic
    except ImportError:
        return "The `anthropic` package is not installed. Run `pip install -r requirements.txt`, then restart the server."

    client = anthropic.Anthropic()
    resp = client.messages.create(model=AI_MODEL, max_tokens=1200, system=SYSTEM_PROMPT, messages=pesan)
    return "".join(b.text for b in resp.content if b.type == "text")


def konteks_tugas(t):
    return (
        f"Task title: {t['judul']}\nSubject: {t['matkul'] or '-'}\n"
        f"Due: {t['deadline']} at {t['jam_deadline']} ({t['sisa_hari']} days left)\n"
        f"Estimated effort: {t['estimasi_jam']} hours\n"
        f"Assignment link: {t.get('tautan') or '-'}\n"
        f"Description / instructions from the lecturer:\n{t['deskripsi'] or '(no description)'}"
    )


@app.post("/api/ai/jelaskan/<int:task_id>")
def ai_jelaskan(task_id):
    t = ambil_task(task_id)
    if t is None:
        return jsonify({"error": "Task not found."}), 404
    prompt = (
        konteks_tugas(t)
        + "\n\nExplain this assignment: (1) what is actually being asked, "
        "(2) the concepts to understand, (3) the steps to complete it, "
        "(4) how to split the time until the deadline."
    )
    try:
        jawaban = panggil_ai([{"role": "user", "content": prompt}])
    except Exception as e:
        return jsonify({"jawaban": f"Could not reach the AI: {e}"}), 502
    return jsonify({"jawaban": jawaban})


def baca_langkah_ai(teks):
    hasil = []
    for baris in teks.splitlines():
        m = re.match(r"^\s*(?:[-*•]|\d+[.)])\s+(.*\S)", baris)
        if m:
            hasil.append(re.sub(r"\*\*(.+?)\*\*", r"\1", m.group(1)).strip())
    return hasil[:8]


@app.post("/api/ai/langkah/<int:task_id>")
def ai_langkah(task_id):
    t = ambil_task(task_id)
    if t is None:
        return jsonify({"error": "Task not found."}), 404
    if not ai_tersedia():
        return jsonify({"error": "The AI assistant is not set up yet. Add an API key to .env (see README)."}), 400
    prompt = (konteks_tugas(t) + "\n\nBreak this assignment into 3 to 7 concrete, small steps the student can tick off "
              "one by one, in order. Reply ONLY with a bulleted list, one step per line, each under 12 words, "
              "in the same language as the task title.")
    try:
        langkah = baca_langkah_ai(panggil_ai([{"role": "user", "content": prompt}]))
    except Exception as e:
        return jsonify({"error": f"Could not reach the AI: {e}"}), 502
    if not langkah:
        return jsonify({"error": "The AI did not return usable steps. Try again."}), 502
    tambah_langkah(task_id, langkah)
    return jsonify(ambil_langkah(task_id))


@app.post("/api/ai/chat")
def ai_chat():
    data = request.get_json(silent=True) or {}
    riwayat = [
        {"role": m.get("role"), "content": str(m.get("content") or "")[:8000]}
        for m in (data.get("riwayat") or [])
        if isinstance(m, dict) and m.get("role") in ("user", "assistant") and m.get("content")
    ][-20:]
    while riwayat and riwayat[0]["role"] != "user":
        riwayat.pop(0)
    pesan = []
    for m in riwayat:
        if pesan and pesan[-1]["role"] == m["role"]:
            pesan[-1]["content"] += "\n\n" + m["content"]
        else:
            pesan.append(dict(m))
    if not pesan:
        return jsonify({"error": "Your message is empty."}), 400

    try:
        task_id = int(data.get("task_id") or 0)
    except (TypeError, ValueError):
        task_id = 0
    t = ambil_task(task_id) if task_id else None
    if t:
        pesan[0]["content"] = "Task context:\n" + konteks_tugas(t) + "\n\n" + pesan[0]["content"]

    try:
        jawaban = panggil_ai(pesan)
    except Exception as e:
        return jsonify({"jawaban": f"Could not reach the AI: {e}"}), 502
    return jsonify({"jawaban": jawaban})


init_db()

if __name__ == "__main__":
    app.run(debug=True)
