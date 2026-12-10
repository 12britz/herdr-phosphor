#!/bin/sh
# One sample of CPU and RAM use for the Phosphor bar, printed as "CPU% RAM%".
# The mod runs this on a timer; nothing here keeps state.

# CPU busy = user + system.
# macOS: iostat's second sample is the live interval and costs almost no CPU
# (top takes most of a core for a second, so it skewed its own reading).
cpu=""
if [ "$(uname)" = Darwin ] && command -v iostat >/dev/null 2>&1; then
  cpu=$(iostat -c 2 -w 1 2>/dev/null | awk 'NF >= 12 { v = $(NF-5) + $(NF-4) } END { if (v != "") printf "%.0f", v }')
fi
if [ -z "$cpu" ]; then
  cpu=$(top -l 1 -n 0 2>/dev/null | awk -F'[:, ]+' '/CPU usage/ {print $3+$5; exit}')
fi
if [ -z "$cpu" ]; then
  # Linux: /proc/stat, user + nice + system since boot.
  cpu=$(awk '/^cpu / {t=0; for (i=2;i<=NF;i++) t+=$i; if (t>0) printf "%.0f", ($2+$3+$4)*100/t; exit}' /proc/stat 2>/dev/null)
fi

# RAM used: active + wired + compressed on macOS.
used=$(vm_stat 2>/dev/null | awk -v ps="$(sysctl -n hw.pagesize 2>/dev/null)" '
  /Pages active/ {a=$3}
  /Pages wired down/ {w=$4}
  /Pages occupied by compressor/ {c=$5}
  END { if (a != "") { gsub(/\./,"",a); gsub(/\./,"",w); gsub(/\./,"",c); print (a+w+c)*ps } }')
total=$(sysctl -n hw.memsize 2>/dev/null)

# Linux: MemTotal - MemAvailable.
if [ -z "$total" ] || [ -z "$used" ]; then
  set -- $(awk '/MemTotal/ {t=$2} /MemAvailable/ {a=$2} END {print (t-a)*1024, t*1024}' /proc/meminfo 2>/dev/null)
  used=$1
  total=$2
fi

awk -v c="${cpu:-0}" -v u="${used:-0}" -v t="${total:-0}" 'BEGIN {
  r = (t > 0) ? u*100/t : 0
  if (c < 0) c = 0; if (c > 100) c = 100
  if (r < 0) r = 0; if (r > 100) r = 100
  printf "%.0f %.0f\n", c, r
}'
