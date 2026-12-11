#!/usr/bin/env bash
set -euo pipefail

# Installs the NHILOS High-ROI + Niche media extension outside the repo:
#   - Python venv (~/.local/opt/nhilos-media/venv): WhisperX (CPU-only) + librosa (+ optional --with-manim)
#   - 3D/WebGL lab (~/.local/opt/nhilos-media/3d): three, tweakpane, three.quarks, postprocessing, @react-three/postprocessing

ROOT="${NHILOS_MEDIA_HOME:-$HOME/.local/opt/nhilos-media}"
WITH_MANIM=0

for arg in "$@"; do
  case "$arg" in
    --with-manim) WITH_MANIM=1 ;;
    -h|--help)
      printf '%s\n' "usage: $0 [--with-manim]"
      exit 0
      ;;
    *) printf 'unknown argument: %s\n' "$arg" >&2; exit 2 ;;
  esac
done

mkdir -p "$ROOT/3d"

if ! command -v uv >/dev/null 2>&1; then
  printf 'error: uv is required (https://docs.astral.sh/uv/)\n' >&2
  exit 1
fi

if [ ! -d "$ROOT/venv" ]; then
  uv venv "$ROOT/venv" --python 3.12
fi

uv pip install --python "$ROOT/venv/bin/python" \
  --index-url https://download.pytorch.org/whl/cpu \
  --extra-index-url https://pypi.org/simple \
  --index-strategy unsafe-best-match \
  torch torchaudio whisperx librosa

if [ "$WITH_MANIM" -eq 1 ]; then
  if ! pkg-config --exists cairo pango 2>/dev/null; then
    printf 'error: manim requires libcairo2-dev and libpango1.0-dev (sudo apt-get install -y libcairo2-dev libpango1.0-dev pkg-config)\n' >&2
    exit 1
  fi
  uv pip install --python "$ROOT/venv/bin/python" manim
fi

(
  cd "$ROOT/3d"
  [ -f package.json ] || npm init -y >/dev/null 2>&1
  npm install --no-audit --no-fund three tweakpane three.quarks postprocessing @react-three/postprocessing --legacy-peer-deps
)

"$ROOT/venv/bin/python" -c "import whisperx, librosa, torch; print('nhilos-media OK:', torch.__version__, librosa.__version__)"
