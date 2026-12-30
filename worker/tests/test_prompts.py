from tos_worker.config import EMERGENCY_PROMPTS, VEHICLE_PROMPTS
from tos_worker.prompts import PROMPT_SETS, alias_map, canonical, prompt_list


def test_default_prompts_match_the_exported_model_order():
    # The OpenVINO export in tos-models was built with exactly this order (class ids 0..7).
    assert prompt_list() == list(VEHICLE_PROMPTS + EMERGENCY_PROMPTS)


def test_every_prompt_set_covers_all_canonical_classes():
    for words in PROMPT_SETS.values():
        assert set(words) == set(VEHICLE_PROMPTS + EMERGENCY_PROMPTS)


def test_variants_map_back_to_canonical_names():
    aliases = alias_map("variants")
    assert canonical("three-wheeler", aliases) == "auto rickshaw"
    assert canonical("motorbike", aliases) == "motorcycle"
    assert canonical("car", aliases) == "car"
    assert len(prompt_list("variants")) == len(set(prompt_list("variants")))
