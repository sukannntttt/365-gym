# SECURITY-FILE-CHECK.md
## 365 FITNESS GYM — Security File Audit Report

**Date:** 2026-12-06  
**Project:** 365 FITNESS GYM  
**Scan Type:** Pre-audit security file inspection (read-only)

---

## Executive Summary

| Status | Finding |
|--------|---------|
| 🔴 **CRITICAL** | **Live `.env` file exists with real production secrets** at `backend/.env` — contains MongoDB Atlas connection string with credentials, JWT secret, Resend API key, and Google OAuth Client ID |
| 🟡 **MEDIUM** | Google OAuth Client ID hardcoded in `client/auth.html:165` (public by design but should use env) |
| 🟢 **GOOD** | `.gitignore` correctly excludes `.env` files |
| 🟢 **GOOD** | No `.env` files tracked in git history |
| 🟢 **GOOD** | All secrets in source code use `process.env.*` references |
| 🟢 **GOOD** | Render configuration (`render.yaml`) uses `sync: false` for secrets |
| 🟢 **GOOD** | Netlify config files contain no secrets |

---

## 1. Environment Files Discovered

### 1.1 Active `.env` Files (Contain Real Secrets)

| File | Status | Contains |
|------|--------|----------|
| `backend/.env` | 🔴 **LIVE SECRETS** | MongoDB URI (with password), JWT_SECRET, RESEND_API_KEY, GOOGLE_CLIENT_ID, PORT |
| `backend/.env.example` | ✅ Safe | Template with placeholders only |

### 1.2 Example/Template `.env` Files (Safe — No Real Secrets)

| File | Status |
|------|--------|
| `iron-forge-gym/.env.example` | ✅ Template only |
| `iron-forge-gym/gym-website/server/.env.example` | ✅ Template only |
| `iron-forge-gym/gym-website-1/server/.env.example` | ✅ Template only |
| `iron-forge-gym/iron-forge-gym/.env.example` | ✅ Template only |
| `.git-rewrite/t/iron-forge-gym/.env.example` | ✅ Template only (in rewrite temp dir) |
| `.git-rewrite/t/iron-forge-gym/gym-website/server/.env.example` | ✅ Template only |
| `.git-rewrite/t/iron-forge-gym/gym-website-1/server/.env.example` | ✅ Template only |
| `.git-rewrite/t/iron-forge-gym/iron-forge-gym/.env.example` | ✅ Template only |

---

## 2. Secrets Analysis

### 2.1 Secrets Found in `backend/.env` (REDACTED)

| Secret Type | Line | Status |
|-------------|------|--------|
| **MongoDB Atlas URI** | 1 | 🔴 **Live credentials** — Contains username `sukantrai826_db_user` and password in connection string |
| **JWT_SECRET** | 2 | 🔴 **Live secret** — 64-char hex string |
| **RESEND_API_KEY** | 4 | 🔴 **Live key** — Starts with `re_` |
| **GOOGLE_CLIENT_ID** | 5 | 🔴 **Live ID** — OAuth client ID (public by design but should not be in repo) |

> **Note:** Actual values are **redacted** in this report. The file `backend/.env` contains production credentials that must be rotated before sharing.

### 2.2 Hardcoded Secrets in Source Code

| File | Line | Secret Type | Status |
|------|------|-------------|--------|
| `client/auth.html` | 165 | Google OAuth Client ID | 🟡 **Medium** — Hardcoded in frontend HTML. While Google Client IDs are public by OAuth design, best practice is to inject via build-time env var. |

### 2.3 Secrets Properly Referenced via `process.env`

All backend source files correctly reference secrets via environment variables:

| Secret | Files Referencing |
|--------|-------------------|
| `MONGO_URI` | `backend/config/db.js:4`, `backend/server.js:7` |
| `JWT_SECRET` | `backend/middleware/auth.js:5,15`, `backend/routes/auth.js:45,76,114` |
| `RESEND_API_KEY` | `backend/routes/auth.js:16` |
| `GOOGLE_CLIENT_ID` | `backend/routes/auth.js:17,92` |
| `PORT` | `backend/server.js:103` |
| `CORS_ORIGINS` | `backend/server.js:34` |
| `BACKEND_URL` | `backend/server.js:28` |

---

## 3. Git History Check

### 3.1 `.gitignore` Configuration

**File:** `.gitignore` (root)
```
node_modules/
backend/node_modules/
.env
backend/.env
.DS_Store
*.log
.agent/
.gemini/
.ipynb_checkpoints/
seed_error.txt
logs/
backend/logs/
```

✅ **Correctly excludes:** `.env` and `backend/.env`

### 3.2 Git History Scan Results

| Check | Result |
|-------|--------|
| `.env` files ever committed? | ❌ **No** — `git log --all --full-history --oneline -- "*.env"` returns empty |
| `backend/.env` in history? | ❌ **No** — `git log --all --full-history --oneline -- backend/.env` returns empty |
| Secrets in any committed file? | ❌ **No** — Grep scans found no MongoDB URIs, JWT secrets, or API keys in tracked files |

---

## 4. Deployment Configuration Files

### 4.1 `render.yaml` (Backend Deployment)

```yaml
services:
  - type: web
    name: gym-backend
    env: node
    region: oregon
    plan: free
    buildCommand: npm install
    startCommand: node backend/server.js
    envVars:
      - key: PORT
        value: 5000
      - key: MONGO_URI
        sync: false        # ✅ Not synced to repo
      - key: JWT_SECRET
        sync: false        # ✅ Not synced to repo
      - key: GOOGLE_CLIENT_ID
        sync: false        # ✅ Not synced to repo
      - key: RESEND_API_KEY
        sync: false        # ✅ Not synced to repo
```

