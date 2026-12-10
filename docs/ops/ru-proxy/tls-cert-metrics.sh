#!/usr/bin/env bash
# Writes when the certificate that nginx serves for gipiti.ru expires, as a node-exporter textfile
# metric. It reads the certificate from the listening socket and not from /etc/letsencrypt, so a
# renewal that nginx has not picked up still shows the old date.
set -uo pipefail

readonly SITE="gipiti.ru"
readonly OUT_DIR="${TLS_CERT_METRICS_DIR:-/var/lib/node_exporter/textfile}"
readonly OUT_FILE="${OUT_DIR}/tls_cert.prom"
readonly TIMEOUT_SECONDS=15

not_after="$(echo | timeout "${TIMEOUT_SECONDS}" openssl s_client -connect 127.0.0.1:443 \
  -servername "${SITE}" 2>/dev/null | openssl x509 -noout -enddate 2>/dev/null | cut -d= -f2)"
if [[ -z "${not_after}" ]]; then
  echo "tls-cert-metrics: could not read the certificate served for ${SITE}" >&2
  exit 1
fi

if ! expires_at="$(date -d "${not_after}" +%s)"; then
  echo "tls-cert-metrics: could not parse the expiry date '${not_after}'" >&2
  exit 1
fi

# Write next to the target and rename, so node-exporter never reads a half-written file. A failed
# run leaves the old file, and its last-check time is what the staleness alert reads.
mkdir -p "${OUT_DIR}"
{
  echo '# HELP gipiti_tls_cert_not_after_timestamp_seconds When the certificate served by nginx expires.'
  echo '# TYPE gipiti_tls_cert_not_after_timestamp_seconds gauge'
  printf 'gipiti_tls_cert_not_after_timestamp_seconds{host="%s"} %s\n' "${SITE}" "${expires_at}"
  echo '# HELP gipiti_tls_cert_last_check_timestamp_seconds When the certificate was last read.'
  echo '# TYPE gipiti_tls_cert_last_check_timestamp_seconds gauge'
  echo "gipiti_tls_cert_last_check_timestamp_seconds $(date +%s)"
} > "${OUT_FILE}.tmp" || {
  echo "tls-cert-metrics: could not write ${OUT_FILE}.tmp" >&2
  rm -f "${OUT_FILE}.tmp"
  exit 1
}
mv "${OUT_FILE}.tmp" "${OUT_FILE}"
