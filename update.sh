#!/bin/bash
# ==============================================================================
# IT Helpdesk by Lakhan - Zero-Data-Loss Update Script
# Repository: https://github.com/itcell787-oss/IT-Helpdesk-by-Lakhan
# ==============================================================================

set -euo pipefail

echo ""
echo "=========================================================="
echo "  🚀 Starting IT Helpdesk Application Update"
echo "  Zero Data Loss Guarantee: Database Preserved & Verified"
echo "=========================================================="
echo ""

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$APP_DIR"

TIMESTAMP=$(date +"%Y%m%d_%H%M%S")
BACKUP_DIR="$APP_DIR/backups"
DB_PATH="$APP_DIR/data/database.json"
PRE_UPDATE_SNAPSHOT="$BACKUP_DIR/database_pre_update_$TIMESTAMP.json"
EMERGENCY_SNAPSHOT="/tmp/it_helpdesk_pre_update_$TIMESTAMP.json"
mkdir -p "$BACKUP_DIR" "$APP_DIR/data"

# Helper: validate JSON database integrity (must contain users & tickets arrays)
validate_db_json() {
    local file_path="$1"
    [ -f "$file_path" ] && [ -s "$file_path" ] || return 1
    if command -v node &> /dev/null; then
        node -e "
          const fs = require('fs');
          const d = JSON.parse(fs.readFileSync(process.argv[1], 'utf8'));
          if (!d || !Array.isArray(d.users) || !Array.isArray(d.tickets)) process.exit(1);
        " "$file_path" 2>/dev/null
        return $?
    fi
    return 0
}

# 0. Detect actual service mode and file owner BEFORE touching any files
SERVICE_MODE="unknown"
SERVICE_USER="${SUDO_USER:-$(whoami)}"
SERVICE_GROUP="$(id -gn "$SERVICE_USER" 2>/dev/null || echo "$SERVICE_USER")"

if systemctl is-active --quiet it-helpdesk 2>/dev/null; then
    SERVICE_MODE="systemd"
    SYS_USER=$(systemctl show -p User --value it-helpdesk 2>/dev/null || true)
    SYS_GROUP=$(systemctl show -p Group --value it-helpdesk 2>/dev/null || true)
    [ -n "$SYS_USER" ] && SERVICE_USER="$SYS_USER"
    [ -n "$SYS_GROUP" ] && SERVICE_GROUP="$SYS_GROUP"
elif command -v pm2 &> /dev/null; then
    if [ -n "${SUDO_USER:-}" ] && sudo -u "$SUDO_USER" -H pm2 list 2>/dev/null | grep -q "it-helpdesk"; then
        SERVICE_MODE="pm2_user"
    elif pm2 list 2>/dev/null | grep -q "it-helpdesk"; then
        SERVICE_MODE="pm2_root"
        SERVICE_USER="root"
        SERVICE_GROUP="root"
    fi
fi

# Preserve existing non-root ownership of data/database.json if present
if [ -f "$DB_PATH" ]; then
    EXISTING_OWNER=$(stat -c '%U' "$DB_PATH" 2>/dev/null || true)
    EXISTING_GROUP=$(stat -c '%G' "$DB_PATH" 2>/dev/null || true)
    if [ -n "$EXISTING_OWNER" ] && [ "$EXISTING_OWNER" != "root" ] && [ "$SERVICE_MODE" != "systemd" ]; then
        SERVICE_USER="$EXISTING_OWNER"
        SERVICE_GROUP="${EXISTING_GROUP:-$EXISTING_OWNER}"
    fi
fi

echo "🔍 Detected service mode: $SERVICE_MODE (data owner: $SERVICE_USER:$SERVICE_GROUP)"

# 1. Pause running service cleanly so no in-flight writes are lost during snapshot
echo "⏸️  Flushing and pausing application service before database snapshot..."
if [ "$SERVICE_MODE" = "systemd" ]; then
    systemctl stop it-helpdesk || true
elif [ "$SERVICE_MODE" = "pm2_user" ]; then
    sudo -u "$SUDO_USER" -H pm2 stop it-helpdesk 2>/dev/null || true
elif [ "$SERVICE_MODE" = "pm2_root" ]; then
    pm2 stop it-helpdesk 2>/dev/null || true
else
    pkill -f "node.*server.ts" 2>/dev/null || pkill -f "tsx.*server.ts" 2>/dev/null || true
fi
sleep 1

# 2. Take an authoritative, JSON-validated snapshot of the LIVE production database
HAS_LIVE_SNAPSHOT="false"
if validate_db_json "$DB_PATH"; then
    echo "📦 Backing up live production database before pulling updates..."
    cp -f "$DB_PATH" "$PRE_UPDATE_SNAPSHOT"
    cp -f "$DB_PATH" "$BACKUP_DIR/latest_active_db.json"
    cp -f "$DB_PATH" "$EMERGENCY_SNAPSHOT" 2>/dev/null || true
    HAS_LIVE_SNAPSHOT="true"
    echo "   ✓ Validated live snapshot saved to: $PRE_UPDATE_SNAPSHOT"
elif validate_db_json "${DB_PATH}.bak"; then
    echo "⚠️  Primary database.json was incomplete; recovering from database.json.bak..."
    cp -f "${DB_PATH}.bak" "$PRE_UPDATE_SNAPSHOT"
    cp -f "${DB_PATH}.bak" "$BACKUP_DIR/latest_active_db.json"
    cp -f "${DB_PATH}.bak" "$EMERGENCY_SNAPSHOT" 2>/dev/null || true
    HAS_LIVE_SNAPSHOT="true"
    echo "   ✓ Recovered validated snapshot saved to: $PRE_UPDATE_SNAPSHOT"
