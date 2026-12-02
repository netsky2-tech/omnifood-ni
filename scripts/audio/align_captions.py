#!/usr/bin/env python3
"""
Word-level caption alignment for NHILOS video production (WhisperX CPU / faster-whisper).

Usage:
  ~/.local/opt/nhilos-media/venv/bin/python scripts/audio/align_captions.py \
    <audio_or_video_path> \
    --out <captions.json> \
    --language es \
    --model small \
    --fps 30 \
    --max-words 4
"""

from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path
from typing import Any


def _group_chunks(
    words: list[dict[str, Any]],
    max_words: int = 4,
    max_gap_s: float = 0.45,
) -> list[dict[str, Any]]:
    """Group word-level items into crisp kinetic subtitle chunks (<= max_words)."""
    chunks: list[dict[str, Any]] = []
    buf: list[dict[str, Any]] = []

    def flush() -> None:
        if not buf:
            return
        chunks.append(
            {
                "text": " ".join(w["word"] for w in buf),
                "start_s": buf[0]["start_s"],
                "end_s": buf[-1]["end_s"],
                "start_frame": buf[0]["start_frame"],
                "end_frame": buf[-1]["end_frame"],
                "words": list(buf),
            }
        )
        buf.clear()

    for w in words:
        if buf:
            gap = w["start_s"] - buf[-1]["end_s"]
            prev_ends_sentence = buf[-1]["word"].endswith((".", "?", "!"))
            if len(buf) >= max_words or gap > max_gap_s or prev_ends_sentence:
                flush()
        buf.append(w)

    flush()
    return chunks


def _extract_with_whisperx(
    media_path: str,
    language: str,
    model_name: str,
    fps: int,
) -> tuple[str, list[dict[str, Any]]]:
    import whisperx  # type: ignore[import-not-found]

    device = "cpu"
    compute_type = "int8"
    audio = whisperx.load_audio(media_path)
    model = whisperx.load_model(model_name, device, compute_type=compute_type, language=language)
    result = model.transcribe(audio, batch_size=4, language=language)

    try:
        align_model, metadata = whisperx.load_align_model(language_code=language, device=device)
        aligned = whisperx.align(
            result["segments"],
            align_model,
            metadata,
            audio,
            device,
            return_char_alignments=False,
        )
        segments = aligned.get("segments", [])
        engine = "whisperx-aligned"
    except Exception:
        segments = result.get("segments", [])
        engine = "whisperx-transcribe"

    words: list[dict[str, Any]] = []
    for seg in segments:
        seg_start = float(seg.get("start", 0.0))
        seg_end = float(seg.get("end", seg_start + 0.2))
        seg_words = seg.get("words") or []
        if seg_words:
            for item in seg_words:
                token = str(item.get("word", "")).strip()
                if not token:
                    continue
                start_s = float(item.get("start", seg_start))
                end_s = float(item.get("end", max(start_s + 0.08, seg_end)))
                words.append(
                    {
                        "word": token,
                        "start_s": round(start_s, 3),
                        "end_s": round(end_s, 3),
                        "start_frame": int(round(start_s * fps)),
                        "end_frame": max(int(round(start_s * fps)) + 1, int(round(end_s * fps))),
                    }
                )
        else:
            raw_tokens = str(seg.get("text", "")).strip().split()
            if not raw_tokens:
                continue
            step = max(0.08, (seg_end - seg_start) / len(raw_tokens))
            for idx, token in enumerate(raw_tokens):
                start_s = seg_start + idx * step
                end_s = min(seg_end, start_s + step)
                words.append(
                    {
                        "word": token,
                        "start_s": round(start_s, 3),
                        "end_s": round(end_s, 3),
                        "start_frame": int(round(start_s * fps)),
                        "end_frame": max(int(round(start_s * fps)) + 1, int(round(end_s * fps))),
                    }
                )

    return engine, words


def main() -> int:
    parser = argparse.ArgumentParser(description="Word-level caption alignment via WhisperX CPU.")
    parser.add_argument("media", help="Path to audio or video file (MP3, WAV, MP4).")
    parser.add_argument("--out", required=True, help="Output JSON path.")
    parser.add_argument("--language", default="es", help="Language code (default: es).")
    parser.add_argument("--model", default="small", help="Whisper model size (default: small).")
    parser.add_argument("--fps", type=int, default=30, help="Target video FPS (default: 30).")
    parser.add_argument("--max-words", type=int, default=4, help="Max words per kinetic caption line.")
    args = parser.parse_args()

    media_path = Path(args.media).resolve()
    if not media_path.exists():
        print(f"error: media file not found: {media_path}", file=sys.stderr)
        return 2

    # Ensure nhilos-audio ffmpeg is on PATH when invoked standalone
    audio_bin = Path.home() / ".local" / "opt" / "nhilos-audio" / "bin"
    if audio_bin.exists():
        os.environ["PATH"] = f"{audio_bin}:{os.environ.get('PATH', '')}"

    engine, words = _extract_with_whisperx(str(media_path), args.language, args.model, args.fps)
    chunks = _group_chunks(words, max_words=args.max_words)

    payload = {
        "source": str(media_path),
        "engine": engine,
        "language": args.language,
        "model": args.model,
        "fps": args.fps,
        "word_count": len(words),
        "chunk_count": len(chunks),
        "words": words,
        "chunks": chunks,
    }

    out_path = Path(args.out)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(payload, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"wrote {out_path} ({engine}: {len(words)} words, {len(chunks)} chunks @ {args.fps}fps)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
