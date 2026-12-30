"""Text prompts for the pretrained YOLOE detector (S2-1, VD-02).

YOLOE is open-vocabulary: classes are given as text and embedded with its text encoder, so no training is needed.
Several prompt wordings may map to one canonical class (TID8 step 3: try documented variants for weak classes);
detections are always reported under the canonical name.
"""
from __future__ import annotations

from .config import EMERGENCY_PROMPTS, VEHICLE_PROMPTS

# Default wording per canonical class. Variants are opt-in via PROMPT_SET until TID8 shows which wording works best.
PROMPT_SETS: dict[str, dict[str, tuple[str, ...]]] = {
    "default": {c: (c,) for c in VEHICLE_PROMPTS + EMERGENCY_PROMPTS},
    "variants": {
        "car": ("car",),
        "motorcycle": ("motorcycle", "motorbike"),
        "bus": ("bus",),
        "truck": ("truck", "lorry", "pickup truck"),
        "auto rickshaw": ("auto rickshaw", "tuk tuk", "three-wheeler"),
        "ambulance": ("ambulance",),
        "fire engine": ("fire engine",),
        "police vehicle": ("police vehicle",),
    },
}


def prompt_list(set_name: str = "default") -> list[str]:
    """Flat list of prompt strings in a stable order (this order becomes the model's class ids)."""
    return [p for words in PROMPT_SETS[set_name].values() for p in words]


def alias_map(set_name: str = "default") -> dict[str, str]:
    """Prompt string -> canonical class name."""
    return {p: canonical for canonical, words in PROMPT_SETS[set_name].items() for p in words}


def canonical(name: str, aliases: dict[str, str] | None = None) -> str:
    return (aliases or {}).get(name, name)
