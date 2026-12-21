#!/usr/bin/env bash
# ShopSnap (Track B) · Single-node 2-GPU vLLM + NGINX cluster manager
#
# Usage:
#   cluster.sh c1 [--adapter DIR]         1 replica on GPU 0 (:8001), --max-num-seqs 1,   nginx_c1.conf
#   cluster.sh c2 [--adapter DIR]         1 replica on GPU 0 (:8001), --max-num-seqs 256, nginx_c2.conf
#   cluster.sh c3 [--adapter DIR]         2 replicas GPU 0 (:8001) + GPU 1 (:8002), 256,  nginx.conf
#   cluster.sh stop                       stop NGINX, all vLLM replicas and lingering VLLM::EngineCore
#   cluster.sh stop-gpu1 [--at EPOCH]     SIGKILL GPU 1 (:8002) only (failover test; GPU 0 & NGINX stay up)
#   cluster.sh start-gpu1 [--adapter DIR] bring GPU 1 (:8002) back after failover without restarting NGINX
#   cluster.sh status                     show mode, replica /health, NGINX and GPU memory/util
#
# Environment overrides:
#   HW_DIR (/root/hw) · ADAPTER_DIR (/root/hw/results/train/weights/adapter) · AI_API_KEY
#   BASE_MODEL (Qwen/Qwen3-VL-2B-Instruct) · GPU_MEM_UTIL (0.90) · MAX_MODEL_LEN (4096)
#   MAX_LOGPROBS (20) · C2_MAX_NUM_SEQS (256) · C3_MAX_NUM_SEQS (256) · READY_TIMEOUT (600)

set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
HW_DIR="${HW_DIR:-/root/hw}"
SERVING_RESULTS_DIR="${SERVING_RESULTS_DIR:-${HW_DIR}/results/serving}"
RUNTIME_DIR="${RUNTIME_DIR:-/root/hw/runtime}"
LOG_DIR="${LOG_DIR:-${HW_DIR}/logs/serve}"

BASE_MODEL="${BASE_MODEL:-Qwen/Qwen3-VL-2B-Instruct}"
ADAPTER_DIR="${ADAPTER_DIR:-${HW_DIR}/results/train/weights/adapter}"
LORA_NAME="${LORA_NAME:-shopsnap}"
GPU_MEM_UTIL="${GPU_MEM_UTIL:-0.90}"
MAX_MODEL_LEN="${MAX_MODEL_LEN:-4096}"
MAX_LOGPROBS="${MAX_LOGPROBS:-20}"
C2_MAX_NUM_SEQS="${C2_MAX_NUM_SEQS:-256}"
C3_MAX_NUM_SEQS="${C3_MAX_NUM_SEQS:-256}"
READY_TIMEOUT="${READY_TIMEOUT:-600}"
GPU_FREE_MEM_MB="${GPU_FREE_MEM_MB:-1024}"

VLLM_BIN="${VLLM_BIN:-$(command -v vllm 2>/dev/null || echo vllm)}"
NGINX_BIN="${NGINX_BIN:-$(command -v nginx 2>/dev/null || echo nginx)}"
NGINX_PID_FILE="/tmp/shopsnap_nginx.pid"

ulimit -n 65536 2>/dev/null || true

utc_now() {
  date -u +"%Y-%m-%dT%H:%M:%S.%3NZ"
}

log() {
  printf '[%s] %s\n' "$(utc_now)" "$*"
}

die() {
  printf '[%s] ERROR: %s\n' "$(utc_now)" "$*" >&2
  exit 1
}

ensure_dirs() {
  mkdir -p "$SERVING_RESULTS_DIR" "$LOG_DIR"
  mkdir -p "$RUNTIME_DIR"
  chmod 700 "$RUNTIME_DIR"
  mkdir -p /tmp/shopsnap_nginx_body /tmp/shopsnap_nginx_proxy \
           /tmp/shopsnap_nginx_fastcgi /tmp/shopsnap_nginx_uwsgi /tmp/shopsnap_nginx_scgi
}

