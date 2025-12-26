# 🚨 URGENT: Frontend Must Be Rebuilt

## Current Problem
The production build is trying to connect to `http://localhost:3003/api/auth/me` instead of `https://sso.bylinelms.com/api`.

**This is because the build was created WITHOUT the `.env` file with production values.**

## ⚠️ CRITICAL: You MUST Rebuild

The current deployed build has `localhost:3003` hardcoded in it. You **MUST** rebuild with the correct environment variables.

## Step-by-Step Rebuild Instructions

### 1. Navigate to Frontend Directory
```bash
cd sso/frontend
```

### 2. Create/Verify .env File
```bash
# Copy the example file
cp env.production.example .env

# Edit the file to ensure it has these EXACT values:
nano .env
```

### 3. Verify .env File Contents
Your `frontend/.env` file MUST contain:

```env
VITE_API_URL=https://sso.bylinelms.com/api
VITE_SSO_PORTAL_URL=https://sso.bylinelms.com
VITE_WS_URL=wss://sso.bylinelms.com
VITE_APP_ENV=production
VITE_DEV_MODE=false
VITE_DEBUG_MODE=false
```

**IMPORTANT:** 
- No spaces around the `=` sign
- No quotes around values
- Must be in `frontend/` directory (not root)

### 4. Clean Previous Build
```bash
# Remove old build
rm -rf dist
```

### 5. Rebuild with Production Mode
```bash
# Build with production mode (this reads .env file)
npm run build
```

**Expected output:**
```
🚀 Vite config for mode: production, command: build
vite v4.x.x building for production...
✓ built in X.XXs
```

### 6. Verify Build Contains Production URL
```bash
# Check that production URL is in the build
grep -r "sso.bylinelms.com" dist/

# Verify localhost is NOT in the build
grep -r "localhost:3003" dist/
# Should return NOTHING (or only in comments if any)
```

### 7. Deploy New Build
```bash
# Copy to web server
sudo cp -r dist/* /var/www/sso-portal/

# Set permissions
sudo chown -R www-data:www-data /var/www/sso-portal

# Reload nginx (if needed)
sudo systemctl reload nginx
```

## Verification After Deployment

1. **Clear browser cache completely** (Ctrl+Shift+Delete)
2. Open `https://sso.bylinelms.com` in incognito/private window
3. Open DevTools (F12) → Network tab
4. Try to login
5. Check network requests:
   - ✅ Should see: `https://sso.bylinelms.com/api/auth/login`
   - ✅ Should see: `https://sso.bylinelms.com/api/auth/me`
   - ❌ Should NOT see: `http://localhost:3003`

## Why This Happens

Vite embeds environment variables **at build time** into the JavaScript bundle. If the `.env` file doesn't exist or doesn't have `VITE_API_URL` set when you run `npm run build`, it will use fallback values which were pointing to localhost.

## Quick Rebuild Command

```bash
cd sso/frontend && \
cp env.production.example .env && \
echo "VITE_API_URL=https://sso.bylinelms.com/api" >> .env && \
echo "VITE_SSO_PORTAL_URL=https://sso.bylinelms.com" >> .env && \
echo "VITE_WS_URL=wss://sso.bylinelms.com" >> .env && \
echo "VITE_APP_ENV=production" >> .env && \
echo "VITE_DEV_MODE=false" >> .env && \
echo "VITE_DEBUG_MODE=false" >> .env && \
rm -rf dist && \
npm run build
```

## Troubleshooting

### Still seeing localhost after rebuild?
1. Verify `.env` file exists: `cat frontend/.env`
2. Check build output for errors
3. Verify you're deploying the NEW build (check file timestamps)
4. Clear browser cache completely
5. Try incognito/private window

### Build fails?
1. Check Node.js version: `node --version` (should be 16+)
2. Check npm version: `npm --version`
3. Try: `rm -rf node_modules && npm install`
4. Check for syntax errors in `.env` file

---

**This rebuild is MANDATORY - the current production build will NOT work until rebuilt with correct environment variables.**











