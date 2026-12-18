#!/bin/bash
# GPU Monitor - writes stats to config/gpu_stats.json every 5s
CONFIG_DIR="/home/mimi/smartdev-hub/config"

while true; do
  OUTPUT=$(nvidia-smi --query-gpu=name,utilization.gpu,memory.used,memory.total,temperature.gpu --format=csv,noheader,nounits 2>/dev/null)
  if [ $? -eq 0 ] && [ -n "$OUTPUT" ]; then
    NAME=$(echo "$OUTPUT" | cut -d',' -f1 | xargs)
    USAGE=$(echo "$OUTPUT" | cut -d',' -f2 | xargs)
    MEM_USED=$(echo "$OUTPUT" | cut -d',' -f3 | xargs)
    MEM_TOTAL=$(echo "$OUTPUT" | cut -d',' -f4 | xargs)
    TEMP=$(echo "$OUTPUT" | cut -d',' -f5 | xargs)
    printf '{"name":"%s","usage":%s,"mem_used":%s,"mem_total":%s,"temp":%s}\n' \
      "$NAME" "$USAGE" "$MEM_USED" "$MEM_TOTAL" "$TEMP" > "$CONFIG_DIR/gpu_stats.json"
  fi
  sleep 5
done
