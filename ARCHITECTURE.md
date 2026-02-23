# MemoryVault Architecture

## 1. Overview
MemoryVault is a Next.js App Router application that captures or uploads short personal videos, encrypts them in the browser, and stores ciphertext files in the authenticated user's Google Drive.

Core properties:
- Authentication: Google OAuth via NextAuth.
- Storage: Google Drive (`drive.file` scope), no app database.
- Security model: plaintext video never sent to server; server receives encrypted bytes plus encryption metadata.
- Consent: cookie-backed consent signature + timestamp before vault actions.

## 2. Runtime and Stack
- Framework: Next.js 16 (App Router) + React 19 + TypeScript.
- Auth: `next-auth` with Google provider.
- External API: Google Drive API via `googleapis`.
- Testing: Vitest unit tests for core utility logic.

Entrypoints:
- UI shell: `/Users/spnitestflight/Documents/project MemoryVault/src/app/layout.tsx`
- Main page: `/Users/spnitestflight/Documents/project MemoryVault/src/app/page.tsx`
- Main feature component: `/Users/spnitestflight/Documents/project MemoryVault/src/components/persona-vault.tsx`

## 3. High-Level Flow
1. User signs in with Google.
2. On sign-in callback, app attempts to ensure `ContinuumPersona/Memories` folder exists in Drive.
3. Client checks consent status (`/api/consent/status`) and Drive quota (`/api/drive/storage`).
4. User records or uploads a video (max 10 minutes, MP4 upload path).
5. Client encrypts bytes using passphrase-derived AES-256-GCM.
6. Client uploads encrypted file + metadata (`iv`, `salt`, `algoVersion`, `durationSeconds`, `originalMimeType`) to API.
7. API writes encrypted file to Drive and stores metadata in Drive `appProperties`.
8. User can list, update, download encrypted file, or delete file.

## 4. Module Boundaries

### 4.1 UI Layer
- `/Users/spnitestflight/Documents/project MemoryVault/src/components/persona-vault.tsx`

Responsibilities:
- Session-aware step flow (`login -> consent -> drive -> capture -> preview -> manage`).
- Consent form submission and status fetch.
- Storage quota fetch and low-space blocking.
- MediaRecorder lifecycle for webcam/mic capture.
- File upload selection + duration validation.
- Client-side encryption via `encryptBlob`.
- CRUD interactions with `/api/video/*` endpoints.

### 4.2 Auth Layer
- `/Users/spnitestflight/Documents/project MemoryVault/src/lib/auth.ts`
- `/Users/spnitestflight/Documents/project MemoryVault/src/types/next-auth.d.ts`
- `/Users/spnitestflight/Documents/project MemoryVault/src/app/api/auth/[...nextauth]/route.ts`
- `/Users/spnitestflight/Documents/project MemoryVault/src/app/api/auth/google/route.ts`

Responsibilities:
- Configure Google OAuth provider and Drive scope.
- Persist Google `access_token` in JWT/session.
- Extend session type with `accessToken` and user `id`.
- Provide auth route handlers and convenience redirect route.

### 4.3 API Utilities
- `/Users/spnitestflight/Documents/project MemoryVault/src/lib/api.ts`
- `/Users/spnitestflight/Documents/project MemoryVault/src/lib/server-session.ts`

Responsibilities:
- Shared auth guard for API routes.
- Shared error-response helper for route failures.

### 4.4 Drive Integration
- `/Users/spnitestflight/Documents/project MemoryVault/src/lib/drive.ts`

Responsibilities:
- Instantiate Drive client from access token.
- Ensure app folder tree exists.
- Query Drive storage quota.
- Upload/update/list/download/delete encrypted files.
- Map Drive file metadata into `VideoItem` shape.

### 4.5 Security and Validation Utilities
- `/Users/spnitestflight/Documents/project MemoryVault/src/lib/crypto.ts`
- `/Users/spnitestflight/Documents/project MemoryVault/src/lib/video-validation.ts`
- `/Users/spnitestflight/Documents/project MemoryVault/src/lib/storage.ts`
- `/Users/spnitestflight/Documents/project MemoryVault/src/lib/constants.ts`

Responsibilities:
- PBKDF2 + AES-GCM encryption/decryption primitives.
- Video type and duration constraints.
- Storage threshold calculations and byte formatting.
- Shared constants (max duration, low-space threshold, folder names).

## 5. API Surface

### Auth
- `GET/POST /api/auth/[...nextauth]` - NextAuth handlers.
- `GET /api/auth/google` - redirect helper to Google sign-in route.

### Consent
- `POST /api/consent/submit`
  - Requires authenticated session.
  - Input JSON: `{ signature: string }`.
  - Sets cookies: `cpv_consent_signature`, `cpv_consent_timestamp`.
- `GET /api/consent/status`
  - Returns `consented` based on cookies and auth status.

### Drive/Video
- `GET /api/drive/storage`
  - Returns Drive quota + `isLowSpace`.
- `GET /api/video/list`
  - Returns encrypted files from app Drive folder.
- `POST /api/video/upload`
  - Multipart form with encrypted file and encryption metadata.
- `PUT /api/video/update/:id`
  - Multipart form to replace encrypted file content/metadata.
- `DELETE /api/video/delete/:id`
  - Deletes Drive file.
- `GET /api/video/download/:id`
  - Streams encrypted bytes as download (`.enc`).
- `POST /api/video/record`
  - Session-guarded telemetry stub (`start`/`stop` echo); does not persist recording state.

## 6. Data Model (No Database)
Primary persisted artifacts are Google Drive files:
- File content: encrypted bytes (`application/octet-stream`).
- File metadata (`appProperties`):
  - `durationSeconds`
  - `iv`
  - `salt`
  - `algoVersion`
  - `originalMimeType`

Consent state is short-lived and cookie-based (8 hours), not persisted server-side.

## 7. Security Model
- Encryption happens client-side using Web Crypto.
- Key derivation: PBKDF2 (SHA-256, 250k iterations) from user passphrase + random salt.
- Cipher: AES-256-GCM with random 12-byte IV.
- Server and Drive store ciphertext and metadata, not passphrase.
- If passphrase is lost, content is unrecoverable by design.

## 8. Constraints and Operational Limits
- Max video duration: 600 seconds.
- Upload path enforces MP4 extension/type for user-provided files.
- Recording may produce browser-supported MIME (`video/mp4` preferred, fallback to WebM codecs).
- Recording/upload blocked when Drive free space is below 100 MB.

## 9. Testing Status
Current unit coverage:
- Encryption/decryption roundtrip (`src/lib/crypto.test.ts`).
- Duration limit boundaries (`src/lib/video-validation.test.ts`).
- Low-space threshold logic (`src/lib/storage.test.ts`).

Not currently covered by tests:
- API route behavior and auth failures.
- Consent cookie lifecycle/expiry behavior.
- Drive integration failures/retries.
- Client component workflow (record, preview, upload, update).

## 10. Known Risks and Improvement Targets
- Consent persistence is cookie-only; users lose consent state across expiry/device.
- `POST /api/video/record` is currently a stub and may give false sense of server-side tracking.
- Metadata completeness checks differ between upload and update routes (upload validates `iv/salt/algoVersion`, update currently does not).
- Download endpoint names file by `id.enc` rather than original/semantic name.

## 11. Environment Dependencies
Required env vars:
- `NEXTAUTH_URL`
- `NEXTAUTH_SECRET`
- `GOOGLE_CLIENT_ID`
- `GOOGLE_CLIENT_SECRET`

Reference: `/Users/spnitestflight/Documents/project MemoryVault/.env.example`
