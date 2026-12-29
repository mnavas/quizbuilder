# Deployment

## Production Setup

### 1. Environment variables

Create `.env` in the project root:

```env
DB_PASSWORD=<strong-random-password>
SECRET_KEY=<64-char-random-hex>
ADMIN_EMAIL=admin@yourdomain.com
ADMIN_PASSWORD=<strong-password>
ALLOWED_ORIGINS=https://yourdomain.com
```

Generate `SECRET_KEY`:
```bash
python3 -c "import secrets; print(secrets.token_hex(32))"
```

> `SECRET_KEY` must be stable. Rotating it invalidates all active sessions.

---

### 2. Build and start

```bash
docker compose up -d --build
```

On first startup, the API automatically:
- Applies all Alembic migrations
- Creates the admin user from `ADMIN_EMAIL` / `ADMIN_PASSWORD`

---

### 3. Nginx reverse proxy (recommended)

Only port 3000 needs to be reachable: the web app passes `/api/v1` on to the API by itself.

```nginx
server {
    listen 443 ssl;
    server_name yourdomain.com;

    ssl_certificate     /etc/letsencrypt/live/yourdomain.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/yourdomain.com/privkey.pem;

    # Recordings and photos of answer sheets (the default is 1 MB)
    client_max_body_size 55M;

    location / {
        proxy_pass http://localhost:3000;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

The API's own port 8000 answers only on this computer. To open it to the network, set `API_BIND=0.0.0.0` in `.env`.

---

## Data Volumes

Two Docker volumes are created automatically:

| Volume | Contents |
|---|---|
| `postgres-data` | PostgreSQL data directory |
| `media-data` | Uploaded files (images, audio, video) — mounted at `/data/media` inside the API container |

### Backup and restore

```bash
./quizbuilder backup                 # one file in backups/: database, pictures, recordings, scanned sheets
./quizbuilder restore <file>         # shows what is there now and asks first; saves that too
```

A backup from an older version can be restored into a newer one: the database is brought up to date when the API starts. The file holds students' names and grades, so keep it somewhere private, and a copy on another disk.

---

## Database Migrations

Migrations are applied automatically on API startup via `alembic upgrade head`.

To run manually:
```bash
docker compose exec api alembic upgrade head
```

To create a new migration after changing `models/core.py`:
```bash
docker compose exec api alembic revision --autogenerate -m "description"
```

---

## Updating

```bash
# Mac / Linux
./quizbuilder update

# Windows
quizbuilder update
```

This gets the latest code, makes a backup, rebuilds the containers and runs any new migrations.

If a migration fails, the API doesn't start; `docker compose logs api` says why, and the backup is in `backups/`.

For production environments that need fine-grained control:
```bash
git pull
docker compose up -d --build
```

---

## Logs

```bash
docker compose logs -f api
docker compose logs -f web
```

API logs are structured JSON:
```json
{"time": "2026-04-08 12:00:00,000", "level": "INFO", "message": "{\"method\": \"POST\", \"path\": \"/api/v1/sessions/take/abc\", \"status\": 201, \"duration_ms\": 42}"}
```

---

## Scaling Considerations

The current setup is a single-node Docker Compose deployment — suitable for hundreds of concurrent takers per test.

For larger deployments:
- **Database**: move to a managed PostgreSQL service (RDS, Supabase, etc.) by updating `DATABASE_URL`
- **Media**: replace the local volume with S3-compatible object storage (requires changes to `media.py`)
- **API**: can be scaled horizontally (stateless); JWT auth and async SQLAlchemy support multiple workers
- **Sync mode WebSockets**: currently single-process; scaling horizontally requires a Redis pub/sub layer (deferred)