ensure_api_key() {
  local key_file="${RUNTIME_DIR}/api_key"
  local map_file="${RUNTIME_DIR}/apikey.map"

  if [ -n "${AI_API_KEY:-}" ]; then
    ( umask 077; printf '%s\n' "$AI_API_KEY" > "$key_file" )
    log "API key synced from AI_API_KEY env -> ${key_file}"
  elif [ -s "$key_file" ]; then
    log "API key reused from ${key_file}"
  else
    local gen
    if command -v openssl >/dev/null 2>&1; then
      gen="sk-shopsnap-$(openssl rand -hex 24)"
    else
      gen="sk-shopsnap-$(python3 -c 'import secrets; print(secrets.token_hex(24))')"
    fi
    ( umask 077; printf '%s\n' "$gen" > "$key_file" )
    log "API key generated -> ${key_file}"
  fi

  local key
  key="$(tr -d '\r\n' < "$key_file")"
  [ -n "$key" ] || die "API key in ${key_file} is empty"
  ( umask 077; printf '"Bearer %s" 1;\n' "$key" > "$map_file" )
}

read_api_key() {
  tr -d '\r\n' < "${RUNTIME_DIR}/api_key"
}

check_adapter() {
  [ -d "$ADAPTER_DIR" ] || die "Adapter directory not found: ${ADAPTER_DIR}"
  [ -f "${ADAPTER_DIR}/adapter_config.json" ] || die "adapter_config.json not found in ${ADAPTER_DIR}"
  if [ -z "${MAX_LORA_RANK:-}" ]; then
    MAX_LORA_RANK="$(python3 - "${ADAPTER_DIR}/adapter_config.json" <<'PY'
import json, sys
cfg = json.load(open(sys.argv[1], encoding="utf-8"))
r = int(cfg.get("r", 16))
print(max(16, r))
PY
)"
  fi
  log "Adapter verified: ${ADAPTER_DIR} (max-lora-rank=${MAX_LORA_RANK})"
}

kill_gpu_compute_pids() {
  local gpu="$1"
  command -v nvidia-smi >/dev/null 2>&1 || return 0
  local pids
  pids="$(nvidia-smi --id="$gpu" --query-compute-apps=pid --format=csv,noheader 2>/dev/null | tr -d ' ' | grep -E '^[0-9]+$' || true)"
  [ -z "$pids" ] && return 0
  local p
  for p in $pids; do
    log "Killing lingering GPU ${gpu} compute process PID ${p}"
    kill -KILL "$p" 2>/dev/null || true
  done
}

wait_gpus_free() {
  command -v nvidia-smi >/dev/null 2>&1 || {
    log "WARNING: nvidia-smi not found; skipping GPU free check"
    return 0
  }
  local gpus=("$@")
  local i g apps mem busy
  for i in $(seq 1 30); do
    busy=0
    for g in "${gpus[@]}"; do
      apps="$(nvidia-smi --id="$g" --query-compute-apps=pid --format=csv,noheader 2>/dev/null | tr -d ' ' | grep -E '^[0-9]+$' || true)"
      mem="$(nvidia-smi --id="$g" --query-gpu=memory.used --format=csv,noheader,nounits 2>/dev/null | tr -d ' ' | head -n1 || echo 0)"
      mem="${mem%%.*}"
      [[ "$mem" =~ ^[0-9]+$ ]] || mem=0
      if [ -n "$apps" ] || [ "$mem" -ge "$GPU_FREE_MEM_MB" ]; then
        busy=1
      fi
    done
    if [ "$busy" -eq 0 ]; then
      log "GPUs (${gpus[*]}) are free"
      return 0
    fi
    if [ "$i" -eq 10 ] || [ "$i" -eq 20 ]; then
      if [ "${#gpus[@]}" -ge 2 ]; then
        pkill -9 -f "[V]LLM::EngineCore" 2>/dev/null || true
        pkill -9 -f "[v]llm serve" 2>/dev/null || true
      fi
      for g in "${gpus[@]}"; do
        kill_gpu_compute_pids "$g"
      done
    fi
    sleep 1
  done
  nvidia-smi --query-gpu=index,name,memory.used,memory.total,utilization.gpu --format=csv >&2 || true
  nvidia-smi --query-compute-apps=gpu_uuid,pid,process_name,used_memory --format=csv >&2 || true
  die "GPUs (${gpus[*]}) are still occupied after waiting 30s"
}

