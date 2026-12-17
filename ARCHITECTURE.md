# Multi-Document Intelligence Workbench — Architecture

## Scope and system architecture

The first release is a single-tenant-ready modular application that accepts a set of documents plus a natural-language instruction and returns a structured, traceable analysis. The browser talks only to the Express API. The API owns validation, authorization hooks, orchestration, persistence, and storage access. PostgreSQL is the system of record, Prisma is the only database access layer, and uploaded bytes live in a private storage adapter (local private disk in development; private object storage in production). A worker process should consume durable analysis jobs so HTTP requests do not hold long-running model calls open. The mock provider makes the pipeline deterministic in local development and tests.

```text
React + TypeScript ── HTTP/JSON ──> Express API ──> Services / Repositories ──> Prisma ──> PostgreSQL
                                           │
                                           ├──> private Storage adapter (original bytes)
                                           └──> durable job queue ──> Analysis worker
                                                                      ├── parser / normalizer / chunker
                                                                      ├── per-document analysis ──> LLM provider
                                                                      ├── cross-document comparison
                                                                      └── structured findings + evidence
```

## Proposed folder structure

```text
apps/
  api/                         Express API and worker entry points
    prisma/schema.prisma       relational model and migrations
    src/{config,controllers,middleware,processors,providers,repositories,routes,services,storage,workers}
  web/                         React + Vite client
    src/{app,components,features,lib,pages}
packages/
  contracts/                   shared Zod schemas and inferred API types
  tsconfig/                     reusable strict TypeScript bases
docs/                           architecture and operational notes
```

Keep HTTP handlers thin: controllers translate validated HTTP input to service calls; services coordinate use cases; repositories encapsulate Prisma queries; processors implement extraction, normalization, chunking, analysis, and comparison; providers adapt model APIs; storage adapters handle bytes. React components render state and delegate network/state behavior to feature hooks and client modules.

## Database design (initial Prisma model plan)

- `User`: identity and ownership boundary. Authentication provider details can be added once the identity provider is selected.
- `Workspace`: tenant/project boundary, owned by a user; documents and analyses belong to a workspace.
- `Document`: original filename, media type, byte size, checksum, storage key, lifecycle status, and timestamps. Never store upload bytes in PostgreSQL.
- `DocumentVersion`: immutable uploaded version and extraction metadata, parser/version, normalized text reference, and status. Retain a link to the source `Document`.
- `DocumentChunk`: ordered text span with page/section hints and character offsets, associated with one document version. Chunks preserve boundaries and support scoped retrieval.
- `Analysis`: workspace, instruction, status, provider/model metadata, configuration snapshot, timestamps, and failure summary.
- `AnalysisDocument`: join of an analysis and a specific document version, with processing status. This pins exactly which version was analyzed.
- `ExtractedFact`: source-derived value/text and evidence location, kept distinct from model interpretations.
- `Finding`: structured conclusion, kind/severity/confidence, and whether it is a source fact or an AI interpretation.
- `Evidence`: links a finding to an analysis document, chunk, and/or source span with quote/snippet and offsets; supports multiple sources per finding.
- `Comparison`: optional typed relationship between findings/documents (agreement, conflict, gap, trend) with its own evidence links.
- `AnalysisEvent`: append-only lifecycle/audit events for analysis history and diagnostics.

Use UUID identifiers, foreign keys, explicit indexes on ownership/status/created time and analysis joins, unique checksums where appropriate, and cascading deletes only where retention policy permits. Tenant ownership is checked in services/repositories on every read and write. Add migrations from the schema; do not use raw SQL except when a documented database feature cannot be represented with Prisma.

## API design

Prefix routes with `/api/v1`. Return a stable envelope: success `{ "data": ..., "meta"?: ... }`; error `{ "error": { "code": "...", "message": "...", "details"?: [...] }, "requestId": "..." }`. Validate request parameters, JSON, and multipart metadata with shared Zod schemas. Include request IDs and structured logs; never log document text, secrets, or raw prompts.

- `POST /workspaces/:workspaceId/documents` — multipart upload, repeated `files`; response gives document IDs and validation results.
- `GET /workspaces/:workspaceId/documents` — paginated document list and lifecycle state.
- `GET /documents/:documentId` / `DELETE /documents/:documentId` — metadata/status and deletion request.
- `POST /workspaces/:workspaceId/analyses` — `{ instruction, documentIds, options? }`, pins current versions and enqueues work; returns `202` and analysis ID.
- `GET /analyses/:analysisId` — lifecycle state and summary.
- `GET /analyses/:analysisId/results` — structured findings, comparisons, and provenance/evidence links.
- `GET /workspaces/:workspaceId/analyses` — paginated history.
- `GET /health/live` and `/health/ready` — process and dependency health without exposing configuration.