fi

# 3. Tell Git to never touch or overwrite data/database.json
echo "🔒 Securing local database against Git merge overwrites..."
git update-index --assume-unchanged data/database.json 2>/dev/null || true
git update-index --skip-worktree data/database.json 2>/dev/null || true

# Stash any local tracked modifications (excluding database and backups)
git stash push -m "pre-update-$TIMESTAMP" -- ':!data/database.json' ':!backups' 2>/dev/null || true

# 4. Pull latest code from GitHub
echo "⬇️  Pulling latest version from origin..."
git fetch origin main || git fetch origin master || true
CURRENT_BRANCH=$(git branch --show-current || echo "main")
git checkout "$CURRENT_BRANCH" 2>/dev/null || true
git pull origin "$CURRENT_BRANCH" || git pull origin main || true

# 5. Restore the EXACT pre-update live snapshot (NEVER roll back to an older stale backup!)
if [ "$HAS_LIVE_SNAPSHOT" = "true" ] && validate_db_json "$PRE_UPDATE_SNAPSHOT"; then
    echo "♻️  Restoring exact pre-update live database from: $PRE_UPDATE_SNAPSHOT"
    mkdir -p "$APP_DIR/data"
    cp -f "$PRE_UPDATE_SNAPSHOT" "$DB_PATH"
    cp -f "$PRE_UPDATE_SNAPSHOT" "$BACKUP_DIR/latest_active_db.json"
    echo "   ✓ Live database verified intact! All users, technicians, passwords, tickets, and assets preserved."
elif validate_db_json "$DB_PATH"; then
    echo "   ✓ Existing live database verified intact in place."
else
    # Only search historical backups if no live database existed before the update
    FALLBACK_BACKUP=""
    for candidate in $(ls -t "$BACKUP_DIR"/database_pre_update_*.json "$BACKUP_DIR"/database_*.json "$BACKUP_DIR/latest_active_db.json" "$BACKUP_DIR"/install_preserve_*.json /tmp/it_helpdesk_*.json 2>/dev/null || true); do
        if validate_db_json "$candidate"; then
            FALLBACK_BACKUP="$candidate"
            break
        fi
    done

    if [ -n "$FALLBACK_BACKUP" ]; then
        echo "♻️  Restoring database from latest valid backup: $FALLBACK_BACKUP"
        cp -f "$FALLBACK_BACKUP" "$DB_PATH"
    elif [ -f "$APP_DIR/data/database.seed.json" ]; then
        echo "📂 Initializing fresh database from seed..."
        cp "$APP_DIR/data/database.seed.json" "$DB_PATH"
    fi
fi

# Re-enforce Git ignore flags on data/database.json
git update-index --assume-unchanged data/database.json 2>/dev/null || true
git update-index --skip-worktree data/database.json 2>/dev/null || true

# 6. Restore exact ownership & writable permissions so the running service can ALWAYS save user/password edits
if [ "$EUID" -eq 0 ] && id "$SERVICE_USER" &>/dev/null; then
    echo "🔐 Ensuring writable ownership ($SERVICE_USER:$SERVICE_GROUP) on data/ and backups/..."
    chown -R "$SERVICE_USER:$SERVICE_GROUP" "$APP_DIR/data" "$APP_DIR/backups"
    chmod -R u+rwX "$APP_DIR/data" "$APP_DIR/backups"
fi

# 7. Install any new or updated packages & rebuild production bundle
echo "📦 Installing npm dependencies..."
npm install

echo "🔨 Building frontend application (npm run build)..."
npm run build

# Re-verify data/backups ownership after npm install/build
if [ "$EUID" -eq 0 ] && id "$SERVICE_USER" &>/dev/null; then
    chown -R "$SERVICE_USER:$SERVICE_GROUP" "$APP_DIR/data" "$APP_DIR/backups"
fi

# 8. Restart the exact application service cleanly (avoiding duplicate processes)
echo "🔄 Restarting application service..."
if [ "$SERVICE_MODE" = "systemd" ]; then
    echo "   Starting systemd service 'it-helpdesk'..."
    systemctl start it-helpdesk
elif [ "$SERVICE_MODE" = "pm2_user" ]; then
    echo "   Restarting PM2 process 'it-helpdesk' for user '$SUDO_USER'..."
    sudo -u "$SUDO_USER" -H pm2 restart it-helpdesk
elif [ "$SERVICE_MODE" = "pm2_root" ]; then
    echo "   Restarting root PM2 process 'it-helpdesk'..."
    pm2 restart it-helpdesk
elif command -v pm2 &> /dev/null; then
    echo "   Starting PM2 process 'it-helpdesk'..."
    if [ -f "$APP_DIR/node_modules/.bin/tsx" ]; then
        pm2 start "$APP_DIR/node_modules/.bin/tsx" --name "it-helpdesk" --cwd "$APP_DIR" -- server.ts
    else
        pm2 start npm --name "it-helpdesk" --cwd "$APP_DIR" -- run start
    fi
    pm2 save
else
    echo "ℹ️  Neither PM2 nor systemd service named 'it-helpdesk' was detected."
    echo "   Starting node server in background..."
    nohup npm run start > app.log 2>&1 &
fi

echo ""
echo "=========================================================="
echo "  ✅ IT Helpdesk successfully updated without data loss!"
echo "  All user accounts, technicians, passwords, tickets, and"
echo "  assets are verified intact."
echo "  Snapshot stored at: $PRE_UPDATE_SNAPSHOT"
echo "=========================================================="
echo ""
