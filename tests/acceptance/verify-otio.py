"""Optional real OTIO parser acceptance; install opentimelineio==0.18.1 in an isolated venv."""
import json
import pathlib
import sys
import opentimelineio as otio

root = pathlib.Path(sys.argv[1]).resolve()
timeline = otio.adapters.read_from_file(str(root / "timeline.otio"))
assert isinstance(timeline, otio.schema.Timeline)
spec = json.loads((root / "production.json").read_text())
fps = spec["settings"]["fps"]
frames = round(sum(row["durationSeconds"] for row in spec["entries"]) * fps)
assert timeline.duration() == otio.opentime.RationalTime(frames, fps)
previous, seconds = 0, 0
for entry, clip in zip(spec["entries"], timeline.video_tracks()[0], strict=True):
    seconds += entry["durationSeconds"]
    end = round(seconds * fps)
    assert clip.duration() == otio.opentime.RationalTime(end - previous, fps)
    if entry["kind"] == "video":
        assert clip.source_range.start_time == otio.opentime.RationalTime(round(entry["sourceInSeconds"] * fps), fps)
    else:
        assert isinstance(clip, otio.schema.Gap)
    previous = end
for clip in timeline.find_clips():
    path = (root / clip.media_reference.target_url).resolve()
    assert path.is_relative_to(root) and path.is_file(), path
    assert clip.source_range.end_time_exclusive() <= clip.media_reference.available_range.end_time_exclusive()
assert otio.adapters.read_from_string(otio.adapters.write_to_string(timeline)).is_equivalent_to(timeline)
print(f"OTIO {otio.__version__}: {len(timeline.tracks)} tracks, {frames} frames; sources and round trip verified")