stop_nginx() {
  if [ -f "$NGINX_PID_FILE" ]; then
    local npid
    npid="$(tr -d ' \r\n' < "$NGINX_PID_FILE" 2>/dev/null || true)"
    if [ -n "$npid" ] && kill -0 "$npid" 2>/dev/null; then
      kill -TERM "$npid" 2>/dev/null || true
      for _ in $(seq 1 10); do
        kill -0 "$npid" 2>/dev/null || break
        sleep 0.5
      done
      kill -KILL "$npid" 2>/dev/null || true
    fi
    rm -f "$NGINX_PID_FILE"
  fi
  pkill -TERM -f "[n]ginx: master process.*${HERE}" 2>/dev/null || true
  pkill -TERM -f "[n]ginx: master process.*shopsnap" 2>/dev/null || true
  sleep 0.5
}

stop_vllm() {
  local f pid
  for f in "${RUNTIME_DIR}"/replica_*.pid; do
    [ -f "$f" ] || continue
    pid="$(tr -d ' \r\n' < "$f" 2>/dev/null || true)"
    if [ -n "$pid" ]; then
      kill -TERM -- -"$pid" 2>/dev/null || kill -TERM "$pid" 2>/dev/null || true
    fi
  done
  pkill -TERM -f "[v]llm serve" 2>/dev/null || true
  pkill -TERM -f "[V]LLM::EngineCore" 2>/dev/null || true
  pkill -TERM -f "[E]ngineCore" 2>/dev/null || true

  for _ in $(seq 1 20); do
    if ! pgrep -f "[v]llm serve|[V]LLM::EngineCore" >/dev/null 2>&1; then
      break
    fi
    sleep 1
  done

  for f in "${RUNTIME_DIR}"/replica_*.pid; do
    [ -f "$f" ] || continue
    pid="$(tr -d ' \r\n' < "$f" 2>/dev/null || true)"
    if [ -n "$pid" ]; then
      kill -KILL -- -"$pid" 2>/dev/null || kill -KILL "$pid" 2>/dev/null || true
    fi
    rm -f "$f"
  done
  pkill -KILL -f "[v]llm serve" 2>/dev/null || true
  pkill -KILL -f "[V]LLM::EngineCore" 2>/dev/null || true
  pkill -KILL -f "[E]ngineCore" 2>/dev/null || true
  rm -f "${RUNTIME_DIR}/mode"
}

start_replica() {
  local gpu="$1"
  local port="$2"
  local max_seqs="$3"
  local key
  key="$(read_api_key)"
  local logfile="${LOG_DIR}/vllm_${port}.log"

  log "Starting vLLM replica: GPU=${gpu} port=${port} max_num_seqs=${max_seqs} gpu_mem_util=${GPU_MEM_UTIL} model=${BASE_MODEL} lora=${LORA_NAME}"
  setsid nohup env \
    NCCL_CUMEM_HOST_ENABLE=0 \
    CUDA_VISIBLE_DEVICES="$gpu" \
    VLLM_API_KEY="$key" \
    "$VLLM_BIN" serve "$BASE_MODEL" \
      --enable-lora \
      --lora-modules "${LORA_NAME}=${ADAPTER_DIR}" \
      --max-lora-rank "$MAX_LORA_RANK" \
      --max-logprobs "$MAX_LOGPROBS" \
      --max-num-seqs "$max_seqs" \
      --gpu-memory-utilization "$GPU_MEM_UTIL" \
      --max-model-len "$MAX_MODEL_LEN" \
      --limit-mm-per-prompt '{"image": 1}' \
      --host 127.0.0.1 \
      --port "$port" \
    > "$logfile" 2>&1 < /dev/null &
  local pid=$!
  printf '%s\n' "$pid" > "${RUNTIME_DIR}/replica_${port}.pid"
  log "Replica port=${port} launched (pid=${pid}, log=${logfile})"
}

