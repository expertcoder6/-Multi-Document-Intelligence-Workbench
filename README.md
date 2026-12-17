# Multi-Document Intelligence Workbench

Initial npm workspace foundation for a React + TypeScript frontend and Express + TypeScript API, with shared Zod contracts and a Prisma PostgreSQL schema.

## Development

Requires Node.js 18.18+ and npm 9+.

```sh
npm install
cp .env.example .env
npm run dev       # API at http://localhost:4000
npm run dev:web   # Vite at http://localhost:5173
npm run typecheck
npm run build
```

The API currently exposes a liveness route at `/health/live`. Configure a local PostgreSQL database in `DATABASE_URL` before running Prisma commands. See [ARCHITECTURE.md](./ARCHITECTURE.md) for module boundaries, flows, security decisions, and the initial data/API design.

## Database setup

Create a PostgreSQL database and set its connection string in `apps/api/.env` (`DATABASE_URL`). Copy the checked-in `.env.example` there, then edit the username, password, host, and port to match your installation. Keep `.env` out of version control.

```sh
npm run db:validate
npm run db:generate
npm run db:migrate       # development: apply migrations and create new ones
npm run db:seed          # synthetic development data; disabled when NODE_ENV=production
npm run db:verify        # checks seeded relations and cascade behavior with a temporary fixture
npm run db:migrate:status
```

Use `npm run db:migrate:deploy` to apply committed migrations in deployment environments. The API connects on startup and reports database readiness at `/health/ready`.

## REST API

Analysis routes are under `/api/analyses`; document upload/list routes are under `/api/analyses/:id/documents`; individual document routes are under `/api/documents/:id`. Create an analysis with `{ "title": "...", "instruction": "..." }` (the database field is `userPrompt`; that name is also accepted). History supports `page`, `limit`, `sortBy`, `sortOrder`, and an optional `status` filter.

Uploads use the repeated multipart field `files` and accept PDF, TXT, and CSV. Default limits are 20 MiB per file and 10 documents per request and analysis; configure `MAX_UPLOAD_FILE_SIZE_BYTES` and `MAX_DOCUMENTS_PER_ANALYSIS` in `apps/api/.env`. Image/OCR uploads are not enabled. Valid uploads return individual `uploaded` statuses; mixed batches use HTTP 207, all rejected files use 422, file/request limit violations use 413, and database write failures return 503 after removing the affected staged file. Stored bytes are private under `STORAGE_DIR` and are not returned from API responses.

Responses use `{ "data": ... }` and errors use `{ "error": { "code": "...", "message": "..." }, "requestId": "..." }`. The API includes Helmet headers, CORS, request IDs, structured request logs, a general API rate limit, and a stricter upload rate limit.

Run the end-to-end HTTP checks against a migrated development database with `npm run api:verify`. The verification script uses synthetic records and a temporary storage directory; its oversized-file case was run with a 4 KiB test limit.
