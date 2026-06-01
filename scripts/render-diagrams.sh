#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
#
# Render Mermaid diagram source files (.mmd) to PNG and SVG.
# Uses @mermaid-js/mermaid-cli (mmdc) with custom Puppeteer configuration
# for consistent rendering across environments.
#
# Configuration:
#   - Minimum width: 1200px
#   - DPI: 144 (achieved via deviceScaleFactor 2 at 72 base DPI)
#   - Minimum font size: 10pt (enforced via CSS in mmdc config)
#
# Usage:
#   ./scripts/render-diagrams.sh
#
# Exit codes:
#   0 - All diagrams rendered successfully
#   1 - One or more diagrams failed to render
#   2 - Missing dependencies or configuration error

set -euo pipefail

# Resolve paths relative to the repository root
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
DIAGRAMS_SRC="${REPO_ROOT}/diagrams/src"
DIAGRAMS_OUT="${REPO_ROOT}/diagrams/rendered"
PUPPETEER_CONFIG="${SCRIPT_DIR}/puppeteer-config.json"

# Mermaid CLI binary (from node_modules)
MMDC="${REPO_ROOT}/node_modules/.bin/mmdc"

# Rendering configuration
MIN_WIDTH=1200
CSS_CONFIG="* { font-size: 10pt !important; min-font-size: 10pt; }"

# Color output helpers
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[0;33m'
NC='\033[0m' # No Color

log_info() {
  echo -e "${GREEN}[INFO]${NC} $1"
}

log_warn() {
  echo -e "${YELLOW}[WARN]${NC} $1"
}

log_error() {
  echo -e "${RED}[ERROR]${NC} $1"
}

# Check dependencies
check_dependencies() {
  if ! command -v "${MMDC}" &>/dev/null && [ ! -e "${MMDC}" ]; then
    log_error "mermaid-cli (mmdc) not found at ${MMDC}"
    log_error "Run 'npm install' to install @mermaid-js/mermaid-cli"
    exit 2
  fi

  if [ ! -f "${PUPPETEER_CONFIG}" ]; then
    log_error "Puppeteer configuration not found at ${PUPPETEER_CONFIG}"
    exit 2
  fi

  if [ ! -d "${DIAGRAMS_SRC}" ]; then
    log_error "Diagrams source directory not found at ${DIAGRAMS_SRC}"
    exit 2
  fi
}

# Ensure output directory exists
setup_output_dir() {
  mkdir -p "${DIAGRAMS_OUT}"
}

# Create a temporary CSS file for font size enforcement
create_css_config() {
  CSS_FILE=$(mktemp /tmp/mermaid-css-XXXXXX.css)
  echo "${CSS_CONFIG}" > "${CSS_FILE}"
  echo "${CSS_FILE}"
}

# Render a single .mmd file to PNG and SVG
render_mermaid_file() {
  local src_file="$1"
  local css_file="$2"
  local basename
  basename="$(basename "${src_file}" .mmd)"
  local png_out="${DIAGRAMS_OUT}/${basename}.png"
  local svg_out="${DIAGRAMS_OUT}/${basename}.svg"
  local failed=0

  log_info "Rendering ${basename}.mmd → PNG"
  if ! "${MMDC}" \
    --input "${src_file}" \
    --output "${png_out}" \
    --width "${MIN_WIDTH}" \
    --scale 2 \
    --backgroundColor transparent \
    --puppeteerConfigFile "${PUPPETEER_CONFIG}" \
    --cssFile "${css_file}" \
    2>&1; then
    log_error "Failed to render ${basename}.mmd to PNG"
    failed=1
  fi

  log_info "Rendering ${basename}.mmd → SVG"
  if ! "${MMDC}" \
    --input "${src_file}" \
    --output "${svg_out}" \
    --width "${MIN_WIDTH}" \
    --backgroundColor transparent \
    --puppeteerConfigFile "${PUPPETEER_CONFIG}" \
    --cssFile "${css_file}" \
    2>&1; then
    log_error "Failed to render ${basename}.mmd to SVG"
    failed=1
  fi

  return ${failed}
}

# Main execution
main() {
  log_info "Starting diagram rendering..."
  log_info "Source directory: ${DIAGRAMS_SRC}"
  log_info "Output directory: ${DIAGRAMS_OUT}"

  check_dependencies
  setup_output_dir

  local css_file
  css_file="$(create_css_config)"
  # Clean up CSS file on exit
  trap "rm -f '${css_file}'" EXIT

  local mmd_files
  mmd_files=$(find "${DIAGRAMS_SRC}" -name "*.mmd" -type f | sort)

  if [ -z "${mmd_files}" ]; then
    log_warn "No .mmd files found in ${DIAGRAMS_SRC}"
    exit 0
  fi

  local total=0
  local succeeded=0
  local failed=0

  while IFS= read -r src_file; do
    total=$((total + 1))
    if render_mermaid_file "${src_file}" "${css_file}"; then
      succeeded=$((succeeded + 1))
    else
      failed=$((failed + 1))
    fi
  done <<< "${mmd_files}"

  echo ""
  log_info "Rendering complete: ${succeeded}/${total} succeeded, ${failed} failed"

  # NOTE: draw.io XML files (e.g., high-level-architecture.drawio) require
  # manual export or the draw.io desktop CLI for rendering. These files use
  # official AWS Architecture Icons which are not available in Mermaid.
  # To export draw.io files:
  #   1. Open the .drawio file in draw.io desktop application
  #   2. Export as PNG (File → Export as → PNG) with 144 DPI
  #   3. Export as SVG (File → Export as → SVG)
  #   4. Save rendered files to diagrams/rendered/ with matching base filenames
  #
  # Alternatively, use the draw.io CLI (if available):
  #   drawio --export --format png --scale 2 --output diagrams/rendered/FILE.png diagrams/src/FILE.drawio
  #   drawio --export --format svg --output diagrams/rendered/FILE.svg diagrams/src/FILE.drawio

  if [ "${failed}" -gt 0 ]; then
    log_error "Some diagrams failed to render. See errors above."
    exit 1
  fi

  log_info "All diagrams rendered successfully!"
  exit 0
}

main "$@"