wait_replicas_ready() {
  local ports=("$@")
  local key
  key="$(read_api_key)"
  local t0
  t0="$(date +%s)"
  local elapsed ok p code pid

  log "Waiting for /health on port(s): ${ports[*]} (timeout ${READY_TIMEOUT}s)"
  while :; do
    ok=0
    for p in "${ports[@]}"; do
      pid="$(tr -d ' \r\n' < "${RUNTIME_DIR}/replica_${p}.pid" 2>/dev/null || true)"
      if [ -n "$pid" ] && ! kill -0 "$pid" 2>/dev/null; then
        log "Replica port=${p} (pid=${pid}) exited unexpectedly. Last 40 log lines:"
        tail -n 40 "${LOG_DIR}/vllm_${p}.log" >&2 || true
        die "Replica port=${p} died during startup"
      fi
      code="$(curl -s -o /dev/null -m 3 -w '%{http_code}' "http://127.0.0.1:${p}/health" || echo 000)"
      if [ "$code" = "200" ]; then
        ok=$((ok + 1))
      fi
    done

    elapsed=$(( $(date +%s) - t0 ))
    if [ "$ok" -eq "${#ports[@]}" ]; then
      log "All replicas healthy (${ok}/${#ports[@]}) in ${elapsed}s"
      break
    fi
    if [ "$elapsed" -ge "$READY_TIMEOUT" ]; then
      for p in "${ports[@]}"; do
        log "Timeout tail of ${LOG_DIR}/vllm_${p}.log:"
        tail -n 25 "${LOG_DIR}/vllm_${p}.log" >&2 || true
      done
      die "Timed out waiting for replicas (${ports[*]}) after ${READY_TIMEOUT}s"
    fi
    if [ $((elapsed % 20)) -lt 2 ]; then
      log "  t=${elapsed}s ready=${ok}/${#ports[@]}"
    fi
    sleep 2
  done

  # Verify /v1/models exposes both base model and LoRA adapter on each replica
  for p in "${ports[@]}"; do
    local body
    body="$(curl -fsS -m 5 -H "Authorization: Bearer ${key}" "http://127.0.0.1:${p}/v1/models")" \
      || die "Replica port=${p} /v1/models check failed"
    echo "$body" | grep -q "\"${LORA_NAME}\"" || die "Replica port=${p} missing LoRA model ${LORA_NAME}"
    echo "$body" | grep -q "\"${BASE_MODEL}\"" || die "Replica port=${p} missing base model ${BASE_MODEL}"
  done
}

sync_nginx_configs() {
  # Keep clean (key-free) nginx configs in results/serving/ for submission evidence
  cp -f "${HERE}/nginx.conf" "${SERVING_RESULTS_DIR}/nginx.conf"
  cp -f "${HERE}/nginx_c1.conf" "${SERVING_RESULTS_DIR}/nginx_c1.conf"
  cp -f "${HERE}/nginx_c2.conf" "${SERVING_RESULTS_DIR}/nginx_c2.conf"
}

