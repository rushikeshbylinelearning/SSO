#!/bin/bash

# SSO Portal Frontend - Production Rebuild Script
# This script ensures the frontend is rebuilt with correct production environment variables

set -e  # Exit on error

echo "🚀 SSO Portal Frontend - Production Rebuild"
echo "=========================================="
echo ""

# Check if we're in the frontend directory
if [ ! -f "package.json" ]; then
    echo "❌ Error: Must run this script from the frontend directory"
    echo "   Usage: cd frontend && ./rebuild-production.sh"
    exit 1
fi

# Step 1: Create .env file from template
echo "📝 Step 1: Creating .env file..."
if [ ! -f ".env" ]; then
    cp env.production.example .env
    echo "✅ Created .env from template"
else
    echo "⚠️  .env file already exists, checking contents..."
fi

# Step 2: Verify .env contains production values
echo ""
echo "📋 Step 2: Verifying .env file contents..."
if grep -q "VITE_API_URL=https://sso.bylinelms.com/api" .env; then
    echo "✅ VITE_API_URL is set correctly"
else
    echo "⚠️  VITE_API_URL not found or incorrect, updating..."
    # Remove existing VITE_API_URL line and add correct one
    sed -i '/^VITE_API_URL=/d' .env
    echo "VITE_API_URL=https://sso.bylinelms.com/api" >> .env
    echo "✅ Updated VITE_API_URL"
fi

if grep -q "VITE_SSO_PORTAL_URL=https://sso.bylinelms.com" .env; then
    echo "✅ VITE_SSO_PORTAL_URL is set correctly"
else
    echo "⚠️  VITE_SSO_PORTAL_URL not found or incorrect, updating..."
    sed -i '/^VITE_SSO_PORTAL_URL=/d' .env
    echo "VITE_SSO_PORTAL_URL=https://sso.bylinelms.com" >> .env
    echo "✅ Updated VITE_SSO_PORTAL_URL"
fi

if grep -q "VITE_WS_URL=wss://sso.bylinelms.com" .env; then
    echo "✅ VITE_WS_URL is set correctly"
else
    echo "⚠️  VITE_WS_URL not found or incorrect, updating..."
    sed -i '/^VITE_WS_URL=/d' .env
    echo "VITE_WS_URL=wss://sso.bylinelms.com" >> .env
    echo "✅ Updated VITE_WS_URL"
fi

# Ensure production mode
sed -i '/^VITE_APP_ENV=/d' .env
echo "VITE_APP_ENV=production" >> .env
sed -i '/^VITE_DEV_MODE=/d' .env
echo "VITE_DEV_MODE=false" >> .env
sed -i '/^VITE_DEBUG_MODE=/d' .env
echo "VITE_DEBUG_MODE=false" >> .env

echo ""
echo "📄 Current .env file contents:"
echo "----------------------------------------"
cat .env
echo "----------------------------------------"
echo ""

# Step 3: Clean previous build
echo "🧹 Step 3: Cleaning previous build..."
rm -rf dist
echo "✅ Cleaned dist directory"

# Step 4: Build
echo ""
echo "🔨 Step 4: Building for production..."
npm run build

# Step 5: Verify build
echo ""
echo "✅ Step 5: Verifying build..."
if grep -r "sso.bylinelms.com" dist/ > /dev/null 2>&1; then
    echo "✅ Production URL found in build"
else
    echo "⚠️  WARNING: Production URL not found in build!"
fi

if grep -r "localhost:3003" dist/ > /dev/null 2>&1; then
    echo "❌ ERROR: localhost:3003 found in build! Build may be incorrect."
    exit 1
else
    echo "✅ No localhost URLs found in build"
fi

echo ""
echo "🎉 Build completed successfully!"
echo ""
echo "📦 Next steps:"
echo "   1. Deploy: sudo cp -r dist/* /var/www/sso-portal/"
echo "   2. Set permissions: sudo chown -R www-data:www-data /var/www/sso-portal"
echo "   3. Clear browser cache and test"
echo ""











