# Project MemoryVault (MVP)

A Next.js 14+ App Router MVP for encrypted personal video memories stored directly in each user's Google Drive.

## Stack

- Next.js + TypeScript + Tailwind CSS
- NextAuth.js (Google OAuth)
- Google Drive API (`drive.file` scope)
- Client-side AES-256-GCM encryption via Web Crypto API
- No database (Drive metadata is the source)

## Features

- Google sign-in and secure session handling
- Auto-creates `/ContinuumPersona/Memories/` folder in Drive
- Consent workflow with digital signature (session cookie)
- Drive quota check with blocking warning under 100MB
- Record video with `MediaRecorder` (hard stop at 10 minutes)
- Upload `.mp4` with max 10-minute validation
- Preview before upload
- Client-side encryption (server never receives plaintext video)
- List/update/delete/download encrypted videos

## Required Google Setup

1. Create a Google Cloud project.
2. Enable APIs:
   - Google Drive API
3. Configure OAuth consent screen.
4. Create OAuth Client ID (Web application).
5. Add authorized redirect URI:
   - `https://localhost:3000/api/auth/callback/google`
   - For local non-HTTPS development you may also use `http://localhost:3000/api/auth/callback/google`

## Environment Variables

Copy `.env.example` to `.env.local` and fill values:

- `NEXTAUTH_URL`
- `NEXTAUTH_SECRET`
- `GOOGLE_CLIENT_ID`
- `GOOGLE_CLIENT_SECRET`

## Run Locally

```bash
npm install
npm run dev
```

Open `http://localhost:3000`.

## API Routes

- `GET /api/auth/google` (redirects into NextAuth Google sign-in)
- `POST /api/consent/submit`
- `GET /api/consent/status`
- `POST /api/video/record`
- `POST /api/video/upload`
- `GET /api/video/list`
- `PUT /api/video/update/:id`
- `DELETE /api/video/delete/:id`
- `GET /api/video/download/:id`
- `GET /api/drive/storage`

## Tests

```bash
npm run test
```

Coverage includes:

- video duration limit validation
- encryption/decryption roundtrip
- Drive low-space threshold logic

## Security Notes

- Upload flow only accepts encrypted payloads.
- Encryption metadata (`iv`, `salt`, version) is stored in Drive app properties.
- If a user loses passphrase, decryption is not possible.
- Use HTTPS in production and set a strong `NEXTAUTH_SECRET`.
# memoryVault