start_nginx() {
  local conf="$1"
  [ -f "$conf" ] || die "NGINX config not found: ${conf}"
  command -v "$NGINX_BIN" >/dev/null 2>&1 || die "nginx not found in PATH (install with: apt install -y nginx)"

  # Never truncate nginx_access.log or nginx_error.log (README requires continuous log)
  sync_nginx_configs
  "$NGINX_BIN" -t -c "$conf"
  stop_nginx
  "$NGINX_BIN" -c "$conf"
  sleep 1

  local h with_k no_k key
  key="$(read_api_key)"
  h="$(curl -s -o /dev/null -m 5 -w '%{http_code}' http://127.0.0.1:8080/health || echo 000)"
  with_k="$(curl -s -o /dev/null -m 5 -w '%{http_code}' -H "Authorization: Bearer ${key}" http://127.0.0.1:8080/v1/models || echo 000)"
  no_k="$(curl -s -o /dev/null -m 5 -w '%{http_code}' http://127.0.0.1:8080/v1/models || echo 000)"
  log "NGINX check (${conf##*/}): health=${h} with_key=${with_k} no_key=${no_k}"
  [ "$h" = "200" ] && [ "$with_k" = "200" ] && [ "$no_k" = "401" ] \
    || die "NGINX verification failed (expected health=200 with_key=200 no_key=401)"
}

cmd_up() {
  local mode="$1"
  ensure_dirs
  ensure_api_key
  check_adapter

  log "=== Switching cluster to ${mode} ==="
  stop_nginx
  stop_vllm

  case "$mode" in
    c1)
      wait_gpus_free 0
      start_replica 0 8001 1
      wait_replicas_ready 8001
      start_nginx "${HERE}/nginx_c1.conf"
      printf 'c1 max_num_seqs=1 ports=8001\n' > "${RUNTIME_DIR}/mode"
      ;;
    c2)
      wait_gpus_free 0
      start_replica 0 8001 "$C2_MAX_NUM_SEQS"
      wait_replicas_ready 8001
      start_nginx "${HERE}/nginx_c2.conf"
      printf 'c2 max_num_seqs=%s ports=8001\n' "$C2_MAX_NUM_SEQS" > "${RUNTIME_DIR}/mode"
      ;;
    c3)
      wait_gpus_free 0 1
      start_replica 0 8001 "$C3_MAX_NUM_SEQS"
      start_replica 1 8002 "$C3_MAX_NUM_SEQS"
      wait_replicas_ready 8001 8002
      start_nginx "${HERE}/nginx.conf"
      printf 'c3 max_num_seqs=%s ports=8001,8002\n' "$C3_MAX_NUM_SEQS" > "${RUNTIME_DIR}/mode"
      ;;
    *)
      die "Unknown mode: ${mode}"
      ;;
  esac
  log "=== Cluster ${mode} READY at http://127.0.0.1:8080 ==="
}

cmd_stop() {
  ensure_dirs
  log "=== Stopping cluster ==="
  stop_nginx
  stop_vllm
  if command -v nvidia-smi >/dev/null 2>&1; then
    local gcount
    gcount="$(nvidia-smi -L 2>/dev/null | wc -l || echo 0)"
    if [ "$gcount" -ge 2 ]; then
      wait_gpus_free 0 1
    elif [ "$gcount" -eq 1 ]; then
      wait_gpus_free 0
    fi
  fi
  log "=== Cluster stopped ==="
}

