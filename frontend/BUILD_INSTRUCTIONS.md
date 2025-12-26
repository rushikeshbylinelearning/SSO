# Frontend Build Instructions for Production

## ⚠️ IMPORTANT: Build with Environment Variables

When building the frontend for production, you **MUST** have the `.env` file with production values in the `frontend/` directory before running the build command.

## Step-by-Step Build Process

### 1. Create/Update Frontend .env File

```bash
cd frontend
cp env.production.example .env
```

### 2. Verify .env File Contents

Make sure your `frontend/.env` file contains:

```env
VITE_API_URL=https://sso.bylinelms.com/api
VITE_SSO_PORTAL_URL=https://sso.bylinelms.com
VITE_WS_URL=wss://sso.bylinelms.com
VITE_APP_ENV=production
VITE_DEV_MODE=false
VITE_DEBUG_MODE=false
```

### 3. Build for Production

```bash
# Make sure you're in the frontend directory
cd frontend

# Build with production mode
npm run build
```

**Important:** The build command will:
- Read environment variables from `.env` file
- Embed `VITE_*` variables into the build
- Create optimized production build in `dist/` directory

### 4. Verify Build

After building, check that the built files use production URLs:

```bash
# Check if production URL is in the build
grep -r "sso.bylinelms.com" dist/
# Should show the production URL

# Check that localhost is NOT in the build
grep -r "localhost:3003" dist/
# Should return nothing (or only in source maps if enabled)
```

## Common Issues

### Issue: Build Still Uses localhost

**Cause:** `.env` file is missing or doesn't have `VITE_API_URL` set.

**Solution:**
1. Verify `.env` file exists in `frontend/` directory
2. Check `VITE_API_URL` is set to production URL
3. Rebuild: `npm run build`

### Issue: Environment Variables Not Loading

**Cause:** Vite only loads variables prefixed with `VITE_` and only from `.env` file in the frontend directory.

**Solution:**
1. Make sure all variables start with `VITE_`
2. Make sure `.env` file is in `frontend/` directory (not root)
3. Restart build process

### Issue: Build Works But Runtime Uses Wrong URL

**Cause:** Environment variables are embedded at build time, not runtime.

**Solution:**
- Rebuild with correct `.env` file
- Clear browser cache
- Deploy new build

## Build Verification Checklist

After building, verify:

- [ ] `.env` file exists in `frontend/` directory
- [ ] `VITE_API_URL` is set to `https://sso.bylinelms.com/api`
- [ ] Build completed without errors
- [ ] `dist/` directory contains built files
- [ ] Production URL is in built files (check with grep)
- [ ] No localhost URLs in production build

## Quick Build Command

```bash
cd frontend && \
cp env.production.example .env && \
npm run build
```

## Deployment

After building:

```bash
# Copy built files to web server
sudo cp -r dist/* /var/www/sso-portal/
sudo chown -R www-data:www-data /var/www/sso-portal
```

---

**Remember:** Environment variables are embedded at **build time**, not runtime. You must rebuild if you change environment variables.











