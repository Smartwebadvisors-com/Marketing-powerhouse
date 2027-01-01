#!/bin/bash
# Keep Larry fleet services alive (cron/watchdog). Secrets stay in existing mode-600 files.
B=/home/lanebot/larry_fleet; L=$B/logs
PGB=/usr/lib/postgresql/16/bin
$PGB/pg_isready -q -h 127.0.0.1 -p 55432 || $PGB/pg_ctl -D $B/pg/data -l $B/pg/pg.log start >/dev/null
pgrep -u lanebot -f '^/home/lanebot/larry_fleet/src/sightline/.venv/bin/python /home/lanebot/larry_fleet/run/sightline_serve.py' >/dev/null || \
  nohup /home/lanebot/larry_fleet/src/sightline/.venv/bin/python $B/run/sightline_serve.py >> $L/sightline.out 2>&1 &
pgrep -u lanebot -f '^node /home/lanebot/larry_fleet/src/Marketing-powerhouse/server.js' >/dev/null || \
  (cd $B/src/Marketing-powerhouse && set -a && [ -f $B/run/integrations.env ] && . $B/run/integrations.env; set +a && \
   HOST=127.0.0.1 PORT=3011 \
   STUDIO_AUTH_REQUIRED=1 \
   MP_PRIVATE_PILOT=1 \
   MP_ZERO_PAID_AI=1 \
   MP_AI_TRUSTED_HOSTS=mesh.p2pdojo.com,brain.p2pdojo.com \
   BIZDEV_DEMO=0 \
   BIZDEV_DATA_PATH=$B/data/business-development.json \
   FLEET_AI_QUEUE_PATH=$B/data/fleet-ai-queue.json \
   MP_LIVE_DISCOVERY_ENABLED=1 \
   MP_SCOPED_LIVE_DISCOVERY_ENABLED=1 \
   MP_ALLOW_LIVE_PROSPECT_RETRIEVAL=1 \
   MP_DISCOVERY_IMPORTS_DISABLED=1 \
   MP_OUTREACH_LIVE_TRANSPORT_ENABLED=0 \
   MP_OUTREACH_KILL_SWITCH=1 \
   MP_OUTREACH_SENDER_NAME=Larry \
   MP_OUTREACH_SENDER_EMAIL=larry@smartwebadvisors.com \
   MP_BIZDEV_FIXTURES_ENABLED=0 \
   MP_PLUGIN_PATH=$B/private/Marketing-Powerhouse-0.9.22 \
   BGA_PLUGIN_PATH=$B/private/Business-Growth-Advisor-0.9.0 \
   BGA_RUNTIME_PATH=$B/private/Business-Growth-Advisor-0.9.0/skills/client-workspace/scripts/bga_runtime/workflow.py \
   MP_FLEET_INFERENCE_ENABLED=1 \
   MP_FLEET_REQUIRED_MODEL=qwen2.5:14b-instruct \
   MP_FLEET_INFERENCE_WAIT_MS=180000 \
   FLEET_AI_DEVICE_TOKENS_PATH=$B/data/fleet-ai-devices.json \
   FLEET_AI_WORKER_TOKEN=$([ -f $B/run/fleet_ai_worker_token ] && cat $B/run/fleet_ai_worker_token || true) \
   STUDIO_PASSWORD=$(cat $B/run/fleet_password) STUDIO_DATA_PATH=$B/data/powerhouse_studio.json \
   nohup node /home/lanebot/larry_fleet/src/Marketing-powerhouse/server.js >> $L/powerhouse.out 2>&1 &)
[ -f $B/run/fleet_ai_worker_token ] && { pgrep -u lanebot -f 'scripts/fleet-ai-worker.cjs' >/dev/null || \
  (cd $B/src/Marketing-powerhouse && \
   FLEET_AI_WORKER_TOKEN=$(cat $B/run/fleet_ai_worker_token) \
   FLEET_AI_WORKER_ID=larry-prod-qwen-retrieval \
   MP_FLEET_SERVER_URL=http://127.0.0.1:3011 \
   MP_MODEL_ENDPOINT=http://127.0.0.1:11434/api/generate \
   MP_MODEL_NAME=qwen2.5:0.5b \
   MP_MODEL_FALLBACK_NAME=qwen2.5:0.5b \
   MP_PRIVATE_PILOT=0 \
   MP_LIVE_DISCOVERY_ENABLED=1 \
   MP_ALLOW_LIVE_PROSPECT_RETRIEVAL=1 \
   MP_MODEL_TIMEOUT_MS=180000 \
   FLEET_AI_WORKER_POLL_MS=5000 \
   nohup node scripts/fleet-ai-worker.cjs >> $L/fleet-ai-worker.out 2>&1 &) }
[ -f $B/run/tunnel_token ] && { pgrep -u lanebot -f '^/usr/local/bin/cloudflared .*larry-fleet' >/dev/null || \
  TUNNEL_TOKEN=$(cat $B/run/tunnel_token) nohup /usr/local/bin/cloudflared --no-autoupdate --metrics 127.0.0.1:0 --logfile $L/larry-fleet-tunnel.log tunnel --protocol http2 --edge-ip-version 4 run >> $L/tunnel.out 2>&1 & }
exit 0