✅ **Secure** — All secrets marked `sync: false`

### 4.2 Netlify Configuration

| File | Status |
|------|--------|
| `netlify.toml` (root) | ✅ No secrets — only build/redirect config |
| `client/netlify.toml` | ✅ No secrets — only build/redirect config |

---

## 5. Files Safe to Share vs. Must NOT Share

### ✅ SAFE TO SHARE (No Secrets)

| Category | Files |
|----------|-------|
| **Source Code** | All `backend/*.js`, `backend/routes/*.js`, `backend/middleware/*.js`, `backend/models/*.js`, `backend/config/*.js` |
| **Frontend** | `client/*.html`, `client/css/*.css`, `client/src/*.js` (except `auth.html` has Google Client ID) |
| **Config Templates** | `backend/.env.example`, `iron-forge-gym/**/.env.example` |
| **Deployment Config** | `render.yaml`, `netlify.toml`, `client/netlify.toml` |
| **Package Files** | `package.json`, `backend/package.json`, `package-lock.json`, `backend/package-lock.json` |
| **Documentation** | `README.md`, any `.md` files |
| **Docker** | `docker-compose.yml`, `Dockerfile*` |

### 🔴 MUST NOT SHARE (Contain Live Secrets)

| File | Reason |
|------|--------|
| `backend/.env` | Contains **production MongoDB credentials, JWT secret, Resend API key, Google OAuth Client ID** |

### 🟡 SHARE WITH CAUTION

| File | Reason | Mitigation |
|------|--------|------------|
| `client/auth.html` | Contains Google OAuth Client ID (line 165) | Client IDs are public by OAuth design, but consider injecting via build-time env var for consistency |

---

## 6. Pre-Share Checklist

Before sharing this project for security audit:

| Action | Status |
|--------|--------|
| 1. **Remove or exclude `backend/.env`** from shared archive | ⬜ Pending |
| 2. **Rotate all secrets** in `backend/.env` (MongoDB password, JWT_SECRET, RESEND_API_KEY) | ⬜ Pending |
| 3. **Update Google OAuth** authorized origins if domain changes | ⬜ Pending |
| 4. **Verify Render/Netlify env vars** are set in dashboard (not in repo) | ✅ Done (sync: false) |
| 5. **Share only `.env.example` templates** for reference | ✅ Available |

---

## 7. Recommendations

### Immediate (Before Sharing)
1. **Delete or move `backend/.env`** outside the project root before creating any archive
2. **Rotate MongoDB Atlas password** — the current credentials are exposed in the local `.env`
3. **Generate new JWT_SECRET** — `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`
4. **Rotate Resend API key** in Resend dashboard
5. **Consider rotating Google OAuth secret** (Client Secret) in Google Cloud Console — only Client ID is in `.env`, but best practice

### Ongoing Security Hygiene
1. **Use `.env.example` as template** — never commit real `.env`
2. **Add pre-commit hook** to prevent `.env` commits (e.g., `husky` + `git-secrets`)
3. **Inject Google Client ID at build time** for frontend — replace hardcoded value in `auth.html:165` with `process.env.GOOGLE_CLIENT_ID` via build tool (Vite, Webpack, or simple sed script)
4. **Enable MongoDB Atlas IP whitelist** and database user restrictions
5. **Monitor Render/Netlify logs** for unauthorized access attempts

---

## 8. File Tree Summary (Security-Relevant)

```
WEBSITE/
├── .gitignore                    ✅ Excludes .env files
├── backend/
│   ├── .env                      🔴 **LIVE SECRETS — DO NOT SHARE**
│   ├── .env.example              ✅ Safe template
│   ├── config/db.js              ✅ Uses process.env.MONGO_URI
│   ├── middleware/auth.js        ✅ Uses process.env.JWT_SECRET
│   ├── routes/auth.js            ✅ Uses process.env.* for all secrets
│   ├── server.js                 ✅ Uses process.env.* for config
│   └── package.json              ✅ No secrets
├── client/
│   ├── auth.html                 🟡 Has hardcoded GOOGLE_CLIENT_ID (line 165)
│   ├── netlify.toml              ✅ No secrets
│   └── src/api.js                ✅ Uses runtime domain detection
├── netlify.toml                  ✅ No secrets
├── render.yaml                   ✅ Secrets marked sync:false
└── iron-forge-gym/               ✅ Legacy/alternative versions — only .env.example files
    └── **/.env.example           ✅ All templates only
```

---

## 9. Verification Commands

Run these to verify before sharing:

```bash
# Confirm .env is not tracked
git ls-files | grep -E "\.env$"

# Confirm no secrets in tracked files
git grep -E "mongodb://|mongodb\+srv://|JWT_SECRET=|RESEND_API_KEY=|re_[a-zA-Z0-9]+" -- ":!*.example"

# Confirm .gitignore has .env
grep "^\.env$" .gitignore && grep "^backend/\.env$" .gitignore

# List files that would be archived (excluding .env)
git ls-files | grep -v "^\.env$" | head -20
```

---

**Report Generated:** 2026-12-06  
**Scanner:** Read-only inspection — no files modified  
**Classification:** CONFIDENTIAL — Contains file paths and line numbers for security findings