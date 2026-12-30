# SUMO simulation

`junction/` is the INT-001 reference junction: four 200 m two-lane approaches and a signalised centre with two
phases (NS, EW). Demand is in `junction.rou.xml` (north-south busier). Rebuild the network after editing the node or
edge files:

```bash
netconvert --node-files junction.nod.xml --edge-files junction.edg.xml --output-file junction.net.xml \
  --no-turnarounds true --tls.default-type static
```

The worker drives the light through TraCI and reports each phase change to the API:

```bash
python -m tos_worker --source <clip> --camera-config config/CAM-001-N.json --loop --sumo ../sim/junction/junction.sumocfg
```

`corridor/` is the reference corridor used to evaluate the controller (Version 6.1, Section 8): four signalised
junctions 300 m apart, one lane per approach, 250 m feeders, 620/560 veh/h on the main road and 120-140 veh/h on side
streets at 100% demand, mixed traffic (cars, motorcycles, auto rickshaws, buses, trucks), random arrivals per seed.
Rebuild with `python -m tos_worker.corridor build` (from `worker/`). `corridor.sumocfg` runs it live at 65% demand:

```bash
python -m tos_worker --source <clip> --camera-config config/CAM-001-N.json --loop --sumo-corridor ../sim/corridor/corridor.sumocfg
```

The worker then controls INT-001..INT-004 (= J1..J4) with the adaptive controller, applies manual overrides, and runs
green corridors for operator-confirmed emergency routes (Algorithm 7): a simulated emergency vehicle is inserted on
the route, each junction is pre-empted within 450 m and released once the vehicle has passed (or after 90 s).

Every change runs 3 s yellow and 2 s all-red; green stays within the intersection's min/max green. The multi-junction
corridor and the adaptive controller follow in SC-01.
