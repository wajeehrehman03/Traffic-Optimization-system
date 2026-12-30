import re
import xml.etree.ElementTree as ET

import pytest

from tos_worker.corridor import JUNCTIONS, PCU, VEHICLE_MIX, edge_phase, edge_xml, node_xml, routes_xml


def test_four_signalised_junctions_300_m_apart_with_250_m_feeders():
    nodes = {n.get("id"): n for n in ET.fromstring(node_xml().split("\n", 1)[1])}
    assert [nodes[j].get("type") for j in JUNCTIONS] == ["traffic_light"] * 4
    assert [int(nodes[j].get("x")) for j in JUNCTIONS] == [0, 300, 600, 900]
    assert int(nodes["W"].get("x")) == -250 and int(nodes["E"].get("x")) == 1150 and int(nodes["N1"].get("y")) == 250


def test_one_lane_per_approach_and_phase_of_each_edge():
    edges = ET.fromstring(edge_xml().split("\n", 1)[1])
    assert {e.get("numLanes") for e in edges} == {"1"}
    assert edge_phase("J1_J2") == "EW" and edge_phase("W_J1") == "EW"
    assert edge_phase("N2_J2") == "NS" and edge_phase("S4_J4") == "NS"


def test_vehicle_mix_and_pcu_weights():
    assert pytest.approx(sum(v[1] for v in VEHICLE_MIX)) == 1.0
    assert PCU == {"car": 1.0, "motorcycle": 0.5, "autoRickshaw": 0.8, "bus": 2.5, "truck": 2.5}


def test_demand_scales_poisson_flows():
    full, half = routes_xml(1.0, 3900), routes_xml(0.5, 3900)
    rate = lambda xml, fid: float(re.search(rf'flow id="{fid}".*?period="exp\(([0-9.]+)\)"', xml).group(1))
    assert rate(full, "EB") == pytest.approx(620 / 3600, rel=1e-4)
    assert rate(half, "WB") == pytest.approx(0.5 * 560 / 3600, rel=1e-4)
    assert len(re.findall(r"<flow ", full)) == 2 + 2 * 4