cmd_stop_gpu1() {
  local at_epoch=""
  while [ $# -gt 0 ]; do
    case "$1" in
      --at) at_epoch="${2:-}"; shift 2 ;;
      *) die "Unknown option for stop-gpu1: $1" ;;
    esac
  done
  if [ -n "$at_epoch" ]; then
    python3 -c 'import sys, time; time.sleep(max(0.0, float(sys.argv[1]) - time.time()))' "$at_epoch"
  fi

  local t_kill
  t_kill="$(utc_now)"
  log "Failover: SIGKILL GPU 1 replica (port 8002) ONLY — leaving GPU 0 (8001) and NGINX running"

  if [ -f "${RUNTIME_DIR}/replica_8002.pid" ]; then
    local pid
    pid="$(tr -d ' \r\n' < "${RUNTIME_DIR}/replica_8002.pid" 2>/dev/null || true)"
    if [ -n "$pid" ]; then
      kill -KILL -- -"$pid" 2>/dev/null || kill -KILL "$pid" 2>/dev/null || true
    fi
    rm -f "${RUNTIME_DIR}/replica_8002.pid"
  fi
  pkill -KILL -f -- "--port 800[2]" 2>/dev/null || true
  kill_gpu_compute_pids 1

  # Confirm GPU 1 released memory quickly (K11 expects drop within 15s)
  if command -v nvidia-smi >/dev/null 2>&1; then
    for _ in $(seq 1 15); do
      local apps
      apps="$(nvidia-smi --id=1 --query-compute-apps=pid --format=csv,noheader 2>/dev/null | tr -d ' ' | grep -E '^[0-9]+$' || true)"
      [ -z "$apps" ] && break
      kill_gpu_compute_pids 1
      sleep 1
    done
    local mem1
    mem1="$(nvidia-smi --id=1 --query-gpu=memory.used --format=csv,noheader 2>/dev/null || echo unknown)"
    log "GPU 1 stopped at ${t_kill} (memory.used=${mem1})"
  else
    log "GPU 1 stopped at ${t_kill}"
  fi
  printf '%s\n' "$t_kill" > "${RUNTIME_DIR}/gpu1_stopped_utc"
}

cmd_start_gpu1() {
  ensure_dirs
  ensure_api_key
  check_adapter
  wait_gpus_free 1
  start_replica 1 8002 "$C3_MAX_NUM_SEQS"
  wait_replicas_ready 8002
  log "GPU 1 replica (port 8002) restored at $(utc_now)"
}

cmd_status() {
  echo "mode: $(cat "${RUNTIME_DIR}/mode" 2>/dev/null || echo '(stopped)')"
  for p in 8001 8002; do
    local pid state health
    pid="$(tr -d ' \r\n' < "${RUNTIME_DIR}/replica_${p}.pid" 2>/dev/null || true)"
    if [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null; then
      state="running(pid=${pid})"
    else
      state="stopped"
    fi
    health="$(curl -s -o /dev/null -m 2 -w '%{http_code}' "http://127.0.0.1:${p}/health" || echo 000)"
    echo "replica:${p}  state=${state}  /health=${health}"
  done
  local npid nstate nh
  npid="$(tr -d ' \r\n' < "$NGINX_PID_FILE" 2>/dev/null || true)"
  if [ -n "$npid" ] && kill -0 "$npid" 2>/dev/null; then
    nstate="running(pid=${npid})"
  else
    nstate="stopped"
  fi
  nh="$(curl -s -o /dev/null -m 2 -w '%{http_code}' http://127.0.0.1:8080/health || echo 000)"
  echo "nginx:8080    state=${nstate}  /health=${nh}"
  if command -v nvidia-smi >/dev/null 2>&1; then
    nvidia-smi --query-gpu=index,name,memory.used,memory.total,utilization.gpu --format=csv,noheader
  fi
}

usage() {
  sed -n '2,16p' "$0"
  exit 2
}

CMD="${1:-}"
[ -n "$CMD" ] || usage
shift || true

# Parse optional --adapter flag for start commands
parse_adapter_args() {
  while [ $# -gt 0 ]; do
    case "$1" in
      --adapter) ADAPTER_DIR="${2:-}"; shift 2 ;;
      *) die "Unknown option: $1" ;;
    esac
  done
}

case "$CMD" in
  c1|c2|c3)
    parse_adapter_args "$@"
    cmd_up "$CMD"
    ;;
  stop)
    cmd_stop
    ;;
  stop-gpu1)
    cmd_stop_gpu1 "$@"
    ;;
  start-gpu1)
    parse_adapter_args "$@"
    cmd_start_gpu1
    ;;
  status)
    cmd_status
    ;;
  -h|--help)
    usage
    ;;
  *)
    usage
    ;;
esac
