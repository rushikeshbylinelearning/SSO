@echo off
REM SSO Portal Frontend - Production Rebuild Script (Windows)
REM This script ensures the frontend is rebuilt with correct production environment variables

echo 🚀 SSO Portal Frontend - Production Rebuild
echo ==========================================
echo.

REM Check if we're in the frontend directory
if not exist "package.json" (
    echo ❌ Error: Must run this script from the frontend directory
    echo    Usage: cd frontend ^&^& rebuild-production.bat
    exit /b 1
)

REM Step 1: Create .env file from template
echo 📝 Step 1: Creating .env file...
if not exist ".env" (
    copy env.production.example .env >nul
    echo ✅ Created .env from template
) else (
    echo ⚠️  .env file already exists, checking contents...
)

REM Step 2: Update .env with production values
echo.
echo 📋 Step 2: Updating .env file with production values...

REM Create a temporary file with correct values
(
    echo VITE_API_URL=https://sso.bylinelms.com/api
    echo VITE_SSO_PORTAL_URL=https://sso.bylinelms.com
    echo VITE_WS_URL=wss://sso.bylinelms.com
    echo VITE_APP_ENV=production
    echo VITE_DEV_MODE=false
    echo VITE_DEBUG_MODE=false
) > .env

echo ✅ Updated .env file with production values
echo.
echo 📄 Current .env file contents:
echo ----------------------------------------
type .env
echo ----------------------------------------
echo.

REM Step 3: Clean previous build
echo 🧹 Step 3: Cleaning previous build...
if exist "dist" (
    rmdir /s /q dist
    echo ✅ Cleaned dist directory
) else (
    echo ℹ️  No previous build found
)

REM Step 4: Build
echo.
echo 🔨 Step 4: Building for production...
call npm run build

REM Step 5: Verify build
echo.
echo ✅ Step 5: Verifying build...
findstr /s /i "sso.bylinelms.com" dist\*.* >nul 2>&1
if %errorlevel% equ 0 (
    echo ✅ Production URL found in build
) else (
    echo ⚠️  WARNING: Production URL not found in build!
)

findstr /s /i "localhost:3003" dist\*.* >nul 2>&1
if %errorlevel% equ 0 (
    echo ❌ ERROR: localhost:3003 found in build! Build may be incorrect.
    exit /b 1
) else (
    echo ✅ No localhost URLs found in build
)

echo.
echo 🎉 Build completed successfully!
echo.
echo 📦 Next steps:
echo    1. Deploy the dist folder to your web server
echo    2. Clear browser cache and test
echo.

pause











