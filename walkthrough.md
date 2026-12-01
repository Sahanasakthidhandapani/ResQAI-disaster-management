# Security Summary

- **API Key Protection**: `GEMINI_API_KEY` and `GOOGLE_CLOUD_VISION_API_KEY` remain strictly server-side (`server/config/env.ts`, `server/services/geminiClient.ts`, `server/services/visionClient.ts`) and are never exposed in `VITE_*` variables or browser bundles. Error handlers omit stack traces and credentials.
- **Upload & File Signature Validation**: Uploaded media files are checked for allowed MIME types (`image/jpeg`, `image/png`, `image/webp`, `image/tiff`, with `image/jpg` normalized), sanitized filenames, size caps (`15 MB` for imagery, `25 MB` for GIS datasets), and binary magic-byte signatures (`server/utils/fileValidation.ts`).
- **Input & Timestamp Validation**: Metadata fields, WGS84 bounds (`-90..90`, `-180..180`), and ISO timestamps (`captureTime`) are validated with Zod (`server/routes/api.ts`) before reaching orchestration or storage. CSV exports neutralize spreadsheet formula prefixes (`=`, `+`, `-`, `@`, `\t`, `\r`) via `escapeCsvCell` (`src/utils/exportUtils.ts`).
- **CORS & Split-Hosting Guard**: `server/app.ts` enforces origin allowlisting—supporting explicit `ALLOWED_ORIGINS` lockdown when set and permitting local/Vercel/Render/Cloud Run origins when unset—returning structured JSON `403` errors instead of HTML error pages.
- **Optional Operator Authentication**: Mutating endpoints (`POST /api/analyze`, `POST /api/temporal-compare`, `POST/DELETE /api/datasets/*`, `PATCH /api/recommendations/*/approval`, `PATCH /api/incidents/*/location`) enforce constant-time token verification (`OPERATOR_ACCESS_TOKEN` via `Authorization: Bearer` or `X-Operator-Token`) whenever configured.
- **Dependency Audit**: `bun audit` checked 353 packages and reported 0 vulnerabilities.

## PoC Verification

All automated unit/API tests (`npm test`), TypeScript checks (`npm run lint`), production build (`npm run build`), and live server checks on `http://localhost:3000` passed after the final code changes:

- **Automated Test Suite (`npm test`)**: 6/6 test files passed, 34/34 tests passed, including:
  - Spoofed image signature rejection (`POST /api/analyze` -> `400`).
  - Missing `GEMINI_API_KEY` failure handling (`503`, zero fabricated detections).
  - Invalid `captureTime` rejection (`400`) and `image/jpg` alias acceptance (`201`).
  - CORS origin enforcement (`https://resqai-chennai.vercel.app` allowed when `ALLOWED_ORIGINS` unset; `https://evil.example.com` blocked with `403`).
  - `OPERATOR_ACCESS_TOKEN` enforcement (`401` unauthenticated, `201` with Bearer token).
  - Human-approval-before-dispatch state gate (`409` on unapproved dispatch, `200` after approval).
- **Live Server Verification (`http://localhost:3000`)**:
  - `GET /api/health` -> `200 OK` (`geminiConfigured: true`, `cloudVisionConfigured: true`, `externalTrackersEnabled: false`).
  - `OPTIONS /api/analyze` (Origin `http://localhost:3000`) -> `204` with `Access-Control-Allow-Methods: GET,POST,PATCH,DELETE,OPTIONS` and `Access-Control-Allow-Headers: Content-Type,Authorization,X-Operator-Token,X-Requested-With`.
  - `POST /api/analyze` with spoofed non-image bytes -> `400 {"error":"File content signature does not match declared image MIME type."}`.
  - `POST /api/datasets/preview` with valid + invalid CSV coordinates -> `200` (`validCount: 1`, `invalidCount: 1`).
