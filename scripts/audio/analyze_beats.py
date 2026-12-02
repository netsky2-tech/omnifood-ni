#!/usr/bin/env python3
"""
Audio onset, tempo, and RMS energy analyzer using librosa for NHILOS video sync.

Usage:
  ~/.local/opt/nhilos-media/venv/bin/python scripts/audio/analyze_beats.py \
    <audio_or_video_path> \
    --out <beats.json> \
    --fps 30
"""

from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Any


def _load_mono_wav(media_path: Path) -> Path:
    """Decode any audio/video container to a temporary 22.05kHz mono WAV via ffmpeg."""
    audio_bin = Path.home() / ".local" / "opt" / "nhilos-audio" / "bin"
    ffmpeg = str(audio_bin / "ffmpeg") if (audio_bin / "ffmpeg").exists() else "ffmpeg"
    tmp = tempfile.NamedTemporaryFile(suffix=".wav", delete=False)
    tmp.close()
    subprocess.run(
        [ffmpeg, "-y", "-v", "error", "-i", str(media_path), "-ac", "1", "-ar", "22050", tmp.name],
        check=True,
    )
    return Path(tmp.name)


def main() -> int:
    parser = argparse.ArgumentParser(description="Extract librosa onsets and beat frames @ target FPS.")
    parser.add_argument("media", help="Path to audio or video file.")
    parser.add_argument("--out", required=True, help="Output JSON path.")
    parser.add_argument("--fps", type=int, default=30, help="Target video FPS (default: 30).")
    args = parser.parse_args()

    media_path = Path(args.media).resolve()
    if not media_path.exists():
        print(f"error: media file not found: {media_path}", file=sys.stderr)
        return 2

    import librosa  # type: ignore[import-not-found]
    import numpy as np

    wav_path = _load_mono_wav(media_path)
    try:
        y, sr = librosa.load(str(wav_path), sr=22050, mono=True)
    finally:
        wav_path.unlink(missing_ok=True)

    duration_s = float(librosa.get_duration(y=y, sr=sr))
    onset_env = librosa.onset.onset_strength(y=y, sr=sr)
    onset_times = librosa.onset.onset_detect(
        onset_envelope=onset_env,
        sr=sr,
        units="time",
        backtrack=False,
    )
    tempo, beat_times = librosa.beat.beat_track(
        onset_envelope=onset_env,
        sr=sr,
        units="time",
    )
    tempo_val = float(np.asarray(tempo).reshape(-1)[0]) if np.size(tempo) else 0.0

    # Top strongest transients for SFX/kinetic sync
    rms = librosa.feature.rms(y=y)[0]
    rms_times = librosa.frames_to_time(np.arange(len(rms)), sr=sr)
    peak_indices = np.argsort(rms)[-12:][::-1]
    energy_peaks: list[dict[str, Any]] = sorted(
        [
            {
                "time_s": round(float(rms_times[i]), 3),
                "frame": int(round(float(rms_times[i]) * args.fps)),
                "rms": round(float(rms[i]), 4),
            }
            for i in peak_indices
        ],
        key=lambda item: item["time_s"],
    )

    payload = {
        "source": str(media_path),
        "fps": args.fps,
        "duration_s": round(duration_s, 3),
        "estimated_bpm": round(tempo_val, 1),
        "onset_count": len(onset_times),
        "onset_frames": [int(round(float(t) * args.fps)) for t in onset_times],
        "beat_frames": [int(round(float(t) * args.fps)) for t in beat_times],
        "energy_peaks": energy_peaks,
    }

    out_path = Path(args.out)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(payload, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(
        f"wrote {out_path} (duration={duration_s:.2f}s, bpm={tempo_val:.1f}, "
        f"onsets={len(onset_times)}, beats={len(beat_times)})"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