Use pagination limits, idempotency support for job creation where useful, and stable machine-readable error codes. Generate OpenAPI from route schemas in a later implementation phase.

## Document-processing flow

1. Authenticate and authorize workspace; stream upload through byte/count limits into a private quarantine location.
2. Validate extension, declared media type, detected file signature, size, and checksum; reject unsupported, malformed, or encrypted files. Scan files before promotion where scanning is available.
3. Persist metadata and an immutable version; move/mark the object as accepted only after validation.
4. Dispatch extraction asynchronously through a parser adapter (initially PDF and plain text; add formats deliberately). Enforce CPU, memory, and time limits.
5. Normalize extracted text while preserving page/section boundaries, offsets, and parser metadata; do not silently discard layout information needed for evidence.
6. Create ordered chunks within each document version, retaining page/section and character-span references. Never concatenate different documents into a single source text or lose their IDs.
7. Persist extraction status and provenance metadata; surface retryable failures distinctly from rejected uploads.

## AI-processing flow

1. Create an analysis with a snapshot of the instruction, selected document versions, provider, model, and prompt/schema versions; enqueue an idempotent job.
2. Analyze each document independently, in bounded chunks. Each provider request includes only that document's scoped context and stable document/chunk IDs. Return schema-constrained candidate facts and interpretations with evidence references.
3. Validate provider output with Zod; verify referenced document/chunk IDs and quoted evidence against persisted spans. Keep extracted facts as parser/source records and AI interpretations as separate records.
4. Run a cross-document comparison stage over the validated per-document summaries/facts, with explicit source IDs and no merged anonymous context. Require each cross-document claim to cite the supporting documents and spans on each side.
5. Validate and persist typed findings, comparisons, confidence, and evidence links transactionally; mark job complete only after persistence. Track partial failures and retries without duplicating results.
6. Return results with provenance: every finding links to one or more documents and exact evidence spans (page/section and offsets), with source-derived facts visibly distinguished from interpretations.

Provider interface should expose typed per-document and comparison operations, cancellation/timeouts, token and cost metadata, and normalized errors. The mock provider returns deterministic fixture outputs through the same schemas and pipeline as a real provider. Never make model output executable or treat it as trusted input.

## Security approach

- Keep secrets in environment variables or a managed secret store; commit only `.env.example` with placeholders. Ignore local environment files, uploaded files, generated output, and build artifacts.
- Authenticate every API request and enforce workspace ownership at the service boundary. Add rate limits, CSRF protection if cookie auth is used, and restrictive CORS.
- Stream uploads with per-file/request limits; allowlist formats, verify actual signatures, use random storage keys, store outside the web root, and prevent path traversal. Apply malware scanning and quarantine/promotion states in production.
- Encrypt transport and storage; scope object access to the server and use short-lived authorized download links only if downloads are introduced. Define retention/deletion and backup policies before production.
- Treat extracted documents and model outputs as untrusted. Escape rendered text, defend against prompt injection by treating instructions/document contents as data, and avoid exposing one tenant's content to another.
- Redact sensitive data from logs and telemetry; audit access to documents and analyses. Configure provider data handling and retention before sending customer content to any hosted model.

## Shared conventions

Shared contracts own Zod schemas and inferred TypeScript request/response types. API errors use typed codes and one centralized error middleware. Configuration is parsed once at startup and fails fast on invalid environment. Use structured JSON logs with request/job correlation IDs. Repositories are the only Prisma callers; services own business rules and transactions.

## Testing strategy

- Unit tests: Zod contracts, normalization/chunk span mapping, upload policy, provider adapters (including deterministic mock), comparison rules, and evidence verification.
- Repository/integration tests: Prisma against an isolated PostgreSQL instance; migrations, ownership filters, transactions, and deletion/retention behavior.
- API tests: multipart validation, response/error envelopes, authorization, lifecycle states, and pagination using an in-memory/mock storage adapter and mock provider.
- End-to-end tests: upload multiple documents, analyze, and verify that per-document boundaries and evidence links survive to the rendered results.
- Security/regression cases: oversized and spoofed files, malformed parser inputs, path traversal names, cross-workspace access, prompt injection content, retries/idempotency, and log redaction.
- CI gates: install from lockfile, lint/format check, unit/integration tests, Prisma schema validation, and strict typecheck/build. Keep provider/network calls out of deterministic tests.

## Decisions to resolve before production

Select authentication/identity provider, supported file formats and size/retention limits, object storage and malware scanning services, durable job queue, LLM vendor/model and data-processing terms, deployment target, and tenant/deletion policy. The foundation keeps these behind adapters and environment-backed configuration so those choices do not leak through business logic.
