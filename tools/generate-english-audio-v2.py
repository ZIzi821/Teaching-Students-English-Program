import argparse
import asyncio
import hashlib
import json
import os
import subprocess
from pathlib import Path

import edge_tts

ROOT = Path(__file__).resolve().parent.parent
PLAN_PATH = ROOT / "output" / "vocabulary-audio-v2" / "audio-plan.json"
RUNTIME_PATH = ROOT / "cloudfunctions" / "quickstartFunctions" / "data" / "vocabulary-audio-v2.json"
FFMPEG = ROOT / "tmp" / "french-audio-bin" / "ffmpeg.exe"
VOICE = "en-GB-SoniaNeural"


def probe_duration_ms(file_path: Path) -> int:
    command = [str(FFMPEG if FFMPEG.exists() else "ffmpeg"), "-i", str(file_path), "-f", "null", "-"]
    result = subprocess.run(command, capture_output=True, text=True)
    output = result.stderr
    match = __import__("re").search(r"Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)", output)
    if result.returncode != 0 or not match:
        raise ValueError(f"Cannot decode audio: {file_path}: {output[-500:]}")
    hours, minutes, seconds = int(match.group(1)), int(match.group(2)), float(match.group(3))
    return max(1, round((hours * 3600 + minutes * 60 + seconds) * 1000))


def update_metadata(entries):
    for entry in entries:
        file_path = Path(entry["localPath"])
        if not file_path.exists():
            continue
        content = file_path.read_bytes()
        if len(content) < 1000:
            raise ValueError(f"Audio file is too small: {file_path}")
        entry["bytes"] = len(content)
        entry["sha256"] = hashlib.sha256(content).hexdigest()
        entry["durationMs"] = probe_duration_ms(file_path)
        entry["generated"] = True


def save_plan(plan):
    for file_path in (PLAN_PATH, RUNTIME_PATH):
        file_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


async def generate_one(entry, semaphore, force):
    target = Path(entry["localPath"])
    target.parent.mkdir(parents=True, exist_ok=True)
    if target.exists() and target.stat().st_size > 1000 and not force:
        return "skipped"
    async with semaphore:
        last_error = None
        for attempt in range(3):
            try:
                temporary = target.with_suffix(".part")
                if temporary.exists():
                    temporary.unlink()
                communicate = edge_tts.Communicate(entry["text"], VOICE, rate=entry["rate"])
                await communicate.save(str(temporary))
                if not temporary.exists() or temporary.stat().st_size < 1000:
                    raise ValueError("Generated audio is empty")
                probe_duration_ms(temporary)
                temporary.replace(target)
                return "generated"
            except Exception as error:
                last_error = error
                await asyncio.sleep(1 + attempt * 2)
        raise RuntimeError(f"{entry['audioKey']}: {last_error}")


async def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--sample", action="store_true")
    parser.add_argument("--keys-file")
    parser.add_argument("--workers", type=int, default=4)
    parser.add_argument("--force", action="store_true")
    args = parser.parse_args()
    plan = json.loads(PLAN_PATH.read_text(encoding="utf-8"))
    sample_keys = set(plan.get("sampleKeys", []))
    selected_keys = set(json.loads(Path(args.keys_file).read_text(encoding="utf-8")) if args.keys_file else sample_keys)
    entries = [entry for entry in plan["items"] if (args.sample and entry["audioKey"] in sample_keys) or (args.keys_file and entry["audioKey"] in selected_keys) or (not args.sample and not args.keys_file)]
    if not entries:
        raise ValueError("No audio entries selected")
    semaphore = asyncio.Semaphore(max(1, min(8, args.workers)))
    results = await asyncio.gather(*(generate_one(entry, semaphore, args.force) for entry in entries), return_exceptions=True)
    failures = [result for result in results if isinstance(result, Exception)]
    update_metadata(entries)
    save_plan(plan)
    generated = results.count("generated")
    skipped = results.count("skipped")
    print(json.dumps({"selected": len(entries), "generated": generated, "skipped": skipped, "failed": len(failures)}, ensure_ascii=False))
    if failures:
        for failure in failures[:20]:
            print(failure)
        raise SystemExit(1)
    if args.sample:
        for entry in entries:
            print(entry["localPath"])


if __name__ == "__main__":
    asyncio.run(main())
