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

Every change runs 3 s yellow and 2 s all-red; green stays within the intersection's min/max green. The multi-junction
corridor and the adaptive controller follow in SC-01.
