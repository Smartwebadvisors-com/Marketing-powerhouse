#!/usr/bin/env bash
# One-command rollback for the single-node Larry Marketing Powerhouse deployment.
# Run on the hub: bash scripts/rollback_powerhouse.sh [backup-id]
set -euo pipefail

APP_ROOT="${MP_APP_ROOT:-/home/lanebot/larry_fleet/src/Marketing-powerhouse}"
DATA_ROOT="${MP_DATA_ROOT:-/home/lanebot/larry_fleet/data}"
CREATIVE_ROOT="${CREATIVE_STUDIO_ROOT:-$DATA_ROOT/creative-studio}"
BACKUP_ROOT="${CREATIVE_BACKUP_ROOT:-$CREATIVE_ROOT/backups}"
BACKUP_ID="${1:-}"

if [[ -z "$BACKUP_ID" ]]; then
  while IFS= read -r candidate; do
    if [[ -f "$BACKUP_ROOT/$candidate/manifest.json" ]]; then
      BACKUP_ID="$candidate"
      break
    fi
  done < <(find "$BACKUP_ROOT" -mindepth 1 -maxdepth 1 -type d -printf '%f\n' 2>/dev/null | sort -r)
fi
if [[ -z "$BACKUP_ID" || ! -f "$BACKUP_ROOT/$BACKUP_ID/manifest.json" ]]; then
  echo "No valid backup manifest found. Backups root: $BACKUP_ROOT" >&2
  exit 1
fi

BACKUP_DIR="$BACKUP_ROOT/$BACKUP_ID"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
SAFETY_DIR="$BACKUP_ROOT/pre-rollback-$STAMP"
mkdir -p "$SAFETY_DIR"

copy_if_present() {
  local src="$1" dest="$2"
  [[ -f "$src" ]] || return 0
  mkdir -p "$(dirname "$dest")"
  cp -a "$src" "$dest"
}

echo "Saving pre-rollback copies to $SAFETY_DIR"
copy_if_present "${MP_STUDIO_DATA_PATH:-$DATA_ROOT/studio.json}" "$SAFETY_DIR/studio.json"
copy_if_present "$DATA_ROOT/campaigns.json" "$SAFETY_DIR/campaigns.json"
copy_if_present "$CREATIVE_ROOT/creative-store.json" "$SAFETY_DIR/creative-store.json"
if [[ -d "$CREATIVE_ROOT/workspaces" ]]; then
  mkdir -p "$SAFETY_DIR/workspaces"
  cp -a "$CREATIVE_ROOT/workspaces/." "$SAFETY_DIR/workspaces/"
fi

echo "Restoring backup $BACKUP_ID"
copy_if_present "$BACKUP_DIR/studio.json" "${MP_STUDIO_DATA_PATH:-$DATA_ROOT/studio.json}"
copy_if_present "$BACKUP_DIR/campaigns.json" "$DATA_ROOT/campaigns.json"
copy_if_present "$BACKUP_DIR/creative-store.json" "$CREATIVE_ROOT/creative-store.json"
if [[ -d "$BACKUP_DIR/workspaces" ]]; then
  mkdir -p "$CREATIVE_ROOT/workspaces"
  rm -rf "$CREATIVE_ROOT/workspaces.tmp-restore"
  mkdir -p "$CREATIVE_ROOT/workspaces.tmp-restore"
  cp -a "$BACKUP_DIR/workspaces/." "$CREATIVE_ROOT/workspaces.tmp-restore/"
  rm -rf "$CREATIVE_ROOT/workspaces.previous-$STAMP"
  mv "$CREATIVE_ROOT/workspaces" "$CREATIVE_ROOT/workspaces.previous-$STAMP" 2>/dev/null || true
  mv "$CREATIVE_ROOT/workspaces.tmp-restore" "$CREATIVE_ROOT/workspaces"
fi

echo "Restarting Marketing Powerhouse node process if it is running from $APP_ROOT"
restarted=0
for pid in $(pgrep -f 'node( .*)?server\.js' 2>/dev/null || true); do
  cwd="$(readlink "/proc/$pid/cwd" 2>/dev/null || true)"
  if [[ "$cwd" == "$APP_ROOT" ]]; then
    kill "$pid" 2>/dev/null || true
    restarted=1
  fi
done

if [[ "$restarted" == 1 ]]; then
  echo "Process signalled; the existing run.sh watchdog should restart it."
else
  echo "No matching node process found. Start Marketing Powerhouse with the normal run.sh supervisor."
fi

echo "Rollback complete from backup $BACKUP_ID"
echo "Manifest: $BACKUP_DIR/manifest.json"
echo "Pre-rollback safety copy: $SAFETY_DIR"
